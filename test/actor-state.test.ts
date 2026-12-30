import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {
    EXTENSION_ID, HAT_OPCODE, MARKER_OPCODE, apply, attachActorStateExtension, capture, describe, findHats, hatToState,
    listStateFiles, parse, registerActorStateExtension, toYaml, type ActorStateApi, type Vm, type VmTarget
} from '../dist/index.js';

const require = createRequire(import.meta.url);
const VirtualMachine = require('scratch-vm');
// scratch-vm logs a warning for every costume it cannot load without a storage module.
console.warn = () => {};
console.log = () => {};

const costume = (name: string) => ({name, assetId: 'cd21514d0531fdffb22204e0ec5ed84a', dataFormat: 'svg',
    md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg', rotationCenterX: 0, rotationCenterY: 0});
const sprite = (name: string, costumes: string[], variables: Record<string, unknown>, lists: Record<string, unknown>,
    blocks: Record<string, unknown> = {}, layerOrder = 1) => ({
    isStage: false, name, broadcasts: {}, comments: {}, blocks, currentCostume: 0, sounds: [], volume: 100, layerOrder,
    visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around',
    costumes: costumes.map(costume),
    variables: Object.fromEntries(Object.entries(variables).map(([n, v]) => [`${name}-${n}`, [n, v]])),
    lists: Object.fromEntries(Object.entries(lists).map(([n, v]) => [`${name}-${n}`, [n, v]]))
});

// Cat starts its scene from the "start" file when the file exists, as a picture-story app does.
const flagScript = {
    flag: {opcode: 'event_whenflagclicked', next: 'if', parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: 0, y: 0},
    if: {opcode: 'control_if', next: null, parent: 'flag', inputs: {CONDITION: [2, 'has'], SUBSTACK: [2, 'read']},
        fields: {}, shadow: false, topLevel: false},
    has: {opcode: `${EXTENSION_ID}_exists`, next: null, parent: 'if', inputs: {NAME: [1, [10, 'start']]},
        fields: {KIND: ['file', null]}, shadow: false, topLevel: false},
    read: {opcode: `${EXTENSION_ID}_apply`, next: null, parent: 'if',
        inputs: {NAME: [1, [10, 'start']], SPRITE: [1, 'menu']}, fields: {KIND: ['file', null]}, shadow: false, topLevel: false},
    menu: {opcode: `${EXTENSION_ID}_menu_sprites`, next: null, parent: 'read', inputs: {}, fields: {sprites: ['_myself_', null]},
        shadow: true, topLevel: false}
};

async function load(locale = 'en'): Promise<{vm: Vm & Record<string, any>; api: ActorStateApi; t: (n: string) => VmTarget}> {
    const vm = new VirtualMachine();
    const api = registerActorStateExtension(vm, {locale});
    await vm.loadProject({
        targets: [
            {isStage: true, name: 'Stage', variables: {g: ['score', 0]}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                currentCostume: 0, costumes: [costume('backdrop1')], sounds: [], volume: 100, layerOrder: 0},
            sprite('Cat', ['a', 'b'], {speed: 3}, {items: ['x']}, flagScript, 1),
            sprite('Dog', ['b', 'a', 'c'], {speed: 1, other: 'o'}, {items: []}, {}, 2),
            sprite('Ghost', ['z'], {}, {}, {}, 3)
        ],
        monitors: [], extensions: [EXTENSION_ID], meta: {semver: '3.0.0'}
    });
    const t = (name: string) => vm.runtime.getSpriteTargetByName(name);
    return {vm, api, t};
}

const step = (vm: any, frames = 5) => {
    for (let i = 0; i < frames; i++) vm.runtime._step();
};

/** Clicks a block in the palette: the block lives in the flyout and runs on the sprite being edited. */
function clickInPalette(vm: any, opcode: string, fields: Record<string, string>, inputs: Record<string, string>) {
    const flyout = vm.runtime.flyoutBlocks;
    const id = `palette-${opcode}`;
    flyout.deleteBlock(id);
    const block: any = {id, opcode, parent: null, next: null, topLevel: true, shadow: false, x: 0, y: 0, inputs: {}, fields: {}};
    for (const [name, value] of Object.entries(fields)) block.fields[name] = {name, value};
    const shadows = [];
    for (const [name, value] of Object.entries(inputs)) {
        const menu = name === 'SPRITE';
        const shadow = {id: `${id}-${name}`, opcode: menu ? `${EXTENSION_ID}_menu_sprites` : 'text', parent: id, next: null,
            topLevel: false, shadow: true, inputs: {}, fields: {[menu ? 'sprites' : 'TEXT']: {name: menu ? 'sprites' : 'TEXT', value}}};
        block.inputs[name] = {name, block: shadow.id, shadow: shadow.id};
        shadows.push(shadow);
    }
    flyout.createBlock(block);
    for (const shadow of shadows) flyout.createBlock(shadow);
    vm.runtime.toggleScript(id, {stackClick: true});
    step(vm, 3);
}

test('a sprite state is written as YAML and read back through the schema', async () => {
    const {t} = await load();
    const cat = t('Cat');
    cat.setXY(12, -7);
    const state = capture(cat, {name: 'start'});
    assert.deepEqual(state, {kind: 'actor-state', version: 1, name: 'start', from: 'Cat', x: 12, y: -7, direction: 90,
        size: 100, visible: true, draggable: false, rotationStyle: 'all around', costume: 'a', volume: 100,
        variables: {speed: 3}, lists: {items: ['x']}});
    const yaml = toYaml(state);
    assert.match(yaml, /^"y": -7$/m, 'YAML 1.1 reads a bare y as a boolean, so the key is quoted');
    assert.deepEqual(parse(yaml), {ok: true, value: state});
    const bad = parse('kind: actor-state\nversion: 1\nsize: -1\ncolor: red\n');
    assert.equal(bad.ok, false);
    assert.deepEqual(!bad.ok && bad.problems.map(p => p.path).sort(), ['/', '/size']);
    assert.equal(parse('kind: [').ok, false);
});

test('clicking the save block in the palette writes the sprite as it is at that moment', async () => {
    const {vm, api, t} = await load();
    const cat = t('Cat');
    vm.setEditingTarget(cat.id);
    cat.setXY(50, 60);
    cat.setCostume(1);
    cat.lookupVariableByNameAndType('speed', '').value = 9;
    clickInPalette(vm, `${EXTENSION_ID}_save`, {KIND: 'file'}, {SPRITE: '_myself_', NAME: 'start'});
    assert.equal(api.last().ok, true);
    const file = listStateFiles(vm.runtime)['actor-states/start.yml'];
    assert.match(file, /^x: 50$/m);
    assert.match(file, /^costume: b$/m);
    assert.match(file, /^ {2}speed: 9$/m);

    // Moving the sprite later does not change the file until the block is clicked again.
    cat.setXY(-100, 0);
    assert.match(listStateFiles(vm.runtime)['actor-states/start.yml'], /^x: 50$/m);
    clickInPalette(vm, `${EXTENSION_ID}_save`, {KIND: 'file'}, {SPRITE: 'Cat', NAME: 'start'});
    assert.match(listStateFiles(vm.runtime)['actor-states/start.yml'], /^x: -100$/m, 'the file is overwritten');

    // Files are kept in path order, as a project folder build writes them.
    api.save(cat, 'file', 'a-first');
    assert.deepEqual(Object.keys(listStateFiles(vm.runtime)), ['actor-states/a-first.yml', 'actor-states/start.yml']);

    // The file is part of the project and survives saving and loading the SB3.
    const json = JSON.parse(vm.toJSON());
    assert.equal(json.extensionStorage[EXTENSION_ID].files['actor-states/start.yml'], listStateFiles(vm.runtime)['actor-states/start.yml']);
});

test('a script applies the file at start, as a picture-story app sets its first scene', async () => {
    const {vm, api, t} = await load();
    const cat = t('Cat');
    vm.greenFlag();
    step(vm);
    assert.equal(api.last().ok, true, 'nothing was read: there is no file yet');
    assert.equal(cat.x, 0);

    cat.setXY(70, 80);
    cat.setCostume(1);
    cat.lookupVariableByNameAndType('items', 'list').value = ['p', 'q'];
    api.save(cat, 'file', 'start');
    cat.setXY(0, 0);
    cat.setCostume(0);
    cat.lookupVariableByNameAndType('items', 'list').value = [];
    vm.greenFlag();
    step(vm);
    assert.deepEqual([cat.x, cat.y, cat.getCostumes()[cat.currentCostume].name], [70, 80, 'b']);
    assert.deepEqual(cat.lookupVariableByNameAndType('items', 'list').value, ['p', 'q']);

    // The project, saved and loaded again, still starts from the file.
    const again = new VirtualMachine();
    registerActorStateExtension(again);
    await again.loadProject(vm.toJSON());
    again.greenFlag();
    step(again);
    const copy = again.runtime.getSpriteTargetByName('Cat');
    assert.deepEqual([copy.x, copy.y], [70, 80]);
});

test('saving to a hat writes item blocks under a named hat, and saving again replaces them', async () => {
    const {vm, api, t} = await load();
    const cat = t('Cat');
    cat.setXY(5, 6);
    vm.setEditingTarget(cat.id);
    let updates = 0;
    vm.on('workspaceUpdate', () => updates++);
    clickInPalette(vm, `${EXTENSION_ID}_save`, {KIND: 'hat'}, {SPRITE: '_myself_', NAME: 'start'});
    assert.equal(api.last().ok, true, api.last().reason);
    assert.equal(updates, 1, 'the workspace shows the new hat');
    const hats = findHats(vm.runtime);
    assert.deepEqual(hats.map(h => [h.target.getName(), h.name]), [['Cat', 'start']]);
    const blocks = cat.blocks;
    const opcodes = [];
    for (let id = hats[0].hat.next; id; id = blocks.getBlock(id).next) opcodes.push(blocks.getBlock(id).opcode.split('_')[1]);
    assert.deepEqual(opcodes, ['x', 'y', 'direction', 'size', 'visible', 'draggable', 'rotationStyle', 'costume', 'volume',
        'variable', 'list']);
    const read = hatToState(blocks, hats[0].hat);
    assert.deepEqual(read, {ok: true, value: {kind: 'actor-state', version: 1, name: 'start', x: 5, y: 6, direction: 90,
        size: 100, visible: true, draggable: false, rotationStyle: 'all around', costume: 'a', volume: 100,
        variables: {speed: 3}, lists: {items: ['x']}}});

    // The hat is equivalent to the file: the same sprite, saved both ways, reads the same.
    api.save(cat, 'file', 'start');
    const fromFile = api.read('file', 'start');
    const fromHat = api.read('hat', 'start');
    assert.ok(fromFile.ok && fromHat.ok);
    const {from, ...rest} = fromFile.value;
    assert.equal(from, 'Cat');
    assert.deepEqual(fromHat.value, rest);

    // Saving again from another sprite overwrites the same hat where it is.
    const dog = t('Dog');
    dog.setXY(-40, 30);
    const count = Object.keys(cat.blocks._blocks).length;
    api.save(dog, 'hat', 'start');
    assert.equal(findHats(vm.runtime).length, 1);
    assert.equal(findHats(vm.runtime)[0].target, cat, 'the hat stays in Cat');
    const now = api.read('hat', 'start');
    assert.ok(now.ok);
    assert.deepEqual([now.value.x, now.value.y, now.value.variables], [-40, 30, {speed: 1, other: 'o'}]);
    assert.equal(Object.keys(cat.blocks._blocks).length, count + 3,
        'old items were deleted: Dog has one more variable, a block with two shadows');

    // The hat is saved in the project and never runs a script.
    const json = JSON.parse(vm.toJSON());
    const cat2 = json.targets.find((target: any) => target.name === 'Cat');
    assert.equal(Object.values(cat2.blocks).filter((b: any) => b.opcode === HAT_OPCODE).length, 1);
    vm.greenFlag();
    step(vm);
    assert.equal(vm.runtime.threads.length, 0);
});

test('a state applies to the same sprite or to a compatible one, and changes nothing otherwise', async () => {
    const {vm, api, t} = await load('ja');
    const cat = t('Cat');
    const dog = t('Dog');
    const ghost = t('Ghost');
    cat.setXY(11, 22);
    cat.setCostume(1);
    cat.lookupVariableByNameAndType('speed', '').value = 4;
    api.save(cat, 'hat', 'pose');

    // Dog has the costume, the variable and the list that the state names.
    assert.equal(api.apply('hat', 'pose', dog).ok, true);
    assert.deepEqual([dog.x, dog.y, dog.getCostumes()[dog.currentCostume].name], [11, 22, 'b']);
    assert.equal(dog.lookupVariableByNameAndType('speed', '').value, 4);
    assert.equal(dog.lookupVariableByNameAndType('other', '').value, 'o', 'a value the state does not name stays');

    // Ghost has none of them: nothing changes, and the reason names what is missing.
    const result = api.apply('hat', 'pose', ghost);
    assert.equal(result.ok, false);
    assert.deepEqual(result.problems.map(p => [p.code, p.name]), [['costume', 'b'], ['variable', 'speed'], ['list', 'items']]);
    assert.deepEqual([ghost.x, ghost.y], [0, 0]);
    assert.match(result.reason, /b というコスチュームがありません/);

    // The blocks report the outcome.
    const primitives = vm.runtime._primitives;
    primitives[`${EXTENSION_ID}_apply`]({KIND: 'hat', NAME: 'missing', SPRITE: '_myself_'}, {target: dog});
    assert.equal(primitives[`${EXTENSION_ID}_lastOk`](), false);
    assert.equal(primitives[`${EXTENSION_ID}_lastError`](), 'missing という状態はありません');
    primitives[`${EXTENSION_ID}_apply`]({KIND: 'hat', NAME: 'pose', SPRITE: 'Nobody'}, {target: dog});
    assert.equal(primitives[`${EXTENSION_ID}_lastError`](), 'Nobody というスプライトはありません');
    primitives[`${EXTENSION_ID}_save`]({KIND: 'file', NAME: '../x', SPRITE: '_myself_'}, {target: dog});
    assert.equal(primitives[`${EXTENSION_ID}_lastOk`](), false, 'a name cannot leave the folder');
    assert.equal(primitives[`${EXTENSION_ID}_exists`]({KIND: 'hat', NAME: 'pose'}), true);
    assert.equal(primitives[`${EXTENSION_ID}_exists`]({KIND: 'file', NAME: 'pose'}), false);

    // A clone saves to its sprite's hat and applies to itself.
    const clone = cat.makeClone();
    vm.runtime.addTarget(clone);
    clone.setXY(-1, -2);
    primitives[`${EXTENSION_ID}_save`]({KIND: 'hat', NAME: 'clone', SPRITE: '_myself_'}, {target: clone});
    assert.equal(findHats(vm.runtime).find(h => h.name === 'clone')?.target, cat);
    clone.setXY(0, 0);
    primitives[`${EXTENSION_ID}_apply`]({KIND: 'hat', NAME: 'clone', SPRITE: '_myself_'}, {target: clone});
    assert.deepEqual([clone.x, clone.y], [-1, -2]);
});

test('a hat written by hand is read like a file, and a broken one changes nothing', async () => {
    const {vm, api, t} = await load();
    const cat = t('Cat');
    api.save(cat, 'hat', 'hand');
    const hat = findHats(vm.runtime)[0].hat;
    const blocks = cat.blocks;
    const items = [];
    for (let id = hat.next; id; id = blocks.getBlock(id).next) items.push(blocks.getBlock(id));
    const shadowOf = (block: any, input: string) => blocks.getBlock(block.inputs[input].shadow);

    // A person edits the x item and the variable item.
    shadowOf(items[0], 'X').fields.NUM.value = '33';
    const variable = items.find(b => b.opcode.endsWith('_variable'));
    shadowOf(variable, 'VALUE').fields.TEXT.value = 'fast';
    assert.equal(api.apply('hat', 'hand', cat).ok, true);
    assert.equal(cat.x, 33);
    assert.equal(cat.lookupVariableByNameAndType('speed', '').value, 'fast');

    // A value that is not a number, or a list that is not a JSON array, stops the whole read.
    shadowOf(items[0], 'X').fields.NUM.value = 'left';
    cat.setXY(1, 1);
    const result = api.apply('hat', 'hand', cat);
    assert.equal(result.ok, false);
    assert.deepEqual(result.problems.map(p => [p.code, p.path]), [['hat-value', '/x']]);
    assert.deepEqual([cat.x, cat.y], [1, 1]);

    // Two hats of the same name are refused, since neither is the document.
    api.save(t('Dog'), 'hat', 'other');
    findHats(vm.runtime).find(h => h.name === 'other')!.target.blocks.getBlock(
        findHats(vm.runtime).find(h => h.name === 'other')!.hat.inputs.NAME.shadow!)!.fields.TEXT.value = 'hand';
    assert.deepEqual(api.apply('hat', 'hand', cat).problems.map(p => p.code), ['duplicate-hat']);
    assert.deepEqual(api.save(cat, 'hat', 'hand').problems.map(p => p.code), ['duplicate-hat']);
});

test('the palette lists the blocks, and the workspace can show a written hat', async () => {
    const {vm, api, t} = await load('ja');
    const cat = t('Cat');
    const palette = vm.runtime.getBlocksXML(cat).find((category: any) => category.id === EXTENSION_ID);
    assert.ok(palette, 'the extension has a category');
    for (const opcode of ['save', 'apply', 'exists', 'lastOk', 'lastError', 'state', 'x', 'costume', 'variable', 'list']) {
        assert.match(palette.xml, new RegExp(`type="${EXTENSION_ID}_${opcode}"`));
    }
    assert.match(palette.xml, /アクターの状態/);
    api.save(cat, 'hat', 'start');
    const xml = cat.blocks.toXML();
    assert.match(xml, new RegExp(`type="${HAT_OPCODE}"`));
    assert.match(xml, /<field name="TEXT">start<\/field>/);
    assert.match(xml, /<field name="VISIBLE">true<\/field>/);
});

test('attaching twice registers once, loads the blocks and follows a language change', async () => {
    const vm = new VirtualMachine();
    let locale = 'en';
    const api = await attachActorStateExtension(vm, {getLocale: () => locale});
    assert.equal(vm.extensionManager.isExtensionLoaded(EXTENSION_ID), true);
    const saveText = () => vm.runtime._blockInfo.find((info: {id: string}) => info.id === EXTENSION_ID)
        .blocks.find((block: {info: {opcode: string}}) => block.info.opcode === 'save').info.text;
    assert.match(saveText(), /^save/i);

    locale = 'ja';
    assert.equal(await attachActorStateExtension(vm, {getLocale: () => locale}), api);
    assert.match(saveText(), /保存/);
    api.apply('file', 'missing', vm.runtime.getTargetForStage());
    assert.match(api.last().reason, /missing/);
    assert.notEqual(api.last().reason, describe(api.last().problems, 'en'));
});

test('saving to a file in a project with none of the blocks places a marker, so the file is saved with the project', async () => {
    const vm = new VirtualMachine();
    registerActorStateExtension(vm);
    vm.extensionManager.loadExtensionIdSync(EXTENSION_ID);
    await vm.loadProject({
        targets: [
            {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                currentCostume: 0, costumes: [costume('backdrop1')], sounds: [], volume: 100, layerOrder: 0},
            sprite('Cat', ['a'], {}, {}, {}, 1)
        ],
        monitors: [], extensions: [], meta: {semver: '3.0.0'}
    });
    const cat = vm.runtime.getSpriteTargetByName('Cat');
    vm.setEditingTarget(cat.id);
    cat.setXY(7, 8);
    const markers = () => Object.values(vm.runtime.getTargetForStage().blocks._blocks)
        .filter((block: any) => block.opcode === MARKER_OPCODE);
    clickInPalette(vm, `${EXTENSION_ID}_save`, {KIND: 'file'}, {SPRITE: '_myself_', NAME: 'start'});
    assert.equal(markers().length, 1, 'the stage holds the marker');
    clickInPalette(vm, `${EXTENSION_ID}_save`, {KIND: 'file'}, {SPRITE: '_myself_', NAME: 'start'});
    assert.equal(markers().length, 1, 'saving again does not add another');

    const again = new VirtualMachine();
    registerActorStateExtension(again);
    await again.loadProject(vm.toJSON());
    assert.match(listStateFiles(again.runtime)['actor-states/start.yml'], /^x: 7$/m);

    // The marker is not offered in the palette, and the VM does not start it on its own: it is not edge-activated.
    const palette = vm.runtime.getBlocksXML(cat).find((category: any) => category.id === EXTENSION_ID);
    assert.doesNotMatch(palette.xml, new RegExp(`type="${MARKER_OPCODE}"`));
    assert.equal(vm.runtime._hats[MARKER_OPCODE].edgeActivated, false);
    vm.greenFlag();
    step(vm);
    assert.equal(vm.runtime.threads.length, 0);
});

test('a hat keeps the type of a variable value: numbers, booleans and strings that look like them', async () => {
    const {api, t} = await load();
    const cat = t('Cat');
    const values = {n: 3, s: '3', b: true, sb: 'true', text: 'hello', q: '"q"', e: '', dec: '1.50', neg: -1.5};
    for (const name of Object.keys(values)) cat.createVariable(`v-${name}`, name, '');
    for (const [name, value] of Object.entries(values)) cat.lookupVariableByNameAndType(name, '').value = value;
    assert.equal(api.save(cat, 'hat', 'typed').ok, true);
    const read = api.read('hat', 'typed');
    assert.equal(read.ok, true);
    const variables = read.ok ? read.value.variables : {};
    for (const [name, value] of Object.entries(values)) assert.deepEqual(variables?.[name], value, name);

    // The hat shows plain text where it reads back the same, and quotes only where it would not.
    const texts = Object.values(cat.blocks._blocks).filter((b: any) => b.opcode === 'text').map((b: any) => b.fields.TEXT.value);
    for (const text of ['3', '"3"', 'true', '"true"', 'hello', '"\\"q\\""', '', '1.50', '-1.5']) assert.ok(texts.includes(text), text);
});

test('a hat written into the workspace being shown is one undoable step, not a reload', async () => {
    const {vm, t} = await load();
    const cat = t('Cat');
    vm.setEditingTarget(cat.id);
    const calls: string[] = [];
    const shown = new Map<string, any>();
    const blockOf = (id: string) => ({
        getNextBlock: () => null,
        dispose: () => calls.push(`dispose ${id}`),
        nextConnection: {connect: () => calls.push(`connect ${id}`)},
        previousConnection: {}
    });
    const blockly = {
        getMainWorkspace: () => ({getBlockById: (id: string) => shown.get(id) ?? null}),
        Xml: {
            textToDom: (text: string) => ({firstChild: text, text}) as unknown as Element,
            domToWorkspace: (dom: any) => {
                const id = /<block[^>]* id="([^"]+)"/.exec(dom.text)![1].replace(/&quot;/g, '"');
                shown.set(id, blockOf(id));
                calls.push(`workspace ${dom.text.includes('twplusactorstate_x') ? 'hat+items' : 'hat'}`);
                return [id];
            },
            domToBlock: () => (calls.push('block'), blockOf('items'))
        },
        Events: {setGroup: (state: boolean) => calls.push(`group ${state}`)}
    };
    let reloads = 0;
    vm.on('workspaceUpdate', () => reloads++);
    const api = await attachActorStateExtension(vm, {getBlockly: async () => blockly});

    assert.equal(api.save(cat, 'hat', 'start').ok, true);
    assert.deepEqual(calls, ['group true', 'workspace hat+items', 'group false']);
    calls.length = 0;
    assert.equal(api.save(cat, 'hat', 'start').ok, true, 'saving again replaces the items under the shown hat');
    assert.deepEqual(calls, ['group true', 'block', 'connect ' + [...shown.keys()][0], 'group false']);
    assert.equal(reloads, 0, 'the workspace was not reloaded, so its undo history is kept');

    // A hat in a sprite that is not being shown changes only the VM.
    calls.length = 0;
    assert.equal(api.save(t('Dog'), 'hat', 'dog').ok, true);
    assert.deepEqual(calls, []);
    assert.equal(reloads, 0);
});

