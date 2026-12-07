import type {ActorState, ActorValue, Problem, Result} from './document.ts';
import type {VmBlock, VmBlocks, VmRuntime, VmTarget} from './vm-types.ts';

export const EXTENSION_ID = 'twplusactorstate';
export const HAT_OPCODE = `${EXTENSION_ID}_state`;

/** An item block of the hat: its opcode suffix, the state key, and how its argument is held. */
type Item = {op: string; key: keyof ActorState; arg: string; kind: 'number' | 'text' | 'field'};
export const ITEMS: Item[] = [
    {op: 'x', key: 'x', arg: 'X', kind: 'number'},
    {op: 'y', key: 'y', arg: 'Y', kind: 'number'},
    {op: 'direction', key: 'direction', arg: 'DIRECTION', kind: 'number'},
    {op: 'size', key: 'size', arg: 'SIZE', kind: 'number'},
    {op: 'visible', key: 'visible', arg: 'VISIBLE', kind: 'field'},
    {op: 'draggable', key: 'draggable', arg: 'DRAGGABLE', kind: 'field'},
    {op: 'rotationStyle', key: 'rotationStyle', arg: 'STYLE', kind: 'field'},
    {op: 'costume', key: 'costume', arg: 'COSTUME', kind: 'text'},
    {op: 'volume', key: 'volume', arg: 'VOLUME', kind: 'number'}
];
const LAYER = `${EXTENSION_ID}_layer`;
const VARIABLE = `${EXTENSION_ID}_variable`;
const LIST = `${EXTENSION_ID}_list`;

const SOUP = '!#$%()*+,-./:;=?@[]^_`{|}~ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** A block ID in the form Blockly makes them. */
export const blockId = () => Array.from({length: 20}, () => SOUP[Math.floor(Math.random() * SOUP.length)]).join('');

const textOf = (blocks: VmBlocks, block: VmBlock, input: string): string | null => {
    const slot = block.inputs[input];
    // A reporter dropped into the slot hides the shadow; a hat holds values, not expressions.
    if (!slot || slot.block === null || slot.block !== slot.shadow) return null;
    const shadow = blocks.getBlock(slot.block);
    const field = shadow && Object.values(shadow.fields)[0];
    return field ? String(field.value) : null;
};

/** The name a hat holds, or null when its name slot holds a reporter. */
export const hatName = (blocks: VmBlocks, hat: VmBlock) => textOf(blocks, hat, 'NAME');

const quoted = (text: string): string | null => {
    if (text.length < 2 || !text.startsWith('"') || !text.endsWith('"')) return null;
    try {
        const value: unknown = JSON.parse(text);
        return typeof value === 'string' ? value : null;
    } catch {
        return null;
    }
};

/**
 * How a variable's value reads from the text a hat holds. A number in its shortest form (`3`, `-1.5`)
 * is a number, `true` and `false` are booleans, and a text in double quotes (`"3"`) is the string
 * inside them; anything else is the text itself.
 */
export const valueOf = (text: string): ActorValue => {
    if (text.trim() !== '' && String(Number(text)) === text) return Number(text);
    if (text === 'true' || text === 'false') return text === 'true';
    return quoted(text) ?? text;
};

/** The text a hat holds for a value, so that `valueOf` reads it back as the same value. */
export const textOfValue = (value: ActorValue): string => {
    if (typeof value !== 'string') return String(value);
    return valueOf(value) === value ? value : JSON.stringify(value);
};

/** Every state hat in the project's sprites and stage, with its name. Clones share their sprite's blocks. */
export function findHats(runtime: VmRuntime): {target: VmTarget; hat: VmBlock; name: string | null}[] {
    const found = [];
    for (const target of runtime.targets.filter(t => t.isOriginal)) {
        for (const id of target.blocks.getScripts()) {
            const hat = target.blocks.getBlock(id);
            if (hat?.opcode === HAT_OPCODE) found.push({target, hat, name: hatName(target.blocks, hat)});
        }
    }
    return found;
}

/** Finds the hat of a name. Two hats of the same name are an error, since neither is the document. */
export function findHat(runtime: VmRuntime, name: string): Result<{target: VmTarget; hat: VmBlock} | null> {
    const hats = findHats(runtime).filter(found => found.name === name);
    if (hats.length > 1) return {ok: false, problems: [{code: 'duplicate-hat', path: '/', name}]};
    return {ok: true, value: hats[0] ?? null};
}

