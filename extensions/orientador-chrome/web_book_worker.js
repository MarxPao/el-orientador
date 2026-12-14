// orientador-chrome/web_book_worker.js
// Service worker do Scanner Web no Chrome (portado do teacher-ai-app).
// Long-poll em /api/web-scanner/jobs, leitura moderada em uma aba por vez
// (máx. 1 página a cada 2 s, 240/h; pausa de 30 min em qualquer 429/403/CAPTCHA).

(function () {
  const APP_BASES = ["http://localhost:3000", "http://127.0.0.1:8000"];
  const EXT_REV = 1;
  let appBase = null;
  let looping = false;
  let loopId = 0;
  const tabState = new Map();
  const refusedTabs = new Set();
  let lastTabId = null;

  const MIN_GAP_MS = 2000;
  const MAX_PER_HOUR = 240;
  const PAUSE_MS = 30 * 60 * 1000;
  let lastAccess = 0;
  const recent = [];

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function pace() {
    const now = Date.now();
    while (recent.length && now - recent[0] > 3600 * 1000) recent.shift();
    if (recent.length >= MAX_PER_HOUR) throw Object.assign(new Error("rate_limited"), { code: "rate_limited" });
    const wait = lastAccess + MIN_GAP_MS - now;
    if (wait > 0) await sleep(wait);
    lastAccess = Date.now();
    recent.push(lastAccess);
  }

  async function pausedUntil(origin) {
    const { webBookPause = {} } = await chrome.storage.local.get("webBookPause");
    return webBookPause[origin] || 0;
  }

  async function pauseSite(origin) {
    const { webBookPause = {} } = await chrome.storage.local.get("webBookPause");
    webBookPause[origin] = Date.now() + PAUSE_MS;
    await chrome.storage.local.set({ webBookPause });
    throw Object.assign(new Error("platform_blocked"), { code: "platform_blocked" });
  }

  async function resolveBase() {
    if (appBase) return appBase;
    for (const base of APP_BASES) {
      try {
        const r = await fetch(`${base}/api/web-scanner/status`, { signal: AbortSignal.timeout(3000) });
        if (r.ok) {
          appBase = base;
          return base;
        }
      } catch {}
    }
    return null;
  }

  async function injectReader(tabId) {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["web_book_reader.js"] });
  }

  async function runReader(tabId, fn, args = []) {
    const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: fn, args });
    return results.map((r) => r.result).filter(Boolean);
  }

  function pickBest(list) {
    return list.sort((a, b) => (b.text || "").length - (a.text || "").length)[0];
  }

  async function waitTabComplete(tabId, max = 15000) {
    const start = Date.now();
    while (Date.now() - start < max) {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) return false;
      if (tab.status === "complete") return true;
      await sleep(150);
    }
    return false;
  }

  async function pickBookTab(readerUrl) {
    const target = new URL(readerUrl);
    const tabs = (await chrome.tabs.query({})).filter((t) => !t.discarded && !refusedTabs.has(t.id));
    const same =
      tabs.find((t) => t.url === readerUrl) ||
      tabs.find((t) => {
        try {
          const u = new URL(t.url);
          return u.origin === target.origin && u.pathname === target.pathname;
        } catch {
          return false;
        }
      }) ||
      tabs.find((t) => {
        try {
          return new URL(t.url).origin === target.origin;
        } catch {
          return false;
        }
      });
    if (same) return same.id;
    const tab = await chrome.tabs.create({ url: readerUrl, active: false });
    await waitTabComplete(tab.id);
    return tab.id;
  }

  async function bookTab(readerUrl) {
    lastTabId = await pickBookTab(readerUrl);
    return lastTabId;
  }

  async function readCurrent(tabId) {
    await injectReader(tabId);
    const challenge = (await runReader(tabId, () => globalThis.__orientadorWebBook.platformChallenge(document))).find(Boolean);
    if (challenge) await pauseSite(new URL((await chrome.tabs.get(tabId)).url).origin);
    const login = await runReader(tabId, () => globalThis.__orientadorWebBook.loginRequired(document));
    if (login.some(Boolean)) throw Object.assign(new Error("login_required"), { code: "login_required" });
    const page = pickBest(await runReader(tabId, () => globalThis.__orientadorWebBook.extract(document)));
    return page || { text: "" };
  }

  async function sig(tabId) {
    const s = await runReader(tabId, () => globalThis.__orientadorWebBook.signature(document));
    return s.sort((a, b) => b.length - a.length)[0] || "";
  }

  async function settle(tabId, max = 6000) {
    const start = Date.now();
    let last = await sig(tabId).catch(() => "");
    while (Date.now() - start < max) {
      await sleep(350);
      let cur = await sig(tabId).catch(() => "");
      if (!cur) {
        await injectReader(tabId).catch(() => {});
        cur = await sig(tabId).catch(() => "");
      }
      if (cur && cur === last) return cur;
      last = cur;
    }
    return last;
  }

  async function next(tabId) {
    await pace();
    const before = await sig(tabId);
    const beforeUrl = (await chrome.tabs.get(tabId)).url;
    await runReader(tabId, () => globalThis.__orientadorWebBook.goNext(document));
    await sleep(300);
    await waitTabComplete(tabId, 8000);
    await injectReader(tabId);
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) {
      const s = await sig(tabId).catch(() => "");
      if (!s) await injectReader(tabId).catch(() => {});
      else if (s !== before) break;
      await sleep(250);
    }
    let now = await settle(tabId);
    const urlNow = (await chrome.tabs.get(tabId)).url;
    if (now === before && urlNow !== beforeUrl) {
      await sleep(1500);
      now = await settle(tabId);
    }
    return now !== before;
  }

  async function fetchPage(tabId, url) {
    await pace();
    await injectReader(tabId);
    const r = await chrome.scripting.executeScript({
      target: { tabId },
      func: (u) => globalThis.__orientadorWebBook.extractUrl(u),
      args: [url],
    });
    const pg = r[0] && r[0].result;
    if (!pg) return null;
    if (pg.missing) return pg;
    if (pg.blocked) await pauseSite(new URL(url).origin);
    if (pg.login) throw Object.assign(new Error("login_required"), { code: "login_required" });
    if (!pg.text || (pg.text.length < 200 && !pg.next)) return null;
    return pg;
  }

  async function readRangeByFetch(tabId, job, st) {
    if (st.mode === "click") return null;
    let url = job.range.from === 0 ? (await chrome.tabs.get(tabId)).url : st.nextUrl;
    if (!url) return null;
    if (job.range.from === 0) st.seen = new Set();
    const pages = [];
    let pageCount;
    let title;
    let done = false;
    for (let k = 0; k < job.range.count; k++) {
      const fetched = await fetchPage(tabId, url);
      const pg = fetched && !fetched.missing ? fetched : null;
      if (!pg) {
        if (!pages.length && job.range.from === 0) {
          st.mode = "click";
          return null;
        }
        if (!pages.length) throw Object.assign(new Error("reader_changed"), { code: "reader_changed" });
        break;
      }
      st.mode = "fetch";
      st.seen.add(url);
      if (pg.total) pageCount = pg.total;
      pages.push({ i: job.range.from + k, p: pg.printed, text: pg.text, loc: url });
      url = pg.next;
      if (!url || st.seen.has(url)) {
        done = true;
        url = null;
        break;
      }
    }
    if (job.range.from === 0) title = (await chrome.tabs.get(tabId)).title;
    st.nextUrl = url;
    tabState.set(tabId, st);
    return { pages, pageCount, title, done };
  }

  async function readRange(job) {
    const tabId = await bookTab(job.readerUrl);
    const st = tabState.get(tabId) || { index: 0 };
    if (job.range.from === 0) st.mode = undefined;
    const fast = await readRangeByFetch(tabId, job, st);
    if (fast) return fast;
    if (job.range.from === 0) st.index = 0;
    const pages = [];
    let pageCount;
    let title;
    let done = false;
    for (let k = 0; k < job.range.count; k++) {
      const i = job.range.from + k;
      if (i > st.index) {
        if (!(await next(tabId))) {
          done = true;
          break;
        }
        st.index = i;
      }
      const pg = await readCurrent(tabId);
      if (pg.total) pageCount = pg.total;
      if (i === 0) title = (await chrome.tabs.get(tabId)).title;
      pages.push({ i, p: pg.printed, text: pg.text, loc: pg.loc });
    }
    tabState.set(tabId, st);
    return { pages, pageCount, title, done };
  }

  async function readPages(job) {
    const tabId = await bookTab(job.readerUrl);
    const st = tabState.get(tabId) || { index: -1 };
    const pages = [];
    for (const ref of job.pages) {
      if (ref.loc && st.mode !== "click") {
        const pg = await fetchPage(tabId, ref.loc);
        if (pg && pg.missing) continue;
        if (pg) {
          pages.push({ i: ref.i, p: pg.printed, text: pg.text, loc: ref.loc });
          continue;
        }
      }
      if (ref.loc) {
        const tab = await chrome.tabs.get(tabId);
        if (tab.url !== ref.loc) {
          const before = await sig(tabId).catch(() => "");
          await pace();
          await chrome.tabs.update(tabId, { url: ref.loc });
          await waitTabComplete(tabId);
          await injectReader(tabId);
          await runReader(tabId, (prev) => globalThis.__orientadorWebBook.waitReady(document, prev), [before]);
        }
      } else if (st.index >= 0 && ref.i === st.index + 1) {
        await injectReader(tabId);
        if (!(await next(tabId))) throw Object.assign(new Error("reader_changed"), { code: "reader_changed" });
      } else if (st.index !== ref.i) {
        await pace();
        await injectReader(tabId);
        const before = await sig(tabId);
        const ok = await runReader(tabId, (p) => globalThis.__orientadorWebBook.goToPrinted(document, p), [ref.p ?? ref.i + 1]);
        if (!ok.some(Boolean)) throw Object.assign(new Error("reader_changed"), { code: "reader_changed" });
        await runReader(tabId, (prev) => globalThis.__orientadorWebBook.waitReady(document, prev), [before]);
      }
      st.index = ref.i;
      const pg = await readCurrent(tabId);
      pages.push({ i: ref.i, p: pg.printed, text: pg.text, loc: pg.loc });
    }
    tabState.set(tabId, st);
    return { pages };
  }

  async function readToc(job) {
    const tabId = await bookTab(job.readerUrl);
    await injectReader(tabId);
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => ({
        toc: globalThis.__orientadorWebBook.tableOfContents(document),
        collapsed: globalThis.__orientadorWebBook.tocCollapsed(document),
        license: globalThis.__orientadorWebBook.licenseInfo(document),
        title: document.title,
      }),
    });
    const r = (res && res.result) || {};
    const toc = r.collapsed ? [] : r.toc || [];
    return { pages: [], toc, license: r.license, title: r.title };
  }

  async function handle(job) {
    try {
      const origin = new URL(job.readerUrl).origin;
      if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) {
        return { pages: [], error: "permission_required" };
      }
      if ((await pausedUntil(origin)) > Date.now()) return { pages: [], error: "platform_blocked" };
      const executor = () => (job.toc ? readToc(job) : job.range ? readRange(job) : readPages(job));
      return await executor();
    } catch (err) {
      return {
        pages: [],
        error: err && err.code ? err.code : "read_failed",
        detail: err && err.message ? String(err.message).slice(0, 200) : undefined,
      };
    }
  }

  async function loop() {
    if (looping) return;
    looping = true;
    const me = ++loopId;
    try {
      for (;;) {
        if (me !== loopId) return;
        const base = await resolveBase();
        if (!base) {
          await sleep(5000);
          continue;
        }
        let res;
        try {
          res = await fetch(`${base}/api/web-scanner/jobs?wait=20000`, {
            cache: "no-store",
            headers: { "x-orientador-extension": "1", "x-orientador-ext-rev": String(EXT_REV) },
            signal: AbortSignal.timeout(35000),
          });
        } catch {
          appBase = null;
          await sleep(3000);
          continue;
        }
        if (res.status === 204) continue;
        if (res.status === 426) {
          await sleep(60000);
          continue;
        }
        if (!res.ok) {
          await sleep(5000);
          continue;
        }
        const { job } = await res.json();
        if (!job) continue;
        const result = await handle(job);
        await fetch(`${base}/api/web-scanner/jobs/${encodeURIComponent(job.id)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-orientador-extension": "1" },
          body: JSON.stringify(result),
        }).catch(() => {});
      }
    } finally {
      if (me === loopId) looping = false;
    }
  }

  async function offerActiveTab(tab) {
    const base = await resolveBase();
    if (!base) return { ok: false, error: "Abra o El Orientador em localhost:3000 primeiro." };
    await injectReader(tab.id);
    const info = pickBest(await runReader(tab.id, () => globalThis.__orientadorWebBook.extract(document))) || {};
    if (!info.text || info.text.length < 80) {
      return { ok: false, error: "Não encontrei texto legível nesta aba. Abra a página de leitura do livro." };
    }
    const res = await fetch(`${base}/api/web-scanner/offers`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-orientador-extension": "1" },
      body: JSON.stringify({
        reader_url: tab.url,
        title: tab.title || "Livro web",
        platform: new URL(tab.url).hostname,
        page_count: info.total || null,
      }),
    }).catch(() => null);
    loop();
    return res && res.ok ? { ok: true } : { ok: false, error: "O servidor do El Orientador não respondeu." };
  }

  async function inspectClipTab(tab) {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["scholar_clipper.js"] });
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => globalThis.__orientadorClipper.extractCitationMetadata(document),
    });
    return (res && res.result) || null;
  }

  globalThis.OrientadorWebScanner = { loop, resolveBase, offerActiveTab, inspectClipTab, handle };
  loop();
  if (chrome.alarms) {
    chrome.alarms.create("orientador_web_scanner_loop", { periodInMinutes: 0.5 });
    chrome.alarms.onAlarm.addListener((a) => {
      if (a.name === "orientador_web_scanner_loop") loop();
    });
  }
})();
