import * as Blockly from "blockly";
import "blockly/blocks";
import { afterEach, describe, expect, it } from "vitest";
import { openWorkspaceTransaction } from "./workspace_open";

const flushEvents = () => new Promise<void>((resolve) => setTimeout(resolve, 10));

describe("opening a workspace", () => {
  const workspace = new Blockly.Workspace();

  afterEach(async () => {
    workspace.clear();
    await flushEvents();
    workspace.clearUndo();
    Blockly.Events.setRecordUndo(true);
  });

  it("clears undo and redo after a successful load", async () => {
    workspace.newBlock("math_number");
    await flushEvents();
    workspace.newBlock("logic_boolean");
    await flushEvents();
    workspace.undo(false);
    await flushEvents();

    const loaded = await openWorkspaceTransaction(workspace, async () => {
      Blockly.serialization.workspaces.load({
        blocks: { languageVersion: 0, blocks: [{ type: "logic_boolean" }] },
      }, workspace);
      return true;
    });

    expect(loaded).toBe(true);
    workspace.undo(false);
    workspace.undo(true);
    expect(workspace.getAllBlocks(false).map((block) => block.type)).toEqual(["logic_boolean"]);
  });

  it("restores the workspace and undo history after a failed partial load", async () => {
    const block = workspace.newBlock("math_number");
    await flushEvents();
    const loaded = await openWorkspaceTransaction(workspace, async () => {
      try {
        Blockly.serialization.workspaces.load({
          blocks: { languageVersion: 0, blocks: [{ type: "unknown_block" }] },
        }, workspace);
        return true;
      } catch {
        return false;
      }
    });

    expect(loaded).toBe(false);
    expect(workspace.getBlockById(block.id)?.type).toBe("math_number");
    expect(Blockly.Events.getRecordUndo()).toBe(true);
    workspace.undo(false);
    await flushEvents();
    expect(workspace.getAllBlocks(false)).toHaveLength(0);
    workspace.undo(true);
    expect(workspace.getBlockById(block.id)?.type).toBe("math_number");
  });

  it("restores redo history when loading throws", async () => {
    const block = workspace.newBlock("math_number");
    await flushEvents();
    workspace.undo(false);
    await flushEvents();

    await expect(openWorkspaceTransaction(workspace, async () => {
      workspace.newBlock("logic_boolean");
      throw new Error("load failed");
    })).rejects.toThrow("load failed");

    await flushEvents();
    expect(workspace.getAllBlocks(false)).toHaveLength(0);
    workspace.undo(true);
    await flushEvents();
    expect(workspace.getBlockById(block.id)?.type).toBe("math_number");
    workspace.undo(false);
    await flushEvents();
    expect(workspace.getAllBlocks(false)).toHaveLength(0);
  });

  it("merges imported blocks and their variables without removing existing blocks", async () => {
    const original = workspace.newBlock("math_number");
    const importedWorkspace = new Blockly.Workspace();
    const variable = importedWorkspace.getVariableMap().createVariable("imported", "", "imported-variable");
    const imported = importedWorkspace.newBlock("variables_set");
    imported.setFieldValue(variable.getId(), "VAR");
    const importedState = Blockly.serialization.workspaces.save(importedWorkspace);

    const loaded = await openWorkspaceTransaction(workspace, async () => {
      Blockly.serialization.workspaces.load(importedState, workspace);
      return true;
    }, true);

    expect(loaded).toBe(true);
    expect(workspace.getBlockById(original.id)?.type).toBe("math_number");
    const restored = workspace.getBlockById(imported.id);
    expect(restored?.type).toBe("variables_set");
    expect(workspace.getVariableMap().getVariableById(restored!.getFieldValue("VAR"))?.getName()).toBe("imported");
    importedWorkspace.dispose();
  });
});