/**
 * Reads the item blocks under a hat into a state. Values are read as the blocks hold them; the
 * state is checked against the schema by the caller.
 */
export function hatToState(blocks: VmBlocks, hat: VmBlock): Result<Record<string, unknown>> {
    const state: Record<string, unknown> = {kind: 'actor-state', version: 1};
    const name = hatName(blocks, hat);
    if (name !== null) state.name = name;
    const problems: Problem[] = [];
    const seen = new Set<string>();
    const once = (key: string, block: VmBlock) => {
        if (!seen.has(key)) return seen.add(key), true;
        problems.push({code: 'hat-item', path: key, detail: `duplicate:${block.id}`});
        return false;
    };
    for (let id = hat.next; id; id = blocks.getBlock(id)?.next ?? null) {
        const block = blocks.getBlock(id);
        if (!block) break;
        const item = ITEMS.find(i => block.opcode === `${EXTENSION_ID}_${i.op}`);
        if (item) {
            if (!once(`/${item.key}`, block)) continue;
            const raw = item.kind === 'field' ? block.fields[item.arg]?.value ?? null : textOf(blocks, block, item.arg);
            if (raw === null) {
                problems.push({code: 'hat-value', path: `/${item.key}`, detail: block.id});
            } else if (item.kind === 'number') {
                if (String(raw).trim() === '' || !Number.isFinite(Number(raw))) {
                    problems.push({code: 'hat-value', path: `/${item.key}`, detail: block.id});
                } else state[item.key] = Number(raw);
            } else if (item.kind === 'field' && item.key !== 'rotationStyle') {
                state[item.key] = raw === 'true';
            } else state[item.key] = raw;
            continue;
        }
        if (block.opcode === LAYER) {
            if (!once('/layer', block)) continue;
            const where = block.fields.WHERE?.value;
            const sprite = textOf(blocks, block, 'SPRITE');
            if (where === 'front' || where === 'back') state.layer = where;
            else if ((where === 'above' || where === 'below') && sprite) state.layer = {[where]: sprite};
            else problems.push({code: 'hat-value', path: '/layer', detail: block.id});
            continue;
        }
        if (block.opcode === VARIABLE || block.opcode === LIST) {
            const list = block.opcode === LIST;
            const key = list ? 'lists' : 'variables';
            const name = textOf(blocks, block, list ? 'LIST' : 'VARIABLE');
            const raw = textOf(blocks, block, list ? 'ITEMS' : 'VALUE');
            if (name === null || name === '' || raw === null) {
                problems.push({code: 'hat-value', path: `/${key}`, detail: block.id});
                continue;
            }
            if (!once(`/${key}/${name}`, block)) continue;
            let value: unknown = valueOf(raw);
            if (list) {
                try {
                    value = JSON.parse(raw);
                } catch {
                    value = null;
                }
                if (!Array.isArray(value)) {
                    problems.push({code: 'hat-value', path: `/lists/${name}`, detail: block.id});
                    continue;
                }
            }
            ((state[key] ??= {}) as Record<string, unknown>)[name] = value;
            continue;
        }
        problems.push({code: 'hat-item', path: '/', detail: `${block.opcode}:${block.id}`});
    }
    return problems.length ? {ok: false, problems} : {ok: true, value: state};
}

