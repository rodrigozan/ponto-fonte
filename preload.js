const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ponto", {
  load: () => ipcRenderer.invoke("punches:load"),
  add: punch => ipcRenderer.invoke("punches:add", punch),
  insert: at => ipcRenderer.invoke("punches:insert", at),
  update: (id, at) => ipcRenderer.invoke("punches:update", id, at),
  location: () => ipcRenderer.invoke("location:get")
});
