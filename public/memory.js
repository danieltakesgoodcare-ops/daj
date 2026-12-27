// "What DAJ remembers" (memory.js on this computer): read, change and delete the notes DAJ made from your chats in a class.
(() => {
  let code = "";
  document.addEventListener("click", async (e) => {
    const of = e.target.closest("[data-memory]")?.dataset.memory;
    if (!of) return;
    try {
      const { on, notes } = await api(`/api/memory?code=${encodeURIComponent(of)}`);
      code = of;
      $("memoryTitle").textContent = `What DAJ remembers: ${courseLabel(of)}`;
      $("memoryText").value = notes.map((n) => n.text).join("\n");
      $("memoryOn").checked = on;
      $("memoryNote").textContent = "";
      $("memoryDialog").showModal();
    } catch (err) { alert(err.message); }
  });
  $("memoryCancel").addEventListener("click", () => $("memoryDialog").close());
  $("memoryForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/api/memory", { method: "PUT", body: JSON.stringify({ code, text: $("memoryText").value, on: $("memoryOn").checked }) });
      $("memoryDialog").close();
    } catch (err) { $("memoryNote").textContent = err.message; }
  });
})();
