import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildMenuTemplate, isMenuCommand, isMenuState } from "../electron/menu.mjs";

const makeState = () => ({
  language: "fr",
  labels: Object.fromEntries([
    "file", "open", "save", "saveAs", "hubDownload", "hubSlot", "quit", "edit", "undo", "redo", "restart", "view", "code", "codeOpen",
    "codeClosed", "flyout", "settings", "language", "codeTarget", "accessibility",
    "highContrast", "screenreader", "textSize", "font", "help", "shortcuts", "tutorial",
  ].map((key) => [key, key])),
  toggles: { codeOpen: false, flyoutOpen: true, highContrast: false, screenreader: false },
  selects: Object.fromEntries(["language", "codeTarget", "font", "textSize", "hubSlot"].map((key) => [key, {
    value: "selected",
    options: [{ value: "selected", label: "Choice" }, { value: "other", label: "Other" }],
  }])),
});

describe("Electron menu model", () => {
  it("rejects incomplete menu state", () => {
    assert.equal(isMenuState(makeState()), true);
    assert.equal(isMenuState({ ...makeState(), language: "unsupported" }), false);
    assert.equal(isMenuState({ ...makeState(), toggles: {} }), false);
  });

  it("builds native menus and updates checkbox/radio choices", () => {
    const commands = [];
    const template = buildMenuTemplate(makeState(), (command) => commands.push(command), "win32");
    assert.deepEqual(template.map((item) => item.label), ["file", "edit", "view", "settings", "accessibility", "help"]);
    const codeToggle = template[2].submenu[0];
    codeToggle.click({ checked: true });
    const language = template[3].submenu[0].submenu[0];
    assert.equal(language.checked, true);
    language.click();
    assert.deepEqual(commands, [
      { type: "toggle", id: "toggle-code", checked: true },
      { type: "select", id: "language", value: "selected" },
    ]);
    assert.equal(template[0].submenu[7].role, "quit");
    assert.equal(template[0].submenu[0].accelerator, "CmdOrCtrl+O");
    assert.equal(template[0].submenu[1].accelerator, "CmdOrCtrl+S");
    assert.equal(buildMenuTemplate(makeState(), () => {}, "darwin")[0].label, "EMA");
  });

  it("File menu offers Save (Ctrl+S) and Save As (Ctrl+Shift+S)", () => {
    const commands = [];
    const fileMenu = buildMenuTemplate(makeState(), (command) => commands.push(command), "win32")[0].submenu;
    assert.equal(fileMenu[1].label, "save");
    assert.equal(fileMenu[1].accelerator, "CmdOrCtrl+S");
    assert.equal(fileMenu[2].label, "saveAs");
    assert.equal(fileMenu[2].accelerator, "CmdOrCtrl+Shift+S");
    fileMenu[1].click();
    fileMenu[2].click();
    assert.deepEqual(commands, [
      { type: "action", id: "save" },
      { type: "action", id: "save-as" },
    ]);
  });

  it("File menu offers the Hub download and the program slot", () => {
    const commands = [];
    const fileMenu = buildMenuTemplate(makeState(), (command) => commands.push(command), "win32")[0].submenu;
    assert.equal(fileMenu[4].label, "hubDownload");
    fileMenu[4].click();
    const otherSlot = fileMenu[5].submenu[1];
    assert.equal(fileMenu[5].label, "hubSlot");
    assert.equal(otherSlot.type, "radio");
    otherSlot.click();
    assert.deepEqual(commands, [
      { type: "action", id: "hub-download" },
      { type: "select", id: "hub-slot", value: "other" },
    ]);
  });

  it("rejects a menu state without the Hub slot select", () => {
    const withoutSlot = makeState();
    delete withoutSlot.selects.hubSlot;
    assert.equal(isMenuState(withoutSlot), false);
  });

  it("rejects a menu state without the Save As label", () => {
    const withoutSaveAs = makeState();
    delete withoutSaveAs.labels.saveAs;
    assert.equal(isMenuState(withoutSaveAs), false);
  });

  it("accepts save-as, hub-download and hub-slot commands", () => {
    assert.equal(isMenuCommand({ type: "action", id: "save-as" }), true);
    assert.equal(isMenuCommand({ type: "action", id: "hub-download" }), true);
    assert.equal(isMenuCommand({ type: "select", id: "hub-slot", value: "7" }), true);
    assert.equal(isMenuCommand({ type: "select", id: "hub-slot" }), false);
  });

  it("accepts only known command ids and payloads", () => {
    assert.equal(isMenuCommand({ type: "action", id: "restart" }), true);
    assert.equal(isMenuCommand({ type: "action", id: "open" }), true);
    assert.equal(isMenuCommand({ type: "action", id: "save" }), true);
    assert.equal(isMenuCommand({ type: "action", id: "execute-arbitrary" }), false);
    assert.equal(isMenuCommand({ type: "toggle", id: "toggle-flyout", checked: false }), true);
    assert.equal(isMenuCommand({ type: "toggle", id: "toggle-flyout" }), false);
    assert.equal(isMenuCommand({ type: "select", id: "language", value: "fr" }), true);
    assert.equal(isMenuCommand({ type: "select", id: "language", value: "x".repeat(121) }), false);
  });
});