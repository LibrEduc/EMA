import "./styles.css";

import "../vendor/ucBlockly/src/block_plus_minus_init";
import "@blockly/toolbox-search";

import * as Blockly from "blockly";
import {
  applyUcBlocklyLocale,
  basic_toolbox,
  defaultUcBlocklyWorkspaceFilename,
  sanitizeSerializedWorkspaceState,
  UcBlocklyWorkspaceManager,
  wrapWorkspaceFilePayload,
} from "µcBlockly/core";
import { registerToolboxSearchI18n } from "../vendor/ucBlockly/src/toolbox_search_i18n";
import { changeLanguageToolbox } from "../vendor/ucBlockly/src/language";
import {
  SHOW_BOARD_CATEGORY,
  installFixedBoardMenu,
  withoutBoardCategory,
} from "./board_config";

import {
  CONTINUOUS_WORKSPACE_PLUGINS,
  registerContinuousToolbox,
} from "./continuous_toolbox";
import {
  bindCodePanel,
  loadCodeTarget,
  tryGenerateCode,
  type GenerationResult,
  saveCodeTarget,
  seedProgramStructure,
  type CodeTarget,
} from "./codegen";
import {
  HUB_SLOT_MAX,
  HUB_SLOT_MIN,
  formatHubIssueMessage,
  type HubExportIssue,
  loadHubSlot,
  normalizeHubSlot,
  saveHubSlot,
  tryDownloadHubProgram,
} from "./hub_export";
import {
  clearOnBlockEdit,
  markUnsupportedBlocks,
} from "./hub_block_highlight";
import {
  applyDocumentDirection,
  applyShellStrings,
  getShellCopy,
  isRtlLanguage,
  isUiLanguage,
  loadUiLanguage,
  saveUiLanguage,
  shareLanguageWithUcBlockly,
  UI_LANGUAGES,
  type UiLanguage,
} from "./i18n";
import {
  getScreenreaderModeEnabled,
  registerBlocklyA11yExtensions,
  refreshBlocklyA11yExtensions,
} from "../vendor/ucBlockly/src/blockly_a11y_extensions";
import { registerKeyboardTutorial } from "../vendor/ucBlockly/src/shell_keyboard_tutorial";
import { registerShortcutsHelp } from "../vendor/ucBlockly/src/shell_shortcuts_help";
import { resolveWorkspaceToolbarTheme } from "../vendor/ucBlockly/src/host/workspace_toolbar";
import { getShellMessage } from "../vendor/ucBlockly/src/shell_messages";
import {
  applyBlocklyTypography,
  applyShellTypography,
  isUiFontId,
  loadTextSizePercent,
  loadUiFont,
  TEXT_SIZE_DEFAULT,
  type UiFontId,
} from "./a11y_typography";
import {
  installToolboxIconRailToggle,
  setToolboxCollapseCopy,
} from "./toolbox_collapse";
import { installFlyoutSearchBar } from "./flyout_search";
import {
  acceptOpenedWorkspace,
  chooseWorkspaceOpenMode,
  publishDesktopMenuState,
  subscribeDesktopMenuCommands,
  openDesktopWorkspace,
  saveDesktopWorkspace,
  type DesktopMenuCommand,
  type DesktopMenuState,
} from "./electron_menu";
import { openWorkspaceTransaction } from "./workspace_open";

const isElectronShell = Boolean(window.emaDesktop);
document.documentElement.classList.toggle("ema-electron", isElectronShell);

registerToolboxSearchI18n();
registerContinuousToolbox();
registerShortcutsHelp();
registerKeyboardTutorial({ autoOpen: false });

// Carte unique (MAE) — `#boardMenu` caché pour µcBlockly ; voir `board_config.ts`.
installFixedBoardMenu();