/** Makes the item blocks for a state, linked in order, with `parent` as the first block's parent. */
export function stateToBlocks(state: ActorState, parent: string): VmBlock[] {
    const made: VmBlock[] = [];
    const block = (opcode: string, extra: Partial<VmBlock> = {}): VmBlock => ({
        id: blockId(), opcode, parent: null, next: null, topLevel: false, shadow: false,
        inputs: {}, fields: {}, ...extra
    });
    const shadowInput = (owner: VmBlock, input: string, opcode: 'text' | 'math_number', value: string) => {
        const shadow = block(opcode, {shadow: true, parent: owner.id,
            fields: {[opcode === 'text' ? 'TEXT' : 'NUM']: {name: opcode === 'text' ? 'TEXT' : 'NUM', value}}});
        owner.inputs[input] = {name: input, block: shadow.id, shadow: shadow.id};
        return shadow;
    };
    const items: [VmBlock, VmBlock[]][] = [];
    for (const item of ITEMS) {
        const value = state[item.key];
        if (value === undefined) continue;
        const owner = block(`${EXTENSION_ID}_${item.op}`);
        if (item.kind === 'field') {
            owner.fields[item.arg] = {name: item.arg, value: String(value)};
            items.push([owner, []]);
        } else {
            items.push([owner, [shadowInput(owner, item.arg, item.kind === 'number' ? 'math_number' : 'text', String(value))]]);
        }
    }
    if (state.layer !== undefined) {
        const owner = block(LAYER);
        const where = typeof state.layer === 'string' ? state.layer : 'above' in state.layer ? 'above' : 'below';
        const sprite = typeof state.layer === 'string' ? '' : 'above' in state.layer ? state.layer.above : state.layer.below;
        owner.fields.WHERE = {name: 'WHERE', value: where};
        items.push([owner, [shadowInput(owner, 'SPRITE', 'text', sprite)]]);
    }
    for (const [key, opcode, nameArg, valueArg] of [['variables', VARIABLE, 'VARIABLE', 'VALUE'], ['lists', LIST, 'LIST', 'ITEMS']] as const) {
        for (const [name, value] of Object.entries(state[key] ?? {})) {
            const owner = block(opcode);
            items.push([owner, [shadowInput(owner, nameArg, 'text', name),
                shadowInput(owner, valueArg, 'text', Array.isArray(value) ? JSON.stringify(value) : textOfValue(value))]]);
        }
    }
    let previous = parent;
    items.forEach(([owner, shadows], index) => {
        owner.parent = previous;
        owner.next = items[index + 1]?.[0].id ?? null;
        previous = owner.id;
        made.push(owner, ...shadows);
    });
    return made;
}

/**
 * Writes a state into the hat of its name: the items under an existing hat are replaced, and a
 * sprite without one gets a new hat below its scripts. Returns the target that holds the hat, the hat,
 * and whether it was there already.
 */
/**
 * The block that keeps the YAML files in the project. The VM saves an extension's storage only when a
 * block of the extension is in the project, and a click in the palette puts none there, so saving
 * to a file places this hat in the stage. It never runs, and it is not in the palette.
 */
export const MARKER_OPCODE = `${EXTENSION_ID}_files`;

/** Places the marker in the stage unless it is there already; returns the stage and the marker when it placed one. */
export function ensureMarker(runtime: VmRuntime): {target: VmTarget; block: VmBlock} | null {
    const stage = runtime.targets.find(target => target.isStage);
    if (!stage || Object.values(stage.blocks._blocks).some(block => block.opcode === MARKER_OPCODE)) return null;
    const tops = stage.blocks.getScripts().map(id => stage.blocks.getBlock(id)!);
    const y = tops.reduce((lowest, top) => Math.max(lowest, (top.y ?? 0) + 400), 0);
    const block: VmBlock = {id: blockId(), opcode: MARKER_OPCODE, parent: null, next: null, topLevel: true,
        shadow: false, x: 0, y, inputs: {}, fields: {}};
    stage.blocks.createBlock(block);
    stage.blocks.resetCache();
    runtime.emitProjectChanged();
    return {target: stage, block};
}

export function writeHat(runtime: VmRuntime, name: string, state: ActorState, home: VmTarget):
    Result<{target: VmTarget; hat: VmBlock; replaced: boolean}> {
    const found = findHat(runtime, name);
    if (!found.ok) return found;
    let target = found.value?.target;
    let hat = found.value?.hat;
    const replaced = Boolean(target && hat);
    if (target && hat) {
        if (hat.next) target.blocks.deleteBlock(hat.next);
        hat.next = null;
    } else {
        target = home;
        const tops = target.blocks.getScripts().map(id => target!.blocks.getBlock(id)!);
        const y = tops.reduce((lowest, top) => Math.max(lowest, (top.y ?? 0) + 400), 0);
        hat = {id: blockId(), opcode: HAT_OPCODE, parent: null, next: null, topLevel: true, shadow: false,
            x: 0, y, inputs: {}, fields: {}};
        const nameShadow: VmBlock = {id: blockId(), opcode: 'text', parent: hat.id, next: null, topLevel: false,
            shadow: true, inputs: {}, fields: {TEXT: {name: 'TEXT', value: name}}};
        hat.inputs.NAME = {name: 'NAME', block: nameShadow.id, shadow: nameShadow.id};
        target.blocks.createBlock(hat);
        target.blocks.createBlock(nameShadow);
    }
    const blocks = stateToBlocks({...state, name: undefined}, hat.id);
    for (const block of blocks) target.blocks.createBlock(block);
    hat.next = blocks[0]?.id ?? null;
    target.blocks.resetCache();
    runtime.emitProjectChanged();
    return {ok: true, value: {target, hat, replaced}};
}
