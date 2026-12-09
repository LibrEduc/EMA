import * as Blockly from "blockly";

type WorkspaceHistory = {
  undoStack_: Blockly.Events.Abstract[];
  redoStack_: Blockly.Events.Abstract[];
};

export async function openWorkspaceTransaction(
  workspace: Blockly.Workspace,
  load: () => Promise<boolean>,
  merge = false,
): Promise<boolean> {
  // Blockly dispatches user events asynchronously; capture them before loading.
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  const state = Blockly.serialization.workspaces.save(workspace);
  const history = workspace as unknown as WorkspaceHistory;
  const undo = [...history.undoStack_];
  const redo = [...history.redoStack_];
  const recordUndo = Blockly.Events.getRecordUndo();
  let loaded = false;
  try {
    if (!await load()) return false;
    if (merge) {
      const importedBlocks = workspace.getTopBlocks(false)
        .map((block) => Blockly.serialization.blocks.save(block, {
          addCoordinates: true,
          doFullSerialization: true,
          saveIds: true,
        }))
        .filter((block): block is Blockly.serialization.blocks.State => block !== null);
      Blockly.Events.disable();
      try {
        Blockly.serialization.workspaces.load(state, workspace);
        for (const block of importedBlocks) {
          Blockly.serialization.blocks.append(block, workspace, { recordUndo: false });
        }
      } finally {
        Blockly.Events.enable();
      }
    }
    loaded = true;
    return true;
  } finally {
    Blockly.Events.setRecordUndo(recordUndo);
    if (loaded) {
      workspace.clearUndo();
    } else {
      Blockly.Events.disable();
      try {
        Blockly.serialization.workspaces.load(state, workspace);
      } finally {
        Blockly.Events.enable();
        Blockly.Events.setRecordUndo(recordUndo);
        Blockly.Events.clearPendingUndo();
        history.undoStack_.splice(0, history.undoStack_.length, ...undo);
        history.redoStack_.splice(0, history.redoStack_.length, ...redo);
      }
    }
  }
}
