// orientador-chrome/background.js
importScripts("web_book_worker.js");

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;
  if (msg.type === "status") {
    globalThis.OrientadorWebScanner.resolveBase().then((base) => {
      sendResponse({ ok: Boolean(base), base });
    });
    return true;
  }
  if (msg.type === "offer_active_tab" && msg.tab) {
    globalThis.OrientadorWebScanner.offerActiveTab(msg.tab)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err && err.message || err) }));
    return true;
  }
  if (msg.type === "inspect_clip" && msg.tab) {
    globalThis.OrientadorWebScanner.inspectClipTab(msg.tab)
      .then((meta) => sendResponse({ ok: true, meta }))
      .catch((err) => sendResponse({ ok: false, error: String(err && err.message || err) }));
    return true;
  }
  return false;
});