const workspaceRoot = document.getElementById("ema-workspace");
const codeRoot = document.getElementById("ema-code");
const langSelect = document.getElementById("ema-lang") as HTMLSelectElement | null;
const undoBtn = document.getElementById("ema-undo");
const redoBtn = document.getElementById("ema-redo");
const restartBtn = document.getElementById("ema-restart");
const hubSlotSelect = document.getElementById(
  "ema-hub-slot",
) as HTMLSelectElement | null;
const hubDownloadBtn = document.getElementById("ema-hub-download");
const hubMessage = document.getElementById("ema-hub-message");
const codeDrawer = document.querySelector(
  ".ema-code-drawer",
) as HTMLDetailsElement | null;

if (!workspaceRoot || !codeRoot) {
  throw new Error("EMA: #ema-workspace ou #ema-code manquant");
}

let uiLanguage: UiLanguage = loadUiLanguage();
let codeTarget: CodeTarget = loadCodeTarget();
let refreshCode: () => void = () => undefined;

shareLanguageWithUcBlockly(uiLanguage);
applyDocumentDirection(uiLanguage);
applyUcBlocklyLocale(uiLanguage);
applyShellStrings(uiLanguage, codeTarget);

const buildToolbox = (language: string) => {
  const translated = changeLanguageToolbox(language, basic_toolbox);
  // Mono-carte : pas de catégorie « Carte : … ». Remettre SHOW_BOARD_CATEGORY pour la réactiver.
  return SHOW_BOARD_CATEGORY
    ? translated
    : withoutBoardCategory(translated);
};

const toolbox = buildToolbox(uiLanguage);

/** Mode élève : pas de minimap / sac à dos (bruit). */
const STUDENT_PLUGINS = {
  contentHighlight: false,
  backpack: false,
  minimap: false,
  workspaceSearch: true,
  zoomToFit: true,
  modal: true,
  shadowBlockConverter: true,
  crossTabCopyPaste: true,
  soundToggle: true,
} as const;

const manager = new UcBlocklyWorkspaceManager({
  baseToolbox: toolbox,
  language: uiLanguage,
  injectionDiv: workspaceRoot,
  workspaceOptions: {
    theme: "zelos",
    renderer: "zelos",
    rtl: isRtlLanguage(uiLanguage),
    media: `${import.meta.env.BASE_URL}media/`,
    toolbox,
    plugins: { ...CONTINUOUS_WORKSPACE_PLUGINS },
  },
  enforcers: {
    strictTypes: true,
    programStructure: true,
  },
  plugins: { ...STUDENT_PLUGINS },
  deferMinimapInit: true,
});

/** v2 : ancien défaut « ouvert » ignoré (clé précédente laissait le flyout ouvert). */
const FLYOUT_OPEN_KEY = "ema.flyoutOpen.v2";
const flyoutOpenToggle = document.getElementById(
  "ema-flyout-open",
) as HTMLInputElement | null;

/** Mode élève : flyout fermé par défaut. */
const readFlyoutOpen = (): boolean => {
  try {
    const raw = window.localStorage.getItem(FLYOUT_OPEN_KEY);
    if (raw === null) {
      return false;
    }
    return raw === "true";
  } catch {
    return false;
  }
};

const applyFlyoutOpen = (pinned: boolean): void => {
  document.documentElement.classList.toggle("ema-flyout-pinned", pinned);
  document.documentElement.classList.toggle("ema-flyout-closed", !pinned);
  manager.applyFlyoutPinnedOpen(pinned);
  try {
    window.localStorage.setItem(FLYOUT_OPEN_KEY, pinned ? "true" : "false");
  } catch {
    // ignore
  }
};

/** ContinuousFlyout se réouvre pendant le layout — refermer après le câblage UI. */
const ensureFlyoutMatchesPin = (pinned: boolean): void => {
  applyFlyoutOpen(pinned);
  if (pinned) {
    return;
  }
  const close = (): void => {
    manager.closeFlyout();
    document.documentElement.classList.add("ema-flyout-closed");
  };
  close();
  requestAnimationFrame(() => {
    close();
    requestAnimationFrame(close);
  });
  window.setTimeout(close, 0);
  window.setTimeout(close, 50);
  window.setTimeout(close, 200);
};

