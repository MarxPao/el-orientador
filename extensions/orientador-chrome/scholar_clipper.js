// orientador-chrome/scholar_clipper.js
// Clipper acadêmico passivo (1 clique): lê metadados bibliográficos APENAS da aba ativa
// (Google Acadêmico, SciELO, Portal CAPES, Crossref, DOI) sem fazer requisições extras.

(function () {
  function metaAll(doc, names) {
    const vals = [];
    for (const name of names) {
      for (const el of doc.querySelectorAll(`meta[name="${name}"], meta[property="${name}"]`)) {
        const c = (el.getAttribute("content") || "").trim();
        if (c) vals.push(c);
      }
    }
    return vals;
  }

  function firstDoiFromText(text) {
    const m = String(text || "").match(/\b(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)\b/i);
    return m ? m[1].replace(/[.,;)\]]+$/, "") : null;
  }

  function clipGoogleScholar(doc) {
    const item = doc.querySelector(".gs_r.gs_or.gs_scl, .gs_ri");
    if (!item) return null;
    const titleEl = item.querySelector("h3.gs_rt a, h3.gs_rt");
    const rawTitle = (titleEl && titleEl.textContent) || "";
    const title = rawTitle.replace(/^\[[^\]]+\]\s*/g, "").trim();
    if (!title) return null;
    const metaLine = ((item.querySelector(".gs_a") && item.querySelector(".gs_a").textContent) || "").trim();
    const parts = metaLine.split(/\s+-\s+/);
    const authors = (parts[0] || "")
      .split(",")
      .map((a) => a.replace(/…/g, "").trim())
      .filter(Boolean);
    const yearMatch = metaLine.match(/\b(19|20)\d{2}\b/);
    const year = yearMatch ? Number(yearMatch[0]) : null;
    const venue = parts[1] ? parts[1].replace(/\b(19|20)\d{2}\b.*/, "").trim() : null;
    const href = titleEl && titleEl.getAttribute && titleEl.getAttribute("href");
    const doi = firstDoiFromText(href || doc.location.href);
    return {
      title,
      authors,
      year,
      venue: venue || null,
      doi,
      url: href || doc.location.href,
      source: "google_scholar",
    };
  }

  function extractCitationMetadata(doc) {
    const host = (doc.location && doc.location.hostname) || "";
    if (/scholar\.google\./i.test(host)) {
      const gs = clipGoogleScholar(doc);
      if (gs) return gs;
    }

    const title =
      metaAll(doc, ["citation_title", "DC.Title", "og:title"])[0] ||
      ((doc.querySelector("h1") && doc.querySelector("h1").textContent) || doc.title || "").trim();
    const authors = metaAll(doc, ["citation_author", "DC.Creator"]);
    const dateRaw = metaAll(doc, ["citation_publication_date", "citation_date", "DC.Date"])[0] || "";
    const yearMatch = dateRaw.match(/\b(19|20)\d{2}\b/);
    const year = yearMatch ? Number(yearMatch[0]) : null;
    const venue =
      metaAll(doc, ["citation_journal_title", "citation_book_title", "citation_conference_title", "DC.Source"])[0] || null;
    const doi =
      metaAll(doc, ["citation_doi", "DC.Identifier"])
        .map((v) => firstDoiFromText(v))
        .find(Boolean) || firstDoiFromText((doc.body && doc.body.innerText && doc.body.innerText.slice(0, 5000)) || "");

    return {
      title: title.slice(0, 500),
      authors,
      year,
      venue,
      doi,
      url: doc.location ? doc.location.href : null,
      source: /scielo/i.test(host) ? "scielo_tab" : /periodicos\.capes/i.test(host) ? "capes_tab" : "chrome_clipper",
    };
  }

  globalThis.__orientadorClipper = { extractCitationMetadata };
})();