/** Just enough of a renderer to keep a draw order, as scratch-render orders drawables within their layer group. */
function orderingRenderer() {
    const list: number[] = [];
    const groups = new Map<number, string>();
    let next = 0;
    const range = (group: string) => {
        const start = list.findIndex(id => groups.get(id) === group);
        return start < 0 ? [list.length, list.length] : [start, start + list.filter(id => groups.get(id) === group).length];
    };
    const known: Record<string, (...args: any[]) => unknown> = {
        createDrawable(group: string) {
            const id = next++;
            groups.set(id, group);
            const [, end] = range(group);
            list.splice(group === 'sprite' ? list.length : end, 0, id);
            return id;
        },
        getDrawableOrder: (id: number) => list.indexOf(id),
        setDrawableOrder(id: number, order: number, group: string, relative?: boolean, minimum?: number) {
            const [start, end] = range(group);
            const old = list.indexOf(id);
            if (order === 0) return old;
            list.splice(old, 1);
            let index = relative ? old + order : order;
            const possible = (minimum || 0) + start;
            index = Math.min(Math.max(index, possible >= start && possible < end ? possible : start), end);
            list.splice(index, 0, id);
            return index;
        },
        getFencedPositionOfDrawable: (id: number, position: number[]) => position,
        getCurrentSkinSize: () => [100, 100],
        getNativeSize: () => [480, 360]
    };
    return {renderer: new Proxy(known, {get: (target, key: string) => target[key] ?? (() => undefined)}), list};
}