const resizeWorkspace = (): void => {
  Blockly.svgResize(manager.workspace as Blockly.WorkspaceSvg);
};

const syncToolboxCollapseLabels = (): void => {
  const copy = getShellCopy(uiLanguage);
  setToolboxCollapseCopy({
    collapse: copy.toolboxCollapse,
    expand: copy.toolboxExpand,
  });
};

let clearHubHighlight: () => void = () => undefined;

// The message sits above the workspace and changes its height. Blockly 13 does not
// notice, so resize it here, synchronously, before any centerOnBlock.
function setHubMessage(text: string): void {
  if (!hubMessage || hubMessage.textContent === text) {
    return;
  }
  hubMessage.textContent = text;
  resizeWorkspace();
}

function clearHubFeedback(): void {
  clearHubHighlight();
  clearHubHighlight = () => undefined;
  setHubMessage("");
}

const wireWorkspaceUi = (): void => {
  const workspace = manager.workspace as Blockly.WorkspaceSvg;
  seedProgramStructure(workspace);
  refreshCode = bindCodePanel(workspace, codeRoot, () => codeTarget);
  // Un changement de langue recrée le workspace : l'écouteur est reposé à chaque fois.
  clearOnBlockEdit(workspace, clearHubFeedback);
  const flyoutPinned = readFlyoutOpen();
  installToolboxIconRailToggle(workspace);
  installFlyoutSearchBar(workspace);
  syncToolboxCollapseLabels();
  resizeWorkspace();
  refreshCode();
  // Après resize / search / rail : le ContinuousFlyout a tendance à se rouvrir.
  ensureFlyoutMatchesPin(flyoutPinned);

  // Clic catégorie : retirer le verrou CSS pour laisser le flyout s’afficher.
  workspace.addChangeListener((event: Blockly.Events.Abstract) => {
    if (
      event.type === Blockly.Events.TOOLBOX_ITEM_SELECT &&
      !readFlyoutOpen()
    ) {
      document.documentElement.classList.remove("ema-flyout-closed");
    }
  });
};

manager.setupPlugins(false);
manager.restoreWorkspaceAfterInject();
wireWorkspaceUi();

registerBlocklyA11yExtensions(
  () => manager.workspace as Blockly.WorkspaceSvg,
);

const HIGH_CONTRAST_KEY = "ema.highContrast";
const textSizeSlider = document.getElementById(
  "ema-text-size",
) as HTMLInputElement | null;
const textSizeValue = document.getElementById(
  "ema-text-size-value",
) as HTMLOutputElement | null;
const fontSelect = document.getElementById(
  "ema-font",
) as HTMLSelectElement | null;
const highContrastToggle = document.getElementById(
  "ema-high-contrast",
) as HTMLInputElement | null;
const screenreaderToggle = document.getElementById(
  "ema-screenreader",
) as HTMLInputElement | null;

let textSizePercent = loadTextSizePercent();
let uiFont: UiFontId = loadUiFont();

const syncTextSizeUi = (percent: number): void => {
  if (textSizeSlider) {
    textSizeSlider.value = String(percent);
    textSizeSlider.style.setProperty("--attr-min", textSizeSlider.min || "100");
    textSizeSlider.style.setProperty("--attr-max", textSizeSlider.max || "200");
    textSizeSlider.style.setProperty("--control-value", String(percent));
    textSizeSlider.setAttribute("aria-valuenow", String(percent));
    textSizeSlider.setAttribute("aria-valuetext", `${percent} %`);
  }
  if (textSizeValue) {
    textSizeValue.value = `${percent} %`;
    textSizeValue.textContent = `${percent} %`;
  }
};

const applyTypography = (percent: number, fontId: UiFontId): void => {
  textSizePercent = percent;
  uiFont = fontId;
  applyShellTypography(percent, fontId);
  syncTextSizeUi(percent);
  applyBlocklyTypography(
    manager.workspace as Blockly.WorkspaceSvg,
    percent,
    fontId,
  );
  resizeWorkspace();
};

