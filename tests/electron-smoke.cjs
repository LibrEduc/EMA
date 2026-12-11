const assert = require("node:assert/strict");
const { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { app, BrowserWindow, dialog, Menu, session } = require("electron");

const userData = mkdtempSync(path.join(tmpdir(), "ema-electron-smoke-"));
const workspaceFilePath = path.join(userData, "workspace-roundtrip.µcb");
let saveDialogPath = workspaceFilePath;
let openDialogGate;
let openDialogCalls = 0;
let saveDialogCalls = 0;
let openMode = 0;
let openModeCalls = 0;
let closePromptCalls = 0;
app.setPath("userData", userData);
dialog.showSaveDialog = async () => {
  saveDialogCalls += 1;
  return { canceled: false, filePath: saveDialogPath };
};
dialog.showOpenDialog = async () => {
  openDialogCalls += 1;
  if (openDialogGate) return openDialogGate;
  return { canceled: false, filePaths: [workspaceFilePath] };
};
dialog.showMessageBox = async () => {
  openModeCalls += 1;
  return { response: openMode, checkboxChecked: false };
};
dialog.showMessageBoxSync = () => {
  closePromptCalls += 1;
  return 0;
};

const waitUntil = async (check, message) => {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(message);
};

const findItem = (menu, label) => {
  for (const item of menu.items) {
    if (item.label === label) return item;
    const nested = item.submenu && findItem(item.submenu, label);
    if (nested) return nested;
  }
  return undefined;
};

const clickMenuItem = (window, label) => {
  const item = findItem(Menu.getApplicationMenu(), label);
  assert.ok(item, `Menu item "${label}" is missing`);
  item.click(undefined, window, {});
};

(async () => {
  await import("../electron/main.mjs");
  await app.whenReady();
  const window = await waitUntil(() => BrowserWindow.getAllWindows()[0], "Electron window was not created");
  const evaluate = (source) => window.webContents.executeJavaScript(source);
  await waitUntil(
    () => Menu.getApplicationMenu()?.items.length >= 6 && window.webContents.isLoading() === false,
    "Native menus were not initialized",
  );
  assert.equal(await evaluate('Boolean(document.getElementById("ema-workspace"))'), true);
  assert.equal(await evaluate('typeof window.emaDesktop'), "object");
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".ema-header")).display'), "none");
  assert.ok(findItem(Menu.getApplicationMenu(), "Ouvrir…"), "Open workspace command missing from File menu");
  assert.ok(findItem(Menu.getApplicationMenu(), "Enregistrer"), "Save workspace command missing from File menu");
  assert.ok(findItem(Menu.getApplicationMenu(), "Enregistrer sous…"), "Save As command missing from File menu");
  assert.ok(findItem(Menu.getApplicationMenu(), "Télécharger pour le Hub"), "Hub download command missing from File menu");
  await evaluate('window.confirm = () => true; window.alert = (message) => { window.lastAlert = message; }; void 0');
  session.defaultSession.on("will-download", (_event, item) => {
    item.setSavePath(path.join(userData, item.getFilename()));
  });

  const languageOption = await evaluate(`(() => {
    const option = Array.from(document.querySelectorAll("#ema-lang option")).find(item => item.value === "fr");
    return { label: option.textContent.trim(), value: option.value };
  })()`);
  const languageItem = findItem(Menu.getApplicationMenu(), languageOption.label);
  assert.ok(languageItem, "French language missing from native menu");
  languageItem.click(undefined, window, {});
  await waitUntil(() => evaluate('document.getElementById("ema-lang").value === "fr"'), "Language menu command did not update the renderer");
  await waitUntil(() => findItem(Menu.getApplicationMenu(), "Réglages"), "Menu labels did not update after language change");

  const codeOption = await evaluate(`(() => {
    const option = Array.from(document.querySelectorAll('input[name="ema-code-target"]')).find(item => item.value === "micropython");
    return { label: option.parentElement.querySelector("span").textContent.trim(), value: option.value };
  })()`);
  const codeItem = findItem(Menu.getApplicationMenu(), codeOption.label);
  assert.ok(codeItem, "MicroPython target missing from native menu");
  codeItem.click(undefined, window, {});
  await waitUntil(() => evaluate('document.querySelector("input[name=ema-code-target][value=micropython]").checked'), "Code target menu command did not update the renderer");

  const showCode = findItem(Menu.getApplicationMenu(), "Voir le code");
  assert.ok(showCode, "Code drawer command missing from View menu");
  showCode.click(undefined, window, {});
  await waitUntil(() => evaluate('document.querySelector(".ema-code-drawer").open'), "Code drawer command did not open the panel");

  findItem(Menu.getApplicationMenu(), "Enregistrer").click(undefined, window, {});
  await waitUntil(() => existsSync(workspaceFilePath), "Save menu did not create a workspace file");
  const savedProject = JSON.parse(readFileSync(workspaceFilePath, "utf8"));
  assert.equal(savedProject.language, "fr");
  assert.equal(savedProject.codeTarget, "micropython");
  assert.ok(savedProject.workspace, "Saved file did not contain Blockly workspace state");

  const markerId = "ema-roundtrip-marker";
  savedProject.workspace.blocks.blocks.push({
    type: "math_number", id: markerId, x: 200, y: 200, fields: { NUM: 42 },
  });
  writeFileSync(workspaceFilePath, JSON.stringify(savedProject));

  findItem(Menu.getApplicationMenu(), "Ouvrir…").click(undefined, window, {});
  await waitUntil(() => openDialogCalls === 1, "Open menu did not display the workspace dialog");
  await waitUntil(() => evaluate('document.getElementById("ucb-shell-busy-overlay") !== null'), "Workspace load did not start");
  await waitUntil(() => evaluate('!document.documentElement.hasAttribute("data-ucb-shell-busy-depth")'), "Workspace load did not finish");
  await waitUntil(() => evaluate(`Boolean(document.querySelector('[data-id="${markerId}"]'))`), "Opened workspace did not restore the saved block");

  savedProject.testSentinel = "must be replaced by save";
  writeFileSync(workspaceFilePath, JSON.stringify(savedProject));
  findItem(Menu.getApplicationMenu(), "Enregistrer").click(undefined, window, {});
  await waitUntil(() => {
    try {
      const saved = JSON.parse(readFileSync(workspaceFilePath, "utf8"));
      return !saved.testSentinel && saved.workspace.blocks.blocks.some((block) => block.id === markerId);
    } catch {
      return false;
    }
  }, "Saving the opened project did not reuse its file");
  assert.equal(saveDialogCalls, 1, "Saving an opened project should not prompt for a name again");

  findItem(Menu.getApplicationMenu(), "Ouvrir…").click(undefined, window, {});
  await waitUntil(() => openModeCalls === 1, "Open did not ask how to handle existing blocks");
  assert.equal(await evaluate(`Boolean(document.querySelector('[data-id="${markerId}"]'))`), true, "Canceling open removed existing blocks");

  const mergedId = "ema-merge-marker";
  const mergeProject = JSON.parse(readFileSync(workspaceFilePath, "utf8"));
  mergeProject.workspace.blocks.blocks = [{
    type: "math_number", id: mergedId, x: 300, y: 200, fields: { NUM: 7 },
  }];
  writeFileSync(workspaceFilePath, JSON.stringify(mergeProject));
  openMode = 1;
  findItem(Menu.getApplicationMenu(), "Ouvrir…").click(undefined, window, {});
  await waitUntil(() => evaluate(`Boolean(document.querySelector('[data-id="${mergedId}"]')) &&
    Boolean(document.querySelector('[data-id="${markerId}"]')) &&
    !document.documentElement.hasAttribute("data-ucb-shell-busy-depth")`), "Merge did not retain both blocks");

  const originalBlocks = await evaluate(`Array.from(
    document.querySelectorAll("#ema-workspace g.blocklyDraggable"),
    block => block.getAttribute("data-id")
  ).sort()`);
  assert.ok(originalBlocks.length > 0, "Workspace should contain blocks before a failed open");
  const resetAlert = () => evaluate("window.lastAlert = undefined; void 0");
  const readAlert = () => evaluate("window.lastAlert");
  const originalAutosave = await evaluate('sessionStorage.getItem("mainWorkspace_blocks")');
  writeFileSync(workspaceFilePath, JSON.stringify({
    workspace: { blocks: { languageVersion: 0, blocks: [{ type: "unknown_block" }] } },
    urlParams: { lang: "en" },
  }));
  openMode = 2;
  await resetAlert();
  findItem(Menu.getApplicationMenu(), "Ouvrir…").click(undefined, window, {});
  await waitUntil(async () => (await readAlert()) === "Erreur lors du chargement du fichier", "Invalid workspace did not report an error");
  await waitUntil(async () => {
    const blocks = await evaluate(`Array.from(
      document.querySelectorAll("#ema-workspace g.blocklyDraggable"),
      block => block.getAttribute("data-id")
    ).sort()`);
    return JSON.stringify(blocks) === JSON.stringify(originalBlocks);
  }, "Failed open did not restore the workspace");
  assert.equal(await evaluate('sessionStorage.getItem("mainWorkspace_blocks")'), originalAutosave);

  const arduinoItem = findItem(Menu.getApplicationMenu(), "Robot (C)");
  assert.ok(arduinoItem);
  arduinoItem.click(undefined, window, {});
  await waitUntil(() => evaluate('document.querySelector("input[name=ema-code-target][value=arduino]").checked'), "Code target did not change");
  window.close();
  await waitUntil(() => closePromptCalls === 1, "Closing with unsaved changes did not warn the user");
  assert.equal(window.isDestroyed(), false, "Canceling the close warning should keep the window open");

  // Save As, failed writes and Restart: the next Save must ask for a file again.
  const secondFilePath = path.join(userData, "second.µcb");
  const afterRestartFilePath = path.join(userData, "after-restart.µcb");
  clickMenuItem(window, "Enregistrer");
  await waitUntil(() => saveDialogCalls === 2, "Save after a merge should ask for a file");
  saveDialogPath = secondFilePath;
  clickMenuItem(window, "Enregistrer sous…");
  await waitUntil(() => saveDialogCalls === 3 && existsSync(secondFilePath), "Save As did not ask for a file");

  // Root can write to a read-only file, so this step needs a normal user.
  assert.notEqual(process.getuid?.(), 0, "The failed-write check cannot run as root");
  await resetAlert();
  chmodSync(secondFilePath, 0o444);
  clickMenuItem(window, "Enregistrer");
  await waitUntil(async () => (await readAlert()) === "Erreur lors de la sauvegarde du fichier", "Failed write did not alert");
  assert.equal(saveDialogCalls, 3, "A failed write should not open a dialog by itself");
  chmodSync(secondFilePath, 0o644);
  clickMenuItem(window, "Enregistrer");
  await waitUntil(() => saveDialogCalls === 4, "Save after a failed write should ask for a file again");

  assert.equal(await evaluate(`Boolean(document.querySelector('[data-id="${markerId}"]'))`), true);
  saveDialogPath = afterRestartFilePath;
  clickMenuItem(window, "Recommencer");
  await waitUntil(() => evaluate(`!document.querySelector('[data-id="${markerId}"]')`), "Restart did not clear the blocks");
  clickMenuItem(window, "Enregistrer");
  await waitUntil(() => saveDialogCalls === 5 && existsSync(afterRestartFilePath), "Save after Restart should ask for a file");
  assert.ok(!readFileSync(afterRestartFilePath, "utf8").includes(markerId), "Save after Restart wrote the old project");
  assert.ok(readFileSync(secondFilePath, "utf8").includes(markerId), "Save after Restart overwrote the old file");

  // Hub: program slot and download from the File menu.
  clickMenuItem(window, "prog_7.py");
  await waitUntil(() => evaluate('document.getElementById("ema-hub-slot").value === "7"'), "Hub slot menu did not update the renderer");
  clickMenuItem(window, "Télécharger pour le Hub");
  await waitUntil(
    () => evaluate('document.getElementById("ema-hub-message").textContent.includes("le programme est vide")'),
    "Hub download of an empty program did not explain the problem",
  );
  const loopWithDelay = {
    type: "board_base_setup_loop", id: "ema-hub-program", x: 20, y: 20,
    inputs: { LOOP: { block: { type: "board_base_time_delay", inputs: {
      DELAY_TIME: { block: { type: "math_number", fields: { NUM: 5 } } },
    } } } },
  };
  const hubProject = JSON.parse(readFileSync(afterRestartFilePath, "utf8"));
  hubProject.workspace.blocks.blocks = [loopWithDelay];
  writeFileSync(workspaceFilePath, JSON.stringify(hubProject));
  clickMenuItem(window, "Ouvrir…");
  await waitUntil(() => evaluate(`Boolean(document.querySelector('[data-id="ema-hub-program"]')) &&
    !document.documentElement.hasAttribute("data-ucb-shell-busy-depth")`), "Hub test program did not load");
  clickMenuItem(window, "Télécharger pour le Hub");
  const hubFilePath = path.join(userData, "prog_7.py");
  await waitUntil(() => existsSync(hubFilePath), "Hub download did not write prog_7.py");
  assert.ok(readFileSync(hubFilePath, "utf8").includes("# --- loop ---"), "prog_7.py has no loop section");

  // Empty or blank files are reported as invalid.
  for (const blankContents of ["", "  \n"]) {
    await resetAlert();
    writeFileSync(workspaceFilePath, blankContents);
    clickMenuItem(window, "Ouvrir…");
    await waitUntil(async () => (await readAlert()) === "Format de fichier invalide", "Blank file was not reported as invalid");
  }

  // A save or a Hub download during an open would use the old or half-loaded project.
  const duringOpenFilePath = path.join(userData, "during-open.µcb");
  // The open reads a blank file, so its end shows up as the invalid-format alert.
  const blankFilePath = path.join(userData, "blank.µcb");
  writeFileSync(blankFilePath, "");
  writeFileSync(workspaceFilePath, "");
  clickMenuItem(window, "prog_8.py");
  await waitUntil(() => evaluate('document.getElementById("ema-hub-slot").value === "8"'), "Hub slot 8 was not selected");
  const saveCallsBefore = saveDialogCalls;
  const openCallsBefore = openDialogCalls;
  let finishOpenDialog;
  openDialogGate = new Promise((resolve) => { finishOpenDialog = () => resolve({ canceled: false, filePaths: [blankFilePath] }); });
  clickMenuItem(window, "Ouvrir…");
  await waitUntil(() => openDialogCalls === openCallsBefore + 1, "Open dialog did not start");
  saveDialogPath = duringOpenFilePath;
  clickMenuItem(window, "Enregistrer sous…");
  clickMenuItem(window, "Enregistrer");
  clickMenuItem(window, "Télécharger pour le Hub");
  await evaluate("new Promise((resolve) => requestAnimationFrame(() => resolve()))");
  await resetAlert();
  finishOpenDialog();
  openDialogGate = undefined;
  await waitUntil(async () => (await readAlert()) === "Format de fichier invalide", "The suspended open did not end");
  assert.equal(saveDialogCalls, saveCallsBefore, "Save or Save As ran while an open was in progress");
  assert.equal(readFileSync(workspaceFilePath, "utf8"), "", "Save rewrote the old file while an open was in progress");
  clickMenuItem(window, "prog_9.py");
  await waitUntil(() => evaluate('document.getElementById("ema-hub-slot").value === "9"'), "Hub slot 9 was not selected");
  clickMenuItem(window, "Télécharger pour le Hub");
  await waitUntil(() => existsSync(path.join(userData, "prog_9.py")), "Hub download did not work again after the open ended");
  assert.ok(!existsSync(path.join(userData, "prog_8.py")), "Hub download ran while an open was in progress");
  const afterOpenFilePath = path.join(userData, "after-open.µcb");
  saveDialogPath = afterOpenFilePath;
  clickMenuItem(window, "Enregistrer sous…");
  await waitUntil(() => existsSync(afterOpenFilePath), "Save As did not work again after the open ended");
  assert.ok(!existsSync(duringOpenFilePath), "Save As ran while an open was in progress");

  console.log("Electron startup, menu sync, language, target, code drawer and file round-trip: OK");
  app.exit(0);
})().catch((error) => {
  console.error(error);
  app.exit(1);
});