test('the layer is kept relative to the other sprites, and applies above or below a sprite by name', async () => {
    const vm = new VirtualMachine();
    const {renderer} = orderingRenderer();
    vm.attachRenderer(renderer);
    const api = registerActorStateExtension(vm);
    await vm.loadProject({
        targets: [
            {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                currentCostume: 0, costumes: [costume('backdrop1')], sounds: [], volume: 100, layerOrder: 0},
            sprite('A', ['a'], {}, {}, {}, 1),
            sprite('B', ['a'], {}, {}, {}, 2),
            sprite('C', ['a'], {}, {}, {}, 3),
            sprite('D', ['a'], {}, {}, {}, 4)
        ],
        monitors: [], extensions: [], meta: {semver: '3.0.0'}
    });
    const t = (name: string) => vm.runtime.getSpriteTargetByName(name);
    const order = () => ['A', 'B', 'C', 'D'].sort((a, b) => t(a).getLayerOrder() - t(b).getLayerOrder()).join('');
    assert.equal(order(), 'ABCD');
    assert.equal(capture(t('A')).layer, 'back');
    assert.equal(capture(t('D')).layer, 'front');
    assert.deepEqual(capture(t('C')).layer, {above: 'B'});

    const place = (name: string, layer: unknown) => apply({kind: 'actor-state', version: 1, layer} as any, t(name));
    for (const [name, layer, expected] of [
        ['A', {above: 'C'}, 'BCAD'], // from behind: forward
        ['D', {above: 'B'}, 'BDCA'], // from in front: backward
        ['B', {below: 'A'}, 'DCBA'], // from behind: forward
        ['A', {below: 'D'}, 'ADCB'], // from in front: backward
        ['C', 'front', 'ADBC'],
        ['C', 'back', 'CADB']
    ] as const) {
        assert.equal(place(name, layer).ok, true);
        assert.equal(order(), expected, `${name} ${JSON.stringify(layer)}`);
    }

    // Through a file and a hat, the place is the same.
    assert.equal(api.save(t('A'), 'file', 'a').ok, true);
    assert.match(listStateFiles(vm.runtime)['actor-states/a.yml'], /^layer:\n {2}above: C$/m);
    assert.equal(api.save(t('A'), 'hat', 'a').ok, true);
    const read = api.read('hat', 'a');
    assert.deepEqual(read.ok && read.value.layer, {above: 'C'});

    // A sprite that is not there, or the sprite itself, is not a place to go: nothing changes.
    const before = order();
    const missing = place('B', {above: 'Nobody'});
    assert.deepEqual(!missing.ok && missing.problems.map(p => [p.code, p.name]), [['layer', 'Nobody']]);
    assert.equal(place('B', {below: 'B'}).ok, false);
    assert.equal(order(), before);
    assert.equal(parse('kind: actor-state\nversion: 1\nlayer: 3\n').ok, false, 'a layer number is not a place');
});

test('workspace attachment leaves the library entry available without installing its blocks', async () => {
    const vm = new VirtualMachine();
    const offered = new Map();
    registerActorStateExtension(vm, {offer: (id, provider) => offered.set(id, provider)});
    await attachActorStateExtension(vm, {locale: 'ja'});
    assert.equal(vm.extensionManager.isBuiltinExtension(EXTENSION_ID), false);
    assert.equal(vm.extensionManager.isExtensionLoaded(EXTENSION_ID), false);
    assert.equal(new (offered.get(EXTENSION_ID))().getInfo().name, 'アクターの状態');
});
