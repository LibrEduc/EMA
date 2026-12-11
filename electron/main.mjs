import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import { existsSync } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildMenuTemplate, isMenuCommand, isMenuState } from "./menu.mjs";

const electronDirectory = path.dirname(fileURLToPath(import.meta.url));
const rendererPath = path.resolve(electronDirectory, "../dist-electron/index.html");
const rendererUrl = pathToFileURL(rendererPath);
let mainWindow;
let currentWorkspacePath;
let pendingWorkspace;
let currentLanguage = "en";

function openExternalUrl(value) {
  try {
    if (["https:", "mailto:"].includes(new URL(value).protocol)) {
      void shell.openExternal(value);
    }
  } catch {
    // Ignore malformed URLs.
  }
}

function setNativeMenu(state) {
  const template = buildMenuTemplate(
    state,
    (command) => {
      if (!mainWindow || !isMenuCommand(command)) return;
      if (command.type === "action" && command.id === "restart") {
        void mainWindow.webContents
          .executeJavaScript('document.getElementById("ema-restart")?.click()', true)
          .catch(() => {});
        return;
      }
      mainWindow.webContents.send("ema:menu-command", command);
    },
    process.platform,
    app.name,
  );
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const isTrustedRenderer = (event) =>
  mainWindow &&
  event.sender === mainWindow.webContents &&
  event.senderFrame === mainWindow.webContents.mainFrame;

const WORKSPACE_MAX_BYTES = 32 * 1024 * 1024;

const OPEN_MODE_LABELS = {
  fr: { message: "Que faire des blocs existants ?", buttons: ["Annuler", "Fusionner", "Remplacer"] },
  en: { message: "What should happen to the existing blocks?", buttons: ["Cancel", "Merge", "Replace"] },
  es: { message: "¿Qué hacer con los bloques existentes?", buttons: ["Cancelar", "Fusionar", "Reemplazar"] },
  ar: { message: "ماذا تريد أن تفعل بالكتل الحالية؟", buttons: ["إلغاء", "دمج", "استبدال"] },
};

ipcMain.handle("ema:workspace-open-mode", async (event, language) => {
  if (!isTrustedRenderer(event)) return "cancel";
  const labels = Object.hasOwn(OPEN_MODE_LABELS, language) ? OPEN_MODE_LABELS[language] : OPEN_MODE_LABELS.en;
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: "question",
    message: labels.message,
    buttons: labels.buttons,
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  return response === 1 ? "merge" : response === 2 ? "replace" : "cancel";
});

ipcMain.handle("ema:workspace-open", async (event) => {
  if (!isTrustedRenderer(event)) return { canceled: true };
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: [{ name: "EMA / Blockly workspace", extensions: ["µcb", "json"] }],
  });
  if (result.canceled || result.filePaths.length === 0) return { canceled: true };
  const filePath = result.filePaths[0];
  const fileInfo = await stat(filePath);
  if (fileInfo.size > WORKSPACE_MAX_BYTES) {
    throw new Error("Workspace file exceeds the 32 MB limit.");
  }
  const text = await readFile(filePath, "utf8");
  const token = randomUUID();
  pendingWorkspace = { token, filePath };
  return { canceled: false, text, token };
});

ipcMain.handle("ema:workspace-open-accept", (event, token, replace) => {
  if (!isTrustedRenderer(event) || typeof token !== "string" ||
      typeof replace !== "boolean" || pendingWorkspace?.token !== token) {
    throw new Error("Invalid workspace open request.");
  }
  currentWorkspacePath = replace ? pendingWorkspace.filePath : undefined;
  pendingWorkspace = undefined;
});

ipcMain.handle("ema:workspace-save", async (event, request) => {
  const contents = request?.contents;
  const requestedName = request?.fileName;
  if (!isTrustedRenderer(event) || typeof contents !== "string" || typeof request?.saveAs !== "boolean" ||
      Buffer.byteLength(contents, "utf8") > WORKSPACE_MAX_BYTES) {
    throw new Error("Invalid workspace save request.");
  }
  const parsed = JSON.parse(contents);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid workspace file contents.");
  }
  const date = new Date().toISOString().slice(0, 10);
  const defaultName = `workspace_${date}.µcb`;
  const defaultPath = typeof requestedName === "string" &&
    requestedName === path.basename(requestedName) && requestedName.length <= 160
    ? requestedName
    : defaultName;
  let filePath = request.saveAs ? undefined : currentWorkspacePath;
  if (!filePath) {
    const result = await dialog.showSaveDialog(mainWindow, {
      defaultPath,
      filters: [{ name: "EMA / Blockly workspace", extensions: ["µcb", "json"] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    filePath = result.filePath;
  }
  try {
    await writeFile(filePath, contents, { encoding: "utf8", flag: "w" });
  } catch (error) {
    // Forget the path so the next Save asks where to write.
    currentWorkspacePath = undefined;
    throw error;
  }
  currentWorkspacePath = filePath;
  return { canceled: false };
});
function createMainWindow() {
  if (!existsSync(rendererPath)) {
    throw new Error(`Electron renderer not found at ${rendererPath}. Run "npm run electron:build" first.`);
  }

  currentWorkspacePath = undefined;
  pendingWorkspace = undefined;
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 800,
    minHeight: 600,
    show: false,
    webPreferences: {
      preload: path.join(electronDirectory, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.webContents.on("will-prevent-unload", (event) => {
    const messages = {
      fr: { message: "Des modifications ne sont pas enregistrées. Quitter sans enregistrer ?", buttons: ["Annuler", "Quitter"] },
      en: { message: "There are unsaved changes. Quit without saving?", buttons: ["Cancel", "Quit"] },
      es: { message: "Hay cambios sin guardar. ¿Salir sin guardar?", buttons: ["Cancelar", "Salir"] },
      ar: { message: "هناك تغييرات غير محفوظة. هل تريد الخروج دون حفظ؟", buttons: ["إلغاء", "خروج"] },
    };
    const labels = messages[currentLanguage] ?? messages.en;
    const response = dialog.showMessageBoxSync(mainWindow, {
      type: "warning", message: labels.message, buttons: labels.buttons, defaultId: 0, cancelId: 0, noLink: true,
    });
    if (response === 1) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    try {
      const destination = new URL(url);
      if (destination.protocol === "file:" && destination.host === rendererUrl.host &&
          destination.pathname === rendererUrl.pathname) return;
    } catch {
      // Block malformed navigation URLs.
    }
    event.preventDefault();
    openExternalUrl(url);
  });

  void mainWindow.loadFile(rendererPath);
}

app.setName("EMA");

ipcMain.on("ema:menu-state", (event, state) => {
  if (!mainWindow || event.sender !== mainWindow.webContents ||
      event.senderFrame !== mainWindow.webContents.mainFrame || !isMenuState(state)) return;
  currentLanguage = state.language;
  setNativeMenu(state);
});

app.whenReady().then(() => {
  createMainWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});