const readHighContrast = (): boolean => {
  try {
    return window.localStorage.getItem(HIGH_CONTRAST_KEY) === "true";
  } catch {
    return false;
  }
};

const applyHighContrast = (enabled: boolean): void => {
  document.documentElement.classList.toggle("ema-high-contrast", enabled);
  const workspace = manager.workspace as Blockly.WorkspaceSvg;
  const themeKey = enabled ? "high_contrast" : "zelos";
  workspace.setTheme(resolveWorkspaceToolbarTheme(themeKey));
  workspace.refreshTheme();
  applyBlocklyTypography(workspace, textSizePercent, uiFont);
  try {
    window.localStorage.setItem(HIGH_CONTRAST_KEY, enabled ? "true" : "false");
  } catch {
    // ignore
  }
};

const syncScreenreaderCheckbox = (): void => {
  if (screenreaderToggle) {
    screenreaderToggle.checked = getScreenreaderModeEnabled();
  }
};

const fireScreenreaderShortcut = (): void => {
  const workspace = manager.workspace as Blockly.WorkspaceSvg;
  const event = new KeyboardEvent("keydown", {
    key: "a",
    code: "KeyA",
    keyCode: 65,
    which: 65,
    altKey: true,
    shiftKey: true,
    bubbles: true,
    cancelable: true,
  });
  Blockly.ShortcutRegistry.registry.onKeyDown(workspace, event);
  syncScreenreaderCheckbox();
};

applyTypography(textSizePercent, uiFont);
if (fontSelect) {
  fontSelect.value = uiFont;
  fontSelect.addEventListener("change", () => {
    const next = fontSelect.value;
    if (!isUiFontId(next)) {
      return;
    }
    applyTypography(textSizePercent, next);
  });
}
textSizeSlider?.addEventListener("input", () => {
  const next = Number(textSizeSlider.value) || TEXT_SIZE_DEFAULT;
  applyTypography(next, uiFont);
});

const highContrastOn = readHighContrast();
if (highContrastToggle) {
  highContrastToggle.checked = highContrastOn;
  highContrastToggle.addEventListener("change", () => {
    applyHighContrast(highContrastToggle.checked);
  });
}
if (highContrastOn) {
  applyHighContrast(true);
}

syncScreenreaderCheckbox();
screenreaderToggle?.addEventListener("change", () => {
  const want = Boolean(screenreaderToggle.checked);
  if (want !== getScreenreaderModeEnabled()) {
    fireScreenreaderShortcut();
  }
  syncScreenreaderCheckbox();
});

document.addEventListener("keydown", (event: KeyboardEvent) => {
  if (event.altKey && event.shiftKey && event.code === "KeyA") {
    requestAnimationFrame(syncScreenreaderCheckbox);
  }
});

if (flyoutOpenToggle) {
  flyoutOpenToggle.checked = readFlyoutOpen();
  flyoutOpenToggle.addEventListener("change", () => {
    applyFlyoutOpen(flyoutOpenToggle.checked);
  });
}

undoBtn?.addEventListener("click", () => {
  manager.workspace.undo(false);
  refreshCode();
});

redoBtn?.addEventListener("click", () => {
  manager.workspace.undo(true);
  refreshCode();
});

restartBtn?.addEventListener("click", () => {
  const copy = getShellCopy(uiLanguage);
  if (!window.confirm(copy.restartConfirm)) {
    return;
  }
  saveNeedsNewFile = true;
  const workspace = manager.workspace as Blockly.WorkspaceSvg;
  workspace.clear();
  workspace.clearUndo();
  seedProgramStructure(workspace);
  applyFlyoutOpen(flyoutOpenToggle?.checked ?? false);
  refreshCode();
  resizeWorkspace();
});

let hubSlot = loadHubSlot();
if (hubSlotSelect) {
  for (let slot = HUB_SLOT_MIN; slot <= HUB_SLOT_MAX; slot += 1) {
    const option = document.createElement("option");
    option.value = String(slot);
    option.textContent = `prog_${slot}.py`;
    hubSlotSelect.appendChild(option);
  }
  hubSlotSelect.value = String(hubSlot);
  hubSlotSelect.addEventListener("change", () => {
    hubSlot = normalizeHubSlot(hubSlotSelect.value);
    saveHubSlot(hubSlot);
    clearHubFeedback();
  });
}

