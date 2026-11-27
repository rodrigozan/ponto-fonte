const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ponto", {
  load: () => ipcRenderer.invoke("punches:load"),
  add: punch => ipcRenderer.invoke("punches:add", punch),
  location: () => ipcRenderer.invoke("location:get")
});
