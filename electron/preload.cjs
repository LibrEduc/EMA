const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("emaDesktop", Object.freeze({
  updateMenu: (state) => ipcRenderer.send("ema:menu-state", state),
  onMenuCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on("ema:menu-command", listener);
    return () => ipcRenderer.removeListener("ema:menu-command", listener);
  },
  openWorkspace: () => ipcRenderer.invoke("ema:workspace-open"),
  chooseWorkspaceOpenMode: (language) => ipcRenderer.invoke("ema:workspace-open-mode", language),
  acceptOpenedWorkspace: (token, replace) => ipcRenderer.invoke("ema:workspace-open-accept", token, replace),
  saveWorkspace: (contents, fileName, saveAs) =>
    ipcRenderer.invoke("ema:workspace-save", { contents, fileName, saveAs }),
}));