// Everything you make is kept on the phone first (IndexedDB) and goes to the box piece by piece.
// It leaves the phone only when the box has all of it, so without a connection nothing is lost.
"use strict";
(function (root) {
  const PIECE = 1024 * 1024;
  const live = new Map(); // the recording that is still growing, shared with the sender
  const letGo = new Map();
  let db = null, last = 0;
  const outbox = { api: null, onChange: () => {}, error: null, sent: new Map() }; // api: how app.js reaches the box. sent: how far each item is

  const connect = () => (db ||= new Promise((resolve, reject) => {
    const r = indexedDB.open("daj", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("items", { keyPath: "id" }); r.result.createObjectStore("pieces"); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(new Error("This browser doesn't let DAJ keep anything. Is it a private window?"));
  }));
  async function tx(mode, work, again = true) {
    try {
      const d = await connect();
      return await new Promise((resolve, reject) => {
        const t = d.transaction(["items", "pieces"], mode);
        const r = work(t.objectStore("items"), t.objectStore("pieces"));
        t.oncomplete = () => resolve(r?.result);
        t.onerror = t.onabort = () => reject(t.error || new Error("The phone couldn't keep that."));
      });
    } catch (e) {
      if (e?.name === "QuotaExceededError") throw new Error("This phone is full. Free up some space, then try again.");
      db = null; // iPhones cut this connection when the app sleeps for long
      if (again) return tx(mode, work, false);
      throw e;
    }
  }
  const range = (id) => IDBKeyRange.bound([id, 0], [id, Infinity]);
  const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const save = (item) => tx("readwrite", (items) => items.put(item));
  const fresh = (meta, open) => { const id = newId(); last = Math.max(last + 1, Date.now()); return { id, up: id, at: last, meta, bytes: 0, open, partial: false, problem: "" }; };

  outbox.list = async () => (await tx("readonly", (items) => items.getAll())).map((i) => live.get(i.id) || i).sort((a, b) => a.at - b.at);
  outbox.drop = (id) => { outbox.sent.delete(id); return tx("readwrite", (items, pieces) => { items.delete(id); pieces.delete(range(id)); }); };

  /** Keep a finished file, or a question (which has no file). */
  outbox.add = async (meta, blob = null) => {
    const item = fresh(meta, false);
    try {
      for (let at = 0; blob && at < blob.size; at += PIECE) { const part = await blob.slice(at, at + PIECE).arrayBuffer(); await tx("readwrite", (_, pieces) => pieces.put(part, [item.id, at])); }
      item.bytes = blob?.size || 0;
      await save(item);
    } catch (e) { await outbox.drop(item.id).catch(() => {}); throw e; } // half a file would only keep the phone full
    added = true;
    outbox.send();
    return item;
  };
  /** A recording: grow() keeps each piece at once, so at most the last seconds are lost if the phone dies. */
  outbox.begin = async (meta) => {
    const item = fresh(meta, true);
    navigator.locks?.request(item.id, () => new Promise((free) => letGo.set(item.id, free))); // held while it grows, so DAJ in a second tab leaves it alone. It's gone when this page is
    await save(item);
    live.set(item.id, item);
    return item;
  };
  let growing = Promise.resolve(); // one piece after the other. One that doesn't fit is left out, and the next goes on from there
  outbox.grow = (item, bytes) => (growing = growing.catch(() => {}).then(async () => {
    const at = item.bytes;
    item.bytes += bytes.byteLength;
    try { await tx("readwrite", (items, pieces) => { pieces.put(bytes.buffer, [item.id, at]); return items.put(item); }); } catch (e) { item.bytes = at; throw e; }
    outbox.send();
  }));
  outbox.end = async (item, partial = false) => {
    await growing.catch(() => {});
    Object.assign(item, { open: false, partial });
    live.delete(item.id);
    if (item.bytes) await save(item); else await outbox.drop(item.id);
    letGo.get(item.id)?.();
    outbox.send();
  };
  /** After the page was closed in the middle of a recording: what's there is a finished recording that stopped early. */
  outbox.recover = async () => {
    const stopped = (id) => outbox.list().then((all) => { const item = all.find((i) => i.id === id && i.open && !live.has(id)); return item && outbox.end(item, true); });
    for (const { id, open } of await outbox.list()) if (open && !live.has(id)) await (navigator.locks ? navigator.locks.request(id, { ifAvailable: true }, (mine) => mine && stopped(id)) : stopped(id));
  };
  outbox.retry = async (id) => { const item = (await outbox.list()).find((i) => i.id === id); Object.assign(item, { problem: "", up: newId(), over: false }); await save(item); outbox.send(); };

  async function sendOne(item) {
    const { api } = outbox;
    if (item.meta.kind === "question") { await api("/api/questions", { method: "POST", body: { ...item.meta, id: item.up } }); return outbox.drop(item.id); }
    const pcm = item.meta.type === "pcm";
    const box = await api("/api/uploads", { method: "POST", body: { ...item.meta, id: item.up, ...(pcm ? {} : { size: item.bytes }) } }); // also says how far an earlier try got
    if (outbox.error) { outbox.error = null; outbox.onChange(); } // the box is there again
    if (box.state === "rejected") throw Object.assign(new Error(box.error), { status: 415 });
    let at = box.received;
    if (box.state === "confirmed" && at < item.bytes) throw Object.assign(new Error("DAJ already filed the first part."), { status: 409 });
    const keys = await tx("readonly", (_, pieces) => pieces.getAllKeys(range(item.id)));
    const part = (key) => tx("readonly", (_, pieces) => pieces.get(key)).then((b) => new Uint8Array(b));
    for (const [n, key] of keys.entries()) {
      if (added && item.meta.kind === "lecture") return; // a page or a question goes first, then it goes on from here
      if (keys[n + 1]?.[1] <= at) continue;
      const bytes = (await part(key)).subarray(at - key[1]);
      if (!bytes.length) continue;
      at = (await api(`/api/uploads/${item.up}?offset=${at}`, { method: "PUT", body: bytes, seconds: 90 })).received;
      outbox.sent.set(item.id, at);
      outbox.onChange();
    }
    if (item.open) return;
    const h = new DajSha256.Sha256();
    for (const key of keys) h.update(await part(key));
    await api(`/api/uploads/${item.up}/done`, { method: "POST", body: { bytes: item.bytes, sha256: h.hex(), partial: item.partial }, seconds: 180 });
    await outbox.drop(item.id);
  }

  let busy = false, more = false, added = false;
  outbox.send = async () => {
    more = true;
    if (busy || !outbox.api) return;
    busy = true;
    try {
      while (more) {
        more = added = false;
        for (const item of (await outbox.list()).sort((a, b) => (a.meta.kind === "lecture") - (b.meta.kind === "lecture"))) { // recordings are long, so they go last
          if (item.problem || (item.open && !live.has(item.id))) continue; // open but not ours: another tab is recording it
          try { await sendOne(item); } catch (e) {
            // No connection, a full box or a key it doesn't know: everything waits. Anything else is about this one item.
            if (!e.status || e.status >= 500 || e.status === 401 || e.status === 429) throw e;
            if (!(await tx("readonly", (items) => items.getKey(item.id)))) continue; // another tab has sent it meanwhile
            if ([409, 422].includes(e.status) && !item.over) { Object.assign(item, { over: true, up: newId() }); more = true; } // start it over once
            else item.problem = e.message;
            await save(item);
          }
        }
      }
      outbox.error = null;
    } catch (e) {
      outbox.error = e;
      if (more) setTimeout(outbox.send, 1000); // asked again meanwhile, for example because the connection is back
      more = false;
    } finally { busy = false; }
    outbox.onChange();
  };
  outbox.busy = () => busy;
  root.DajOutbox = outbox;
})(self);