function showHubIssue(
  issue: HubExportIssue,
  result: GenerationResult,
): void {
  // Set the message first: markUnsupportedBlocks centers with the new workspace size.
  setHubMessage(formatHubIssueMessage(getShellCopy(uiLanguage), issue, result));
  if (!result.ok) {
    clearHubHighlight = markUnsupportedBlocks(
      manager.workspace as Blockly.WorkspaceSvg,
      result.unsupportedBlocks.map((block) => block.id),
    );
  }
}

hubDownloadBtn?.addEventListener("click", () => {
  clearHubFeedback();
  const slot = hubSlotSelect
    ? normalizeHubSlot(hubSlotSelect.value)
    : hubSlot;
  const result = tryGenerateCode(manager.workspace, "micropython");
  const issue = tryDownloadHubProgram(result, slot);
  if (issue !== null) {
    showHubIssue(issue, result);
  }
});

const targetRadios = document.querySelectorAll<HTMLInputElement>(
  'input[name="ema-code-target"]',
);
for (const radio of targetRadios) {
  radio.checked = radio.value === codeTarget;
  radio.addEventListener("change", () => {
    if (!radio.checked) {
      return;
    }
    if (radio.value !== "arduino" && radio.value !== "micropython") {
      return;
    }
    codeTarget = radio.value;
    saveCodeTarget(codeTarget);
    applyShellStrings(uiLanguage, codeTarget);
    refreshCode();
  });
}

const applyLanguage = (language: UiLanguage): void => {
  const previous = manager.workspace as Blockly.WorkspaceSvg;
  const saved = Blockly.serialization.workspaces.save(previous);

  uiLanguage = language;
  saveUiLanguage(language);
  shareLanguageWithUcBlockly(language);
  applyDocumentDirection(language);
  applyUcBlocklyLocale(language);
  applyShellStrings(language, codeTarget);
  syncToolboxCollapseLabels();

  const nextToolbox = buildToolbox(language);
  manager.setLanguage(language);
  manager.WORKSPACE_OPTIONS.toolbox = nextToolbox;
  manager.WORKSPACE_OPTIONS.rtl = isRtlLanguage(language);

  manager.reboot();
  manager.setupPlugins(false);
  manager.restoreWorkspaceAfterInject();
  refreshBlocklyA11yExtensions();

  const workspace = manager.workspace as Blockly.WorkspaceSvg;
  try {
    Blockly.serialization.workspaces.load(saved, workspace);
  } catch (error) {
    console.warn("[EMA] restauration workspace après langue:", error);
  }

  wireWorkspaceUi();
  if (readHighContrast()) {
    applyHighContrast(true);
  } else {
    applyTypography(textSizePercent, uiFont);
  }
  syncScreenreaderCheckbox();
};

if (langSelect) {
  langSelect.value = uiLanguage;
  langSelect.addEventListener("change", () => {
    const next = langSelect.value;
    if (!isUiLanguage(next) || next === uiLanguage) {
      return;
    }
    clearHubFeedback();
    applyLanguage(next);
  });
}

const syncCodeDrawerLabel = (): void => {
  const summary = document.getElementById("ema-code-summary");
  if (!summary || !codeDrawer) {
    return;
  }
  const copy = getShellCopy(uiLanguage);
  summary.textContent = codeDrawer.open
    ? copy.codeSummaryHide
    : copy.codeSummaryShow;
};

codeDrawer?.addEventListener("toggle", () => {
  syncCodeDrawerLabel();
  requestAnimationFrame(() => {
    resizeWorkspace();
  });
});
syncCodeDrawerLabel();

window.addEventListener("resize", resizeWorkspace);

