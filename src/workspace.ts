import type {VmBlock, VmRuntime, VmTarget} from './vm-types.ts';

/** The part of Scratch Blocks the editor hands over, so that a hat written while it is shown can be undone. */
export type BlocklyLike = {
    getMainWorkspace(): WorkspaceLike | null;
    Xml: {
        textToDom(text: string): Element;
        domToWorkspace(dom: Element, workspace: WorkspaceLike): string[];
        domToBlock(dom: Element, workspace: WorkspaceLike): BlocklyBlock;
    };
    Events: {setGroup(state: boolean): void};
};
type WorkspaceLike = {getBlockById(id: string): BlocklyBlock | null};
type BlocklyBlock = {
    getNextBlock(): BlocklyBlock | null;
    dispose(healStack?: boolean): void;
    nextConnection: {connect(other: unknown): void} | null;
    previousConnection: unknown;
};

const XML = (inner: string) => `<xml xmlns="http://www.w3.org/1999/xhtml">${inner}</xml>`;

/**
 * Shows in the workspace a hat the VM has just written, as one change the editor can undo.
 *
 * The VM already holds the new blocks, so a program that saves and then reads sees them at once.
 * The workspace gets the same blocks with the same IDs: the events it sends back find the VM as
 * they would leave it and change nothing there, and the undo stack records the change as one step.
 * Returns false when the hat is not in the workspace being shown, so the caller reloads it instead.
 */
export function showWrittenHat(blockly: BlocklyLike | undefined, runtime: VmRuntime, target: VmTarget, hat: VmBlock,
    replaced: boolean): boolean {
    const workspace = blockly?.getMainWorkspace();
    if (!blockly || !workspace || runtime.getEditingTarget()?.blocks !== target.blocks) return false;
    const shown = workspace.getBlockById(hat.id);
    if (replaced !== Boolean(shown)) return false;
    blockly.Events.setGroup(true);
    try {
        if (shown) {
            shown.getNextBlock()?.dispose(false);
            if (hat.next) {
                const first = blockly.Xml.domToBlock(
                    blockly.Xml.textToDom(XML(target.blocks.blockToXML(hat.next, {}))).firstChild as Element, workspace);
                shown.nextConnection?.connect(first.previousConnection);
            }
        } else {
            blockly.Xml.domToWorkspace(blockly.Xml.textToDom(XML(target.blocks.blockToXML(hat.id, {}))), workspace);
        }
    } finally {
        blockly.Events.setGroup(false);
    }
    return true;
}
