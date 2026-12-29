// The only extra things DAJ's page can do inside the app: show the normal "choose a folder" window,
// and say when a lecture is recording so the computer stays awake.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("dajApp", {
  pickFolder: (current) => ipcRenderer.invoke("pick-folder", current),
  recording: (on) => ipcRenderer.send("recording", on),
  protect: (on) => ipcRenderer.send("protect", on), // no screenshots while a file from a class link is open
});
