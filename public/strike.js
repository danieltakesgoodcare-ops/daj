/* Open a document or an answer in Strike Notes, the free notes app for tablet and pen. The two pages talk to each other in the browser:
 * DAJ opens Strike Notes, waits until it says it's ready, and hands the document over. No server sees it, and Strike Notes asks before it opens it. */
(function (root) {
  const PUBLIC = "https://danieltakesgoodcare-ops.github.io/strike-notes/";
  const RAW = /\.(pdf|png|jpe?g|webp|heic)$/i;
  /** An answer as plain typed text: what markdown marks up would only be in the way on paper. */
  const plain = (md) => String(md || "").replace(/^```[^\n]*$/gm, "").replace(/^#{1,6}\s+(.*)$/gm, (_, t) => t.toUpperCase()).replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g, "$1$2").replace(/`([^`\n]+)`/g, "$1").replace(/^\s*[-*+]\s+/gm, "• ").replace(/\[([^\]\n]+)\]\((?:https?:)[^)\s]+\)/g, "$1").replace(/\n{3,}/g, "\n\n").trim();
  /** Only a web address with https, or this computer. */
  const address = (u) => { try { const x = new URL(String(u).trim()); return x.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(x.hostname) ? x.href.split("#")[0] : ""; } catch { return ""; } };
  const api = { plain, address, RAW };
  if (typeof module === "object" && module.exports) { module.exports = api; return; }

  function where(change) {
    const saved = address(localStorage.getItem("daj.strike"));
    if (saved && !change) return saved;
    const said = prompt("Where do you use Strike Notes? Keep this address for the free public app, or type the one of your own server.", saved || PUBLIC);
    if (said === null) return "";
    const good = address(said);
    if (!good) { alert("That isn't a web address that starts with https://"); return ""; }
    localStorage.setItem("daj.strike", good);
    return good;
  }
  /** get: () => Promise<{name, bytes} | {name, text}> */
  function send(get, change) {
    const url = where(change);
    if (!url) return;
    const tab = window.open(`${url}#from-daj`, "_blank"), origin = new URL(url).origin; // at once, or the browser blocks it
    if (!tab) return alert("Your browser blocked the new tab. Allow pop-ups for DAJ and try again.");
    const ready = new Promise((ok, no) => {
      const hear = (e) => { if (e.source === tab && e.origin === origin && e.data?.strikeNotes === "ready") { stop(); ok(); } };
      const late = setTimeout(() => { stop(); no(new Error("Strike Notes didn't answer. Open it once by itself, so it updates, and try again.")); }, 30000);
      const stop = () => { clearTimeout(late); window.removeEventListener("message", hear); };
      window.addEventListener("message", hear);
    });
    Promise.all([get(), ready]).then(([d]) => tab.postMessage({ daj: "open", ...d }, origin, d.bytes ? [d.bytes] : []), (e) => alert(e.message));
  }
  const file = (path, place) => async () => {
    const q = `path=${encodeURIComponent(path)}&place=${encodeURIComponent(place || "")}`, name = path.split(/[\\/]/).pop();
    if (!RAW.test(name)) { const f = await root.api(`/api/file?${q}`); return { name: f.name.replace(/\.[^.]+$/, ""), text: f.text }; }
    const r = await fetch(`/api/file/raw?${q}`);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "DAJ couldn't read that file.");
    return { name, bytes: await r.arrayBuffer() };
  };
  root.dajStrike = { ...api, sendFile: (path, place) => send(file(path, place)), sendText: (name, text) => send(async () => ({ name, text: plain(text) })) };
})(typeof window === "object" ? window : globalThis);