const MENU_COPY = {
  fr: { file: "Fichier", open: "Ouvrir…", save: "Enregistrer", saveAs: "Enregistrer sous…", quit: "Quitter", edit: "Édition", redo: "Refaire", view: "Affichage", code: "Code", settings: "Réglages", codeTarget: "Type de code", accessibility: "Accessibilité", textSize: "Taille du texte", font: "Police", help: "Aide" },
  en: { file: "File", open: "Open…", save: "Save", saveAs: "Save As…", quit: "Quit", edit: "Edit", redo: "Redo", view: "View", code: "Code", settings: "Settings", codeTarget: "Code type", accessibility: "Accessibility", textSize: "Text size", font: "Font", help: "Help" },
  es: { file: "Archivo", open: "Abrir…", save: "Guardar", saveAs: "Guardar como…", quit: "Salir", edit: "Editar", redo: "Rehacer", view: "Ver", code: "Código", settings: "Ajustes", codeTarget: "Tipo de código", accessibility: "Accesibilidad", textSize: "Tamaño del texto", font: "Fuente", help: "Ayuda" },
  ar: { file: "ملف", open: "فتح…", save: "حفظ", saveAs: "حفظ باسم…", quit: "خروج", edit: "تحرير", redo: "إعادة", view: "عرض", code: "الرمز", settings: "الإعدادات", codeTarget: "نوع الرمز", accessibility: "إمكانية الوصول", textSize: "حجم النص", font: "الخط", help: "مساعدة" },
} satisfies Record<UiLanguage, Record<string, string>>;

const syncDesktopMenu = (): void => {
  if (!window.emaDesktop) return;
  const copy = getShellCopy(uiLanguage);
  const menuCopy = MENU_COPY[uiLanguage];
  const fontSelect = document.getElementById("ema-font") as HTMLSelectElement | null;
  if (!fontSelect || !textSizeSlider || !hubSlotSelect) return;

  const labels = {
    ...menuCopy,
    undo: copy.undo,
    restart: copy.restart,
    codeOpen: copy.codeSummaryShow,
    codeClosed: copy.codeSummaryHide,
    flyout: copy.flyoutOpen,
    language: copy.langLabel,
    highContrast: copy.highContrast,
    screenreader: copy.screenreader,
    shortcuts: copy.shortcutsHelp,
    tutorial: copy.keyboardTutorial,
    hubDownload: copy.hubDownload,
    hubSlot: copy.hubSlotLabel,
  };
  const state: DesktopMenuState = {
    language: uiLanguage,
    labels,
    toggles: {
      codeOpen: codeDrawer?.open ?? false,
      flyoutOpen: flyoutOpenToggle?.checked ?? true,
      highContrast: highContrastToggle?.checked ?? false,
      screenreader: screenreaderToggle?.checked ?? false,
    },
    selects: {
      language: {
        value: uiLanguage,
        options: UI_LANGUAGES.map(({ code, label }) => ({ value: code, label })),
      },
      codeTarget: {
        value: codeTarget,
        options: Array.from(targetRadios, (radio) => ({
          value: radio.value,
          label: radio.parentElement?.querySelector("span")?.textContent?.trim() || radio.value,
        })),
      },
      font: {
        value: uiFont,
        options: [
          { value: "system", label: copy.fontSystem },
          { value: "atkinson", label: copy.fontAtkinson },
          { value: "lexend", label: copy.fontLexend },
          { value: "opendyslexic", label: copy.fontOpenDyslexic },
          { value: "verdana", label: copy.fontVerdana },
        ],
      },
      hubSlot: {
        value: hubSlotSelect.value,
        options: Array.from(hubSlotSelect.options, (option) => ({ value: option.value, label: option.text })),
      },
      textSize: {
        value: String(textSizePercent),
        options: Array.from({ length: 21 }, (_, index) => 100 + index * 5).map((value) => ({
          value: String(value),
          label: `${value} %`,
        })),
      },
    },
  };
  publishDesktopMenuState(state);
};

const scheduleDesktopMenuSync = (): void => {
  requestAnimationFrame(syncDesktopMenu);
};

