/**
 * @packageDocumentation
 * @module Ema.ToolboxSearchRail
 * @description EMA : recherche toolbox style BDuino (rail icônes + champ élargi).
 * @remarks
 * After loading `\@blockly/toolbox-search`, the registered category is replaced by a subclass that
 * reads strings from Blockly.Msg. Adds a search icon for the compact toolbox rail and opens a
 * usable field when that category is selected while the rail is collapsed.
 * @author scanet\@libreduc.cc (Sébastien Canet)
 * @version 1.1.0
 * @since 1.0.0
 */

/**
 * @license
 * Copyright (C) 2023-2026 ASTUCE (Sébastien Canet microcompany)
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import * as Blockly from "blockly";

/** Default plugin strings (en) used for matching and replacement. */
const DEFAULT_PLACEHOLDER = "Search";
const DEFAULT_HINT = "Type to search for blocks";
const DEFAULT_NO_MATCH = "No matching blocks found";

const SEARCH_CATEGORY_KIND = "search";

/** Document/body class while the collapsed rail temporarily hosts a usable search field. */
export const TOOLBOX_SEARCH_RAIL_OPEN_CLASS = "toolbox-search-rail-open";

const SEARCH_ICON_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
  '<path fill="currentColor" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 ' +
  "6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 " +
  '0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>';

function getMsg(key: string, fallback: string): string {
  const msg = (Blockly.Msg as Record<string, string> | undefined)?.[key];
  return msg && msg !== key ? msg : fallback;
}

/**
 * True when category labels are hidden (icons-only, or hover-collapse while collapsed).
 * @returns Whether the toolbox rail is in its narrow icon state.
 */
function isToolboxRailCollapsed(): boolean {
  const root = document.documentElement;
  if (
    root.classList.contains("toolbox-icons-only") ||
    root.classList.contains("ema-toolbox-icons-only")
  ) {
    return true;
  }
  return (
    root.classList.contains("toolbox-hover-collapse") &&
    !root.classList.contains("toolbox-hover-expanded")
  );
}

/**
 * Toggle the temporary wide search rail (also clears when leaving compact modes).
 * @param open - Whether the search field should be usable on the narrow rail.
 */
export function setToolboxSearchRailOpen(open: boolean): void {
  document.documentElement.classList.toggle(TOOLBOX_SEARCH_RAIL_OPEN_CLASS, open);
  document.body.classList.toggle(TOOLBOX_SEARCH_RAIL_OPEN_CLASS, open);
  const ws = Blockly.getMainWorkspace?.() as Blockly.WorkspaceSvg | null | undefined;
  if (!ws) {
    return;
  }
  try {
    const toolbox = ws.getToolbox?.() as
      | { handleToolboxItemResize?: () => void; width_?: number }
      | null
      | undefined;
    if (toolbox && typeof toolbox.width_ === "number") {
      toolbox.width_ = 0;
    }
    toolbox?.handleToolboxItemResize?.();
    ws.resize();
    Blockly.svgResize(ws);
  } catch {
    /* Workspace / toolbox not ready. */
  }
}

/**
 * The plugin reads its labels from Blockly's own translations ("Aucun enregistrement
 * correspondant trouvé"): point them at the µcBlockly wording.
 */
export function pointSearchMessagesAtUcBlockly(): void {
  const messages = Blockly.Msg as Record<string, string>;
  messages.TOOLBOX_SEARCH_PROMPT = getMsg("TOOLBOX_SEARCH_HINT", DEFAULT_HINT);
  messages.TOOLBOX_SEARCH_NO_RESULTS = getMsg("TOOLBOX_SEARCH_NO_MATCH", DEFAULT_NO_MATCH);
}

// A query left in the field would no longer match what the flyout shows once another category
// is selected. matchBlocks() only resets the results here: the plugin skips the redraw when unselected.
export function clearQuery(category: { searchField?: HTMLInputElement; matchBlocks?: () => void }): void {
  if (!category.searchField?.value) {
    return;
  }
  category.searchField.value = "";
  category.matchBlocks?.();
}

/**
 * Registers the multilingual toolbox-search category. Call once after importing `\@blockly/toolbox-search`.
 */
export function registerToolboxSearchI18n(): void {
  const Base = Blockly.registry.getClass(
    Blockly.registry.Type.TOOLBOX_ITEM,
    SEARCH_CATEGORY_KIND,
  ) as (new (
    a: Blockly.utils.toolbox.CategoryInfo,
    b: Blockly.IToolbox,
    c?: Blockly.ICollapsibleToolboxItem,
  ) => Blockly.ToolboxCategory) | undefined;

  if (!Base) {
    return;
  }

  type SearchCategoryInstance = InstanceType<typeof Base> & {
    searchField?: HTMLInputElement;
    flyoutItems_?: Array<{ kind: string; text?: string }>;
    matchBlocks?: () => void;
    rowDiv_?: HTMLElement | null;
    rowContents_?: HTMLElement | null;
    htmlDiv_?: HTMLElement | null;
  };

  const baseProto = Base.prototype as SearchCategoryInstance;
  const originalMatchBlocks = baseProto.matchBlocks;

  class ToolboxSearchCategoryI18n extends Base {
    override createDom_(): HTMLDivElement {
      const div = super.createDom_() as HTMLDivElement;
      const inst = this as unknown as SearchCategoryInstance;
      div.classList.add("bdToolboxSearch");
      inst.htmlDiv_?.classList.add("bdToolboxSearch");
      inst.rowDiv_?.classList.add("bdToolboxSearchCategory");

      if (inst.searchField) {
        inst.searchField.classList.add("bdToolboxSearchField");
        inst.searchField.placeholder = getMsg(
          "TOOLBOX_SEARCH_PLACEHOLDER",
          DEFAULT_PLACEHOLDER,
        );
        inst.searchField.setAttribute(
          "aria-label",
          getMsg("TOOLBOX_SEARCH_PLACEHOLDER", DEFAULT_PLACEHOLDER),
        );
      }

      const contents = inst.rowContents_;
      if (
        contents &&
        inst.searchField &&
        !contents.querySelector(".bdToolboxSearchIcon")
      ) {
        const icon = document.createElement("span");
        /* SVG inline : pas de dépendance Font Awesome (EMA). */
        icon.className = "customIcon bdToolboxSearchIcon";
        icon.setAttribute("aria-hidden", "true");
        icon.innerHTML = SEARCH_ICON_SVG;
        contents.insertBefore(icon, inst.searchField);
      }

      return div;
    }

    override setSelected(isSelected: boolean): void {
      super.setSelected(isSelected);
      if (isSelected && isToolboxRailCollapsed()) {
        setToolboxSearchRailOpen(true);
        const inst = this as unknown as SearchCategoryInstance;
        requestAnimationFrame(() => {
          inst.searchField?.focus();
        });
      } else if (!isSelected) {
        setToolboxSearchRailOpen(false);
        clearQuery(this as unknown as SearchCategoryInstance);
      }
    }

    override dispose(): void {
      setToolboxSearchRailOpen(false);
      super.dispose();
    }
  }

  if (typeof originalMatchBlocks === "function") {
    (ToolboxSearchCategoryI18n.prototype as unknown as SearchCategoryInstance).matchBlocks =
      function (this: SearchCategoryInstance) {
        // Before each match: the language may have changed since the last one.
        pointSearchMessagesAtUcBlockly();
        originalMatchBlocks.call(this);
      };
  }

  Blockly.registry.register(
    Blockly.registry.Type.TOOLBOX_ITEM,
    SEARCH_CATEGORY_KIND,
    ToolboxSearchCategoryI18n,
    true,
  );
}
