// orientador-chrome/popup.js
(function () {
  const statusEl = document.getElementById("status");
  const feedbackEl = document.getElementById("feedback");
  const clipPreviewEl = document.getElementById("clip-preview");
  const tokenInput = document.getElementById("token-input");
  const projectSelect = document.getElementById("project-select");
  const offerBtn = document.getElementById("btn-offer");
  const clipBtn = document.getElementById("btn-clip");

  let appBase = null;
  let activeTab = null;
  let detectedMeta = null;

  function setFeedback(text, isError = false) {
    feedbackEl.textContent = text;
    feedbackEl.className = isError ? "msg err" : "msg";
  }

  async function ensureHostPermission(url) {
    const origin = new URL(url).origin + "/*";
    const has = await chrome.permissions.contains({ origins: [origin] });
    if (has) return true;
    return chrome.permissions.request({ origins: [origin] });
  }

  async function loadProjects(token) {
    if (!appBase || !token) return;
    try {
      const r = await fetch(`${appBase}/api/projects`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) {
        projectSelect.innerHTML = '<option value="">Token inválido ou expirado</option>';
        return;
      }
      const projects = await r.json();
      if (!Array.isArray(projects) || projects.length === 0) {
        projectSelect.innerHTML = '<option value="">Nenhum projeto encontrado</option>';
        return;
      }
      projectSelect.innerHTML = projects
        .map((p) => `<option value="${p.id}">${p.title}</option>`)
        .join("");
    } catch {
      projectSelect.innerHTML = '<option value="">Erro ao carregar projetos</option>';
    }
  }

  async function init() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTab = tab;

    const status = await chrome.runtime.sendMessage({ type: "status" });
    appBase = status && status.base ? status.base : null;
    statusEl.textContent = appBase ? `Conectado em ${appBase}` : "El Orientador offline (abra localhost:3000)";
    statusEl.className = appBase ? "status ok" : "status off";

    const stored = await chrome.storage.local.get(["orientadorToken"]);
    if (stored.orientadorToken) {
      tokenInput.value = stored.orientadorToken;
      await loadProjects(stored.orientadorToken);
    }

    if (activeTab && /^https?:\/\//i.test(activeTab.url || "")) {
      const perm = await chrome.permissions.contains({ origins: [new URL(activeTab.url).origin + "/*"] });
      if (perm) {
        const res = await chrome.runtime.sendMessage({ type: "inspect_clip", tab: activeTab });
        if (res && res.ok && res.meta) {
          detectedMeta = res.meta;
          clipPreviewEl.innerHTML = `<div class="meta-title">${res.meta.title || "Sem título"}</div>` +
            `<div class="meta-sub">${(res.meta.authors || []).slice(0, 3).join("; ")}${res.meta.year ? ` (${res.meta.year})` : ""}${res.meta.doi ? ` · DOI ${res.meta.doi}` : ""}</div>`;
        } else {
          clipPreviewEl.textContent = "Clique em salvar para autorizar a leitura desta aba.";
        }
      } else {
        clipPreviewEl.textContent = "Autorize a leitura da aba ao clicar abaixo (permissão explícita por site).";
      }
    }
  }

  tokenInput.addEventListener("change", async () => {
    const token = tokenInput.value.trim();
    await chrome.storage.local.set({ orientadorToken: token });
    await loadProjects(token);
  });

  offerBtn.addEventListener("click", async () => {
    if (!activeTab || !/^https?:\/\//i.test(activeTab.url || "")) {
      setFeedback("Abra um livro web válido antes de oferecer.", true);
      return;
    }
    offerBtn.disabled = true;
    setFeedback("Solicitando permissão e enviando índice…");
    try {
      const granted = await ensureHostPermission(activeTab.url);
      if (!granted) {
        setFeedback("Permissão negada para este site.", true);
        return;
      }
      const res = await chrome.runtime.sendMessage({ type: "offer_active_tab", tab: activeTab });
      if (res && res.ok) {
        setFeedback("Livro oferecido! Volte à aba Referências › Scanner Web para importar.");
      } else {
        setFeedback((res && res.error) || "Falha ao oferecer livro.", true);
      }
    } finally {
      offerBtn.disabled = false;
    }
  });

  clipBtn.addEventListener("click", async () => {
    const token = tokenInput.value.trim();
    const projectId = projectSelect.value;
    if (!appBase) {
      setFeedback("Abra o El Orientador primeiro.", true);
      return;
    }
    if (!token || !projectId) {
      setFeedback("Cole seu token e selecione o projeto.", true);
      return;
    }
    clipBtn.disabled = true;
    setFeedback("Capturando referência…");
    try {
      const granted = await ensureHostPermission(activeTab.url);
      if (!granted) {
        setFeedback("Permissão negada para este site.", true);
        return;
      }
      if (!detectedMeta) {
        const res = await chrome.runtime.sendMessage({ type: "inspect_clip", tab: activeTab });
        if (res && res.ok) detectedMeta = res.meta;
      }
      if (!detectedMeta || !detectedMeta.title) {
        setFeedback("Não foi possível extrair título acadêmico desta aba.", true);
        return;
      }
      const resp = await fetch(`${appBase}/api/web-scanner/clip`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ project_id: projectId, ...detectedMeta }),
      });
      if (!resp.ok) {
        setFeedback("Falha ao salvar referência no projeto.", true);
        return;
      }
      const data = await resp.json();
      setFeedback(
        data.duplicate ? "Esta referência já estava salva na biblioteca do projeto." : "Referência salva na biblioteca do projeto."
      );
    } finally {
      clipBtn.disabled = false;
    }
  });

  void init();
})();
