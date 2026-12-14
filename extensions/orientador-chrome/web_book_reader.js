// orientador-chrome/web_book_reader.js
// Leitor DOM genérico para livros web (portado do teacher-ai-app).
// Expõe globalThis.__orientadorWebBook. Não usa IA, não armazena nada em disco e
// não contorna login/DRM: apenas lê a página já aberta pelo estudante logado.

(function () {
  const READER_REV = 1;
  if (globalThis.__orientadorWebBook && globalThis.__orientadorWebBook.rev === READER_REV) return;

  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "NAV", "HEADER", "FOOTER", "ASIDE",
    "BUTTON", "SELECT", "OPTION", "SVG", "TEMPLATE", "IFRAME", "FORM", "INPUT", "TEXTAREA"
  ]);
  const BLOCK_TAGS = new Set([
    "P", "DIV", "SECTION", "ARTICLE", "LI", "UL", "OL", "TR", "TABLE",
    "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "FIGURE",
    "FIGCAPTION", "BR", "HR", "DL", "DT", "DD", "MAIN"
  ]);
  const NEXT_RE = /pr[óo]xim|seguinte|avan[çc]|\bnext\b|\bforward\b|^\s*[›»→>]\s*$/i;
  const BOILERPLATE_RE = /attribution|citation|copyright|licen[sc]e|footnote-?nav|print-copy|prev-next/i;
  const UI_ROLE_RE = /^(navigation|toolbar|menu|menubar|banner|contentinfo|dialog|tablist|search)$/i;
  const AI_BAN_RE = /[^.\n]{0,160}(?:may not|must not|cannot|shall not|is prohibited|n[ãa]o pode|n[ãa]o podem|é proibid[oa]|vedad[oa])[^.\n]{0,200}(?:large language model|\bLLMs?\b|generative AI|artificial intelligence|machine learning|intelig[êe]ncia artificial|IA generativa|aprendizado de m[áa]quina)[^.\n]{0,160}\.?/i;

  function isHidden(el) {
    if (el.getAttribute && el.getAttribute("aria-hidden") === "true") return true;
    if (el.hidden) return true;
    const view = el.ownerDocument && el.ownerDocument.defaultView;
    if (!view || !view.getComputedStyle) return false;
    const st = view.getComputedStyle(el);
    return st.display === "none" || st.visibility === "hidden";
  }

  function mathText(el) {
    const ann = el.querySelector && el.querySelector('annotation[encoding="application/x-tex"]');
    if (ann && ann.textContent) return ` $${ann.textContent.trim()}$ `;
    const mml = String(el.tagName).toUpperCase() === "MATH" ? el : el.querySelector && el.querySelector("math");
    const copy = (mml || el).cloneNode(true);
    if (copy.querySelectorAll) copy.querySelectorAll("annotation, annotation-xml").forEach((a) => a.remove());
    return ` ${(copy.textContent || "").replace(/\s+/g, " ").trim()} `;
  }

  function blockText(root) {
    const out = [];
    const walk = (node) => {
      if (node.nodeType === 3) {
        out.push(node.nodeValue.replace(/\s+/g, " "));
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node;
      const tag = String(el.tagName).toUpperCase();
      if (tag === "MATH" || tag === "MJX-CONTAINER" || (el.classList && el.classList.contains("katex"))) {
        out.push(mathText(el));
        return;
      }
      if (SKIP_TAGS.has(tag)) return;
      if (BOILERPLATE_RE.test(`${el.id || ""} ${typeof el.className === "string" ? el.className : ""}`)) return;
      const role = el.getAttribute("role") || "";
      if (UI_ROLE_RE.test(role)) return;
      if (isHidden(el)) return;
      if (tag === "IMG") {
        const alt = (el.getAttribute("alt") || "").trim();
        if (alt.length > 3) out.push(`\n[Figura: ${alt}]\n`);
        return;
      }
      const block = BLOCK_TAGS.has(tag);
      if (block) out.push("\n");
      if (/^H[1-6]$/.test(tag)) out.push("\n");
      if (tag === "LI") out.push("- ");
      for (const child of el.childNodes) walk(child);
      if (tag === "TD" || tag === "TH") out.push(" | ");
      if (block) out.push("\n");
    };
    walk(root);
    return out
      .join("")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function contentRoot(doc) {
    const candidates = Array.from(
      doc.querySelectorAll(
        'main, [role="main"], article, [class*="page" i], [class*="content" i], [id*="viewer" i], [class*="reader" i], [class*="chapter" i]'
      )
    );
    let best = doc.body;
    let bestLen = 0;
    for (const el of candidates) {
      if (isHidden(el)) continue;
      if (BOILERPLATE_RE.test(`${el.id || ""} ${typeof el.className === "string" ? el.className : ""}`)) continue;
      const len = (el.innerText || el.textContent || "").length;
      if (len > bestLen * 1.15 || (best && best.contains(el) && len > bestLen * 0.8)) {
        best = el;
        bestLen = len;
      }
    }
    return best || doc.body;
  }

  function pageInfo(doc) {
    const result = {};
    const inputs = Array.from(doc.querySelectorAll("input"));
    for (const inp of inputs) {
      const label = `${inp.getAttribute("aria-label") || ""} ${inp.getAttribute("placeholder") || ""} ${inp.name || ""} ${inp.id || ""}`;
      if (/p[áa]g|page/i.test(label) && /^\d{1,4}$/.test(String(inp.value || "").trim())) {
        result.printed = Number(inp.value);
        break;
      }
    }
    const small = Array.from(
      doc.querySelectorAll('[class*="page" i], [aria-label*="pág" i], [aria-label*="page" i], [id*="page" i]')
    );
    for (const el of small) {
      const t = (el.textContent || "").trim();
      if (!t || t.length > 40) continue;
      const m = t.match(/(?:p[áa]g(?:ina)?\.?|page)?\s*(\d{1,4})\s*(?:\/|de|of)\s*(\d{1,4})/i);
      if (m) {
        result.printed = result.printed || Number(m[1]);
        result.total = Number(m[2]);
        break;
      }
      const m2 = t.match(/^(?:p[áa]g(?:ina)?\.?|page)\s*(\d{1,4})$/i);
      if (m2 && !result.printed) result.printed = Number(m2[1]);
    }
    return result;
  }

  function loginRequired(doc) {
    return Array.from(doc.querySelectorAll('input[type="password"]')).some((el) => !isHidden(el));
  }

  function signature(doc) {
    const t = (contentRoot(doc).textContent || "").replace(/\s+/g, " ");
    return `${t.length}:${t.slice(0, 200)}:${t.slice(-200)}`;
  }

  function findNextControl(doc) {
    const usable = (el) => !isHidden(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true";
    const rel = Array.from(doc.querySelectorAll('a[rel~="next"]')).find(usable);
    if (rel) return rel;
    const els = Array.from(doc.querySelectorAll('button, a, [role="button"]'));
    for (const el of els) {
      if (!usable(el)) continue;
      const label = [el.getAttribute("aria-label"), el.getAttribute("title"), (el.textContent || "").trim()]
        .filter((t) => t && t.length <= 40)
        .join(" ");
      const cls = String(el.className || "");
      if (
        label
          ? NEXT_RE.test(label) && !/anterior|previous|prev\b|voltar/i.test(label)
          : NEXT_RE.test(cls) && !/prev|anterior/i.test(cls)
      ) {
        return el;
      }
    }
    return null;
  }

  function goNext(doc) {
    const ctl = findNextControl(doc);
    if (ctl) {
      ctl.click();
      return "button";
    }
    const ev = { key: "ArrowRight", code: "ArrowRight", keyCode: 39, which: 39, bubbles: true };
    doc.dispatchEvent(new KeyboardEvent("keydown", ev));
    doc.dispatchEvent(new KeyboardEvent("keyup", ev));
    return "key";
  }

  function goToPrinted(doc, printed) {
    const inp = Array.from(doc.querySelectorAll("input")).find((i) =>
      /p[áa]g|page/i.test(`${i.getAttribute("aria-label") || ""} ${i.getAttribute("placeholder") || ""} ${i.name || ""} ${i.id || ""}`)
    );
    if (!inp) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(inp, String(printed));
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
    if (inp.form) inp.form.requestSubmit ? inp.form.requestSubmit() : inp.form.submit();
    return true;
  }

  function waitReady(doc, prevSig, max = 5000) {
    return new Promise((resolve) => {
      const start = Date.now();
      let timer = null;
      const done = () => {
        obs.disconnect();
        clearTimeout(timer);
        clearTimeout(cap);
        resolve(signature(doc) !== prevSig);
      };
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (!prevSig || signature(doc) !== prevSig || Date.now() - start > max) done();
          else arm();
        }, 300);
      };
      const obs = new MutationObserver(arm);
      obs.observe(doc.documentElement, { subtree: true, childList: true, characterData: true });
      const cap = setTimeout(done, max);
      arm();
    });
  }

  function extract(doc) {
    const info = pageInfo(doc);
    return {
      text: blockText(contentRoot(doc)),
      printed: info.printed,
      total: info.total,
      loc: doc.location ? doc.location.href : undefined,
    };
  }

  function platformChallenge(doc) {
    if (
      doc.querySelector(
        'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, .cf-turnstile, #challenge-form'
      )
    ) {
      return "captcha";
    }
    const t = ((doc.body && doc.body.textContent) || "").slice(0, 4000);
    if (
      /too many requests|unusual traffic|are you a robot|verify you are human|muitas (requisi[çc][õo]es|solicita[çc][õo]es)|tr[áa]fego incomum|acesso (temporariamente )?bloqueado/i.test(
        t
      )
    ) {
      return "rate_limit";
    }
    return null;
  }

  async function extractUrl(url) {
    let res;
    try {
      res = await fetch(url, { credentials: "include" });
    } catch {
      return null;
    }
    if (res.status === 429 || res.status === 403 || res.status === 503) return { blocked: `http_${res.status}` };
    if (res.status === 404 || res.status === 410) return { missing: true };
    if (!res.ok || !/html/i.test(res.headers.get("content-type") || "")) return null;
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    const challenge = platformChallenge(doc);
    if (challenge) return { blocked: challenge };
    const info = pageInfo(doc);
    const nx = findNextControl(doc);
    const href = nx && nx.getAttribute && nx.getAttribute("href");
    const next = href && !href.startsWith("#") && !/^javascript:/i.test(href) ? new URL(href, url).href : null;
    return {
      text: blockText(contentRoot(doc)),
      printed: info.printed,
      total: info.total,
      loc: url,
      next,
      login: loginRequired(doc),
    };
  }

  function tableOfContents(doc) {
    const here = new URL(doc.location.href);
    const bookPath = here.pathname.replace(/\/(pages?|chapter|part|front-matter|back-matter|section|reader?)\/.*$/i, "/");
    const prefix = "/" + bookPath.split("/").filter(Boolean).slice(0, 2).map((s) => s + "/").join("");
    const seen = new Set();
    const out = [];
    const box = [
      ...doc.querySelectorAll(
        'nav[aria-label*="contents" i], nav[aria-label*="sumário" i], [data-testid="toc"], ol.toc, ul.toc, #toc, nav[class*="toc" i]'
      ),
    ].find((el) => el.querySelectorAll("a[href]").length >= 5);
    for (const a of (box || doc).querySelectorAll("a[href]")) {
      if ((a.getAttribute("href") || "").startsWith("#")) continue;
      let u;
      try {
        u = new URL(a.getAttribute("href"), here);
      } catch {
        continue;
      }
      if (u.origin !== here.origin || !u.pathname.startsWith(prefix)) continue;
      u.hash = "";
      u.search = "";
      const key = u.href;
      const title = (a.textContent || "").replace(/\s+/g, " ").trim();
      if (seen.has(key) || !title || title.length > 160 || /^(next|previous|anterior|pr[óo]xim)/i.test(title)) continue;
      seen.add(key);
      out.push({ url: key, title });
    }
    return out;
  }

  function tocCollapsed(doc) {
    const nav = doc.querySelector(
      'nav[aria-label*="contents" i], nav[aria-label*="sumário" i], [data-testid="toc"], nav[class*="toc" i], [role="tree"]'
    );
    if (!nav) return 0;
    return nav.querySelectorAll('[aria-expanded="false"], details:not([open])').length;
  }

  function cleanExcerpt(raw) {
    const text = raw.trim();
    const verb = text.search(/\b(may not|must not|cannot|shall not|is prohibited|não pode|não podem|é proibid|vedad)/i);
    const before = verb > 0 ? text.slice(0, verb) : "";
    const cut = Math.max(before.lastIndexOf(": "), before.lastIndexOf(". "), before.lastIndexOf("; "));
    let out = cut >= 0 ? text.slice(cut + 2) : text;
    if (cut < 0 && verb > 0) {
      const starts = [...before.matchAll(/(?:^|\s)(This|The|These|Este|Esta|Estes|O|A|Os|As|Nenhum|Nenhuma)\s/g)];
      if (starts.length) out = text.slice(starts[starts.length - 1].index + (starts[starts.length - 1][0].startsWith(" ") ? 1 : 0));
    }
    return out.slice(0, 400);
  }

  function licenseInfo(doc) {
    const m = ((doc.body && doc.body.textContent) || "").replace(/\s+/g, " ").match(AI_BAN_RE);
    return m ? { aiBlocked: true, excerpt: cleanExcerpt(m[0]) } : { aiBlocked: false };
  }

  globalThis.__orientadorWebBook = {
    rev: READER_REV,
    tableOfContents,
    tocCollapsed,
    licenseInfo,
    platformChallenge,
    blockText,
    contentRoot,
    pageInfo,
    loginRequired,
    signature,
    findNextControl,
    goNext,
    goToPrinted,
    waitReady,
    extract,
    extractUrl,
  };
})();
