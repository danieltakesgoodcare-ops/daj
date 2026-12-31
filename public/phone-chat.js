// What DAJ's page does for your phone (Settings, then Phone): a chat from the phone shows up here by itself, and a scan that only a page can draw,
// such as a PDF from another app, is read here. The answers and all other scans are done without the page (phone-answers.js).
(() => {
  const nap = (ms) => new Promise((go) => setTimeout(go, ms));
  let seen = null; // how many answers there were the last time

  async function show({ count, chat }) {
    if (seen !== null && count !== seen) {
      await loadChats();
      if (state.current?.id === chat && !state.busy) { state.current = await api(`/api/conversations/${chat}`); renderMessages(); }
    }
    seen = count;
  }
  /** Scans are pictures. A model on this computer that can look at pictures copies out their writing, so class chats find it. */
  async function draw(scans) {
    if (!(await api("/api/vision").catch(() => ({}))).model) return;
    for (const { id, name } of scans.reverse()) { // the newest first
      for (let calm = 0; calm < 15; calm = state.busy ? 0 : calm + 1) await nap(1000); // when nobody is chatting here
      const r = await fetch(`/api/phone/picture?id=${id}`).catch(() => ({}));
      if (r.ok) await readPickedFile(new File([await r.blob()], name), () => {}).catch(() => {}); // DAJ remembers the text by the file's fingerprint
      if (r.ok || r.status === 404) await api(`/api/phone/read?id=${id}`, { method: "POST", body: "{}" }).catch(() => {});
    }
  }
  async function on() {
    for (;;) {
      const { answered, unread = [], byPage = [] } = await api("/api/phone").catch(() => ({}));
      if (answered) await show(answered).catch(() => {});
      const mine = unread.filter((s) => byPage.includes(s.id));
      if (mine.length) await navigator.locks.request("phone-scans", { ifAvailable: true }, (lock) => lock && draw(mine)); // with DAJ open in two tabs, only one does this
      await nap(15000);
    }
  }
  setTimeout(on, 4000);
})();
