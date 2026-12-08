import * as Blockly from "blockly";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearQuery, pointSearchMessagesAtUcBlockly } from "./toolbox_search_rail";

const messages = Blockly.Msg as Record<string, string>;

describe("pointSearchMessagesAtUcBlockly", () => {
  afterEach(() => {
    delete messages.TOOLBOX_SEARCH_HINT;
    delete messages.TOOLBOX_SEARCH_NO_MATCH;
  });

  it("shows the µcBlockly wording instead of Blockly's own translation", () => {
    messages.TOOLBOX_SEARCH_HINT = "Taper pour rechercher des blocs";
    messages.TOOLBOX_SEARCH_NO_MATCH = "Aucun bloc trouvé";
    messages.TOOLBOX_SEARCH_NO_RESULTS = "Aucun enregistrement correspondant trouvé";

    pointSearchMessagesAtUcBlockly();

    expect(messages.TOOLBOX_SEARCH_PROMPT).toBe("Taper pour rechercher des blocs");
    expect(messages.TOOLBOX_SEARCH_NO_RESULTS).toBe("Aucun bloc trouvé");
  });

  it("falls back to English when µcBlockly has no wording", () => {
    pointSearchMessagesAtUcBlockly();

    expect(messages.TOOLBOX_SEARCH_PROMPT).toBe("Type to search for blocks");
    expect(messages.TOOLBOX_SEARCH_NO_RESULTS).toBe("No matching blocks found");
  });
});

describe("clearQuery", () => {
  it("empties the field and resets the results when the student leaves the search", () => {
    const category = { searchField: { value: "si" } as HTMLInputElement, matchBlocks: vi.fn() };

    clearQuery(category);

    expect(category.searchField.value).toBe("");
    expect(category.matchBlocks).toHaveBeenCalledOnce();
  });

  it("does nothing when the field is already empty", () => {
    const category = { searchField: { value: "" } as HTMLInputElement, matchBlocks: vi.fn() };

    clearQuery(category);

    expect(category.matchBlocks).not.toHaveBeenCalled();
  });
});