const dispatchChange = (element: HTMLInputElement | HTMLSelectElement): void => {
  element.dispatchEvent(new Event("change", { bubbles: true }));
};

const runFileCommand = async (command: () => Promise<void>): Promise<void> => {
  if (fileCommandRunning) return;
  fileCommandRunning = true;
  try {
    await command();
  } finally {
    fileCommandRunning = false;
  }
};

const handleDesktopMenuCommand = (command: DesktopMenuCommand): void => {
  if (command.type === "action") {
    if (command.id === "save") {
      void runFileCommand(() => saveWorkspaceFile(false));
    } else if (command.id === "save-as") {
      void runFileCommand(() => saveWorkspaceFile(true));
    } else if (command.id === "open") {
      void runFileCommand(openWorkspaceFile);
    } else if (command.id === "hub-download") {
      if (!fileCommandRunning) hubDownloadBtn?.click();
    } else if (command.id === "redo") {
      manager.workspace.undo(true);
      refreshCode();
    } else if (command.id === "undo") {
      undoBtn?.click();
    } else {
      const buttonId = command.id === "restart"
        ? "ema-restart"
        : command.id === "shortcuts"
          ? "shortcutsHelpButton"
          : "keyboardTutorialButton";
      document.getElementById(buttonId)?.click();
    }
  } else if (command.type === "toggle") {
    if (command.id === "toggle-code" && codeDrawer) {
      codeDrawer.open = command.checked;
    } else {
      const control = command.id === "toggle-flyout"
        ? flyoutOpenToggle
        : command.id === "toggle-contrast"
          ? highContrastToggle
          : screenreaderToggle;
      if (control && control.checked !== command.checked) {
        control.checked = command.checked;
        dispatchChange(control);
      }
    }
  } else if (command.type === "select") {
    if (command.id === "language" && langSelect && isUiLanguage(command.value)) {
      langSelect.value = command.value;
      dispatchChange(langSelect);
    } else if (command.id === "code-target") {
      const radio = Array.from(targetRadios).find((item) => item.value === command.value);
      if (radio) {
        radio.checked = true;
        dispatchChange(radio);
      }
    } else if (command.id === "font" && isUiFontId(command.value)) {
      const select = document.getElementById("ema-font") as HTMLSelectElement | null;
      if (select) {
        select.value = command.value;
        dispatchChange(select);
      }
    } else if (command.id === "hub-slot" && hubSlotSelect) {
      const slotExists = Array.from(hubSlotSelect.options).some((option) => option.value === command.value);
      if (slotExists) {
        hubSlotSelect.value = command.value;
        dispatchChange(hubSlotSelect);
      }
    } else if (command.id === "text-size" && textSizeSlider) {
      const value = Number(command.value);
      if (value >= 100 && value <= 200 && value % 5 === 0) {
        textSizeSlider.value = String(value);
        textSizeSlider.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
  }
  scheduleDesktopMenuSync();
};

const getWorkspaceSnapshot = (): { state: object; fingerprint: string } => {
  const state = Blockly.serialization.workspaces.save(manager.workspace);
  sanitizeSerializedWorkspaceState(state);
  return { state, fingerprint: JSON.stringify({ state, language: uiLanguage, codeTarget }) };
};

let savedWorkspaceFingerprint = getWorkspaceSnapshot().fingerprint;
// After Restart the open file belongs to the old project.
let saveNeedsNewFile = false;
// Save and Hub download are ignored during an open: they would use the old or half-loaded project.
let fileCommandRunning = false;

if (isElectronShell) {
  window.addEventListener("beforeunload", (event) => {
    if (getWorkspaceSnapshot().fingerprint !== savedWorkspaceFingerprint) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
}

const saveWorkspaceFile = async (saveAs: boolean): Promise<void> => {
  try {
    const snapshot = getWorkspaceSnapshot();
    const contents = JSON.stringify(
      wrapWorkspaceFilePayload(snapshot.state, { language: uiLanguage, codeTarget }),
      null,
      2,
    );
    const result = await saveDesktopWorkspace(
      contents,
      defaultUcBlocklyWorkspaceFilename(),
      saveAs || saveNeedsNewFile,
    );
    if (!result.canceled) {
      savedWorkspaceFingerprint = snapshot.fingerprint;
      saveNeedsNewFile = false;
    }
  } catch (error) {
    console.error("[EMA] save workspace:", error);
    window.alert(getShellMessage("FILE_SAVE_ERROR", uiLanguage));
  }
};

const applyLoadedProjectPreferences = (contents: string): void => {
  const parsed = JSON.parse(contents) as {
    language?: unknown;
    codeTarget?: unknown;
    urlParams?: Record<string, unknown>;
  };
  const loadedLanguage = parsed.language ?? parsed.urlParams?.lang;
  if (typeof loadedLanguage === "string" && isUiLanguage(loadedLanguage) && loadedLanguage !== uiLanguage) {
    applyLanguage(loadedLanguage);
  }
  const loadedCodeTarget = parsed.codeTarget ?? parsed.urlParams?.codeTarget;
  if (loadedCodeTarget === "arduino" || loadedCodeTarget === "micropython") {
    codeTarget = loadedCodeTarget;
    saveCodeTarget(codeTarget);
    for (const radio of targetRadios) {
      radio.checked = radio.value === codeTarget;
    }
    applyShellStrings(uiLanguage, codeTarget);
  }
};

const openWorkspaceFile = async (): Promise<void> => {
  try {
    const result = await openDesktopWorkspace();
    if (result.canceled) return;
    if (!result.text?.trim() || !result.token) {
      window.alert(getShellMessage("FILE_INVALID_FORMAT", uiLanguage));
      return;
    }
    const hasUserBlocks = manager.workspace
      .getAllBlocks(false)
      .some((block) => block.type !== "board_base_setup_loop");
    const mode = hasUserBlocks ? await chooseWorkspaceOpenMode(uiLanguage) : "replace";
    if (mode === "cancel") return;
    const merge = mode === "merge";
    const previousUrl = window.location.href;
    const previousAutosave = window.sessionStorage.getItem("mainWorkspace_blocks");
    let loaded = false;
    try {
      loaded = await openWorkspaceTransaction(manager.workspace, () =>
        manager.workspaceLoadFromJsonTextAsync(result.text!, merge, () => refreshCode()),
        merge,
      );
    } finally {
      if (!loaded) {
        window.history.replaceState(window.history.state, "", previousUrl);
        if (previousAutosave === null) {
          window.sessionStorage.removeItem("mainWorkspace_blocks");
        } else {
          window.sessionStorage.setItem("mainWorkspace_blocks", previousAutosave);
        }
        refreshCode();
        resizeWorkspace();
      }
    }
    if (!loaded) return;
    if (merge) {
      manager.syncToolboxAndPins();
      manager.workspaceSaveBlocks("mainWorkspace_blocks");
    }
    applyLoadedProjectPreferences(result.text);
    await acceptOpenedWorkspace(result.token, !merge);
    if (!merge) savedWorkspaceFingerprint = getWorkspaceSnapshot().fingerprint;
    saveNeedsNewFile = false;
    refreshCode();
    resizeWorkspace();
    applyFlyoutOpen(readFlyoutOpen());
  } catch (error) {
    console.error("[EMA] open workspace:", error);
    window.alert(getShellMessage("FILE_READ_ERROR", uiLanguage));
  }
};

subscribeDesktopMenuCommands(handleDesktopMenuCommand);
document.addEventListener("change", scheduleDesktopMenuSync);
document.addEventListener("input", scheduleDesktopMenuSync);
codeDrawer?.addEventListener("toggle", scheduleDesktopMenuSync);
const shellHeader = document.querySelector(".ema-header");
if (shellHeader) {
  new MutationObserver(scheduleDesktopMenuSync).observe(shellHeader, {
    subtree: true,
    childList: true,
    characterData: true,
  });
}
syncDesktopMenu();
