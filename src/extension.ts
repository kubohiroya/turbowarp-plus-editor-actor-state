import {capture, apply} from './actor.ts';
import {parse, toYaml, validate, type ActorState, type Problem, type Result} from './document.ts';
import {EXTENSION_ID, HAT_OPCODE, ITEMS, ensureMarker, findHat, hatToState, writeHat} from './hat.ts';
import {projectStateFiles, statePath, validName, type StateFiles} from './files.ts';
import {describe, messages} from './messages.ts';
import type {Vm, VmRuntime, VmTarget} from './vm-types.ts';
import {showWrittenHat, type BlocklyLike} from './workspace.ts';

export type Kind = 'file' | 'hat';
export type Outcome = {ok: boolean; problems: Problem[]; reason: string};

export type ActorStateOptions = {
    /** An extension library can offer the blocks without loading them on workspace attachment. */
    offer?: (id: string, provider: new () => {getInfo(): {id: string; name: string; color1: string}}) => void;
    /** The language of the block text and of the reasons. Defaults to English. */
    locale?: string;
    /** Read each time text is made, for a host whose language can change; wins over `locale`. */
    getLocale?: () => string | undefined;
    /** Where YAML files are kept. Defaults to the project's own storage (`projectStateFiles`). */
    files?: (runtime: VmRuntime) => StateFiles;
    /**
     * The editor's Scratch Blocks, read when a block is written. A hat written into the workspace being
     * shown then becomes one step the editor can undo, instead of a reload that clears its undo history.
     */
    blockly?: () => BlocklyLike | undefined;
};

export type AttachOptions = ActorStateOptions & {
    /** How the editor hands over Scratch Blocks, as `attachToWorkspace` receives it; used for `blockly`. */
    getBlockly?: () => unknown;
};

type Util = {target: VmTarget};
const MYSELF = '_myself_';

/** The API behind the blocks, for hosts and tests. */
export type ActorStateApi = {
    save(target: VmTarget, kind: Kind, name: string): Outcome;
    apply(kind: Kind, name: string, target: VmTarget): Outcome;
    read(kind: Kind, name: string): Result<ActorState>;
    exists(kind: Kind, name: string): boolean;
    last(): Outcome;
    /** Records the outcome of an operation the API did not run itself, such as a block naming a missing sprite. */
    report(problems: Problem[]): Outcome;
};

const localeOf = (options: ActorStateOptions) => () => options.getLocale?.() ?? options.locale ?? 'en';

export function createActorStateApi(vm: Vm, options: ActorStateOptions = {}): ActorStateApi {
    const runtime = vm.runtime;
    const locale = localeOf(options);
    const files = (options.files ?? projectStateFiles)(runtime);
    let last: Outcome = {ok: true, problems: [], reason: ''};
    const done = (problems: Problem[]): Outcome =>
        (last = {ok: problems.length === 0, problems, reason: describe(problems, locale())});

    const named = (name: string): Problem[] => validName(name) ? [] : [{code: 'invalid-name', path: '/', name}];

    const read = (kind: Kind, name: string): Result<ActorState> => {
        const bad = named(name);
        if (bad.length) return {ok: false, problems: bad};
        if (kind === 'file') {
            const text = files.read(statePath(name));
            return text === null ? {ok: false, problems: [{code: 'not-found', path: '/', name}]} : parse(text);
        }
        const found = findHat(runtime, name);
        if (!found.ok) return found;
        if (!found.value) return {ok: false, problems: [{code: 'not-found', path: '/', name}]};
        const state = hatToState(found.value.target.blocks, found.value.hat);
        return state.ok ? validate(state.value) : state;
    };

    const refreshWorkspace = (target: VmTarget) => {
        const editing = runtime.getEditingTarget();
        if (editing && editing.blocks === target.blocks) vm.emitWorkspaceUpdate();
    };
    // Shows written blocks in the workspace as an undoable step, or reloads it when that cannot be done.
    const show = (target: VmTarget, block: Parameters<typeof showWrittenHat>[3], replaced: boolean) => {
        if (!showWrittenHat(options.blockly?.(), runtime, target, block, replaced)) refreshWorkspace(target);
    };

    return {
        save(target, kind, name) {
            const bad = named(name);
            if (bad.length) return done(bad);
            if (target.isStage) return done([{code: 'stage', path: '/'}]);
            const state = capture(target, {name});
            if (kind === 'file') {
                files.write(statePath(name), toYaml(state));
                const marker = ensureMarker(runtime);
                if (marker) show(marker.target, marker.block, false);
                return done([]);
            }
            const original = target.isOriginal ? target : target.sprite.clones[0] ?? target;
            const written = writeHat(runtime, name, state, original);
            if (!written.ok) return done(written.problems);
            show(written.value.target, written.value.hat, written.value.replaced);
            return done([]);
        },
        apply(kind, name, target) {
            const state = read(kind, name);
            if (!state.ok) return done(state.problems);
            const applied = apply(state.value, target);
            return done(applied.ok ? [] : applied.problems);
        },
        read,
        exists: (kind, name) => read(kind, name).ok,
        last: () => last,
        report: done
    };
}

/**
 * Registers the extension with the VM. The blocks work in the editor and the player: the save block
 * writes the document when it runs, whether a person clicked it in the palette or a script ran it.
 */
export function registerActorStateExtension(vm: Vm, options: ActorStateOptions = {}): ActorStateApi {
    const known = registered.get(vm);
    if (known) {
        known.options = options;
        return known.api;
    }
    const own: Registration = {options, api: null as unknown as ActorStateApi};
    // The options are read through the registration, so registering again only changes them.
    const current: ActorStateOptions = {
        getLocale: () => localeOf(own.options)(),
        files: runtime => (own.options.files ?? projectStateFiles)(runtime),
        blockly: () => own.options.blockly?.() ?? own.blockly
    };
    const api = own.api = createActorStateApi(vm, current);
    registered.set(vm, own);
    const text = () => messages(localeOf(own.options)());
    const runtime = vm.runtime;
    const spriteOf = (value: unknown, util: Util): VmTarget | null =>
        String(value) === MYSELF ? util.target : runtime.getSpriteTargetByName(String(value)) ?? null;
    const kindOf = (value: unknown): Kind => (String(value) === 'hat' ? 'hat' : 'file');
    const missingSprite = (name: unknown) => void api.report([{code: 'no-sprite', path: '/', name: String(name)}]);

    class ActorStateExtension {
        getInfo() {
            const t = text();
            const number = (defaultValue: number) => ({type: 'number', defaultValue});
            const string = (defaultValue: string) => ({type: 'string', defaultValue});
            const items = ITEMS.map(item => ({
                opcode: item.op, blockType: 'command', text: t[item.op as keyof typeof t] as string,
                arguments: {[item.arg]: item.kind === 'number' ? number(item.op === 'size' || item.op === 'volume' ? 100 :
                    item.op === 'direction' ? 90 : 0) :
                    item.kind === 'text' ? string('costume1') :
                        {type: 'string', menu: item.op, defaultValue: item.op === 'rotationStyle' ? 'all around' : 'true'}}
            }));
            const kind = {type: 'string', menu: 'kind', defaultValue: 'file'};
            return {
                id: EXTENSION_ID,
                name: t.category,
                color1: '#3f8f8a',
                color2: '#357a76',
                color3: '#2b6461',
                blocks: [
                    {opcode: 'save', blockType: 'command', text: t.save,
                        arguments: {SPRITE: {type: 'string', menu: 'sprites', defaultValue: MYSELF}, KIND: kind,
                            NAME: string('start')}},
                    {opcode: 'apply', blockType: 'command', text: t.apply,
                        arguments: {KIND: kind, NAME: string('start'),
                            SPRITE: {type: 'string', menu: 'sprites', defaultValue: MYSELF}}},
                    {opcode: 'exists', blockType: 'Boolean', text: t.exists, arguments: {KIND: kind, NAME: string('start')}},
                    {opcode: 'lastOk', blockType: 'Boolean', text: t.lastOk},
                    {opcode: 'lastError', blockType: 'reporter', text: t.lastError},
                    '---',
                    {opcode: 'files', blockType: 'hat', text: t.files, isEdgeActivated: false, hideFromPalette: true},
                    {opcode: 'state', blockType: 'hat', text: t.state, isEdgeActivated: false,
                        arguments: {NAME: string('start')}},
                    ...items,
                    {opcode: 'layer', blockType: 'command', text: t.layer,
                        arguments: {WHERE: {type: 'string', menu: 'layer', defaultValue: 'front'}, SPRITE: string('')}},
                    {opcode: 'variable', blockType: 'command', text: t.variable,
                        arguments: {VARIABLE: string('my variable'), VALUE: string('0')}},
                    {opcode: 'list', blockType: 'command', text: t.list,
                        arguments: {LIST: string('my list'), ITEMS: string('[]')}}
                ],
                menus: {
                    sprites: {acceptReporters: true, items: 'spriteMenu'},
                    kind: {acceptReporters: false, items: [{text: t.file, value: 'file'}, {text: t.hat, value: 'hat'}]},
                    visible: {acceptReporters: false, items: [{text: t.shown, value: 'true'}, {text: t.hidden, value: 'false'}]},
                    draggable: {acceptReporters: false, items: [{text: t.yes, value: 'true'}, {text: t.no, value: 'false'}]},
                    layer: {acceptReporters: false, items: [{text: t.front, value: 'front'}, {text: t.back, value: 'back'},
                        {text: t.above, value: 'above'}, {text: t.below, value: 'below'}]},
                    rotationStyle: {acceptReporters: false, items: [{text: t.allAround, value: 'all around'},
                        {text: t.leftRight, value: 'left-right'}, {text: t.dontRotate, value: "don't rotate"}]}
                }
            };
        }

        spriteMenu() {
            const names = runtime.targets.filter(t => t.isOriginal && !t.isStage).map(t => t.getName());
            return [{text: text().myself, value: MYSELF}, ...names.map(name => ({text: name, value: name}))];
        }

        save(args: Record<string, unknown>, util: Util) {
            const target = spriteOf(args.SPRITE, util);
            if (!target) return missingSprite(args.SPRITE);
            api.save(target, kindOf(args.KIND), String(args.NAME));
        }

        apply(args: Record<string, unknown>, util: Util) {
            const target = spriteOf(args.SPRITE, util);
            if (!target) return missingSprite(args.SPRITE);
            api.apply(kindOf(args.KIND), String(args.NAME), target);
        }

        exists(args: Record<string, unknown>) {
            return api.exists(kindOf(args.KIND), String(args.NAME));
        }

        lastOk() {
            return api.last().ok;
        }

        lastError() {
            return api.last().reason;
        }

        // The hat and its items hold a document; they do nothing when they run.
        state() {
            return false;
        }

        files() {
            return false;
        }
    }
    for (const item of [...ITEMS.map(i => i.op), 'layer', 'variable', 'list']) {
        (ActorStateExtension.prototype as unknown as Record<string, () => void>)[item] = () => {};
    }
    if (options.offer) options.offer(EXTENSION_ID, ActorStateExtension);
    else vm.extensionManager.addBuiltinExtension(EXTENSION_ID, ActorStateExtension);
    return api;
}

type Registration = {options: ActorStateOptions; api: ActorStateApi; blockly?: BlocklyLike};
const registered = new WeakMap<object, Registration>();

/**
 * Connect Scratch Blocks and refresh the language. Hosts with an extension library
 * defer loading until the user selects the extension or opens a project using it.
 */
export async function attachActorStateExtension(vm: Vm, options: AttachOptions = {}): Promise<ActorStateApi> {
    const {getBlockly, ...rest} = options;
    rest.offer ??= registered.get(vm)?.options.offer;
    const api = registerActorStateExtension(vm, rest);
    const own = registered.get(vm)!;
    if (getBlockly) {
        const blockly = await getBlockly() as BlocklyLike | undefined;
        // A later attachment may have replaced this one while Scratch Blocks was loading.
        if (own.options === rest) own.blockly = blockly;
    }
    const manager = vm.extensionManager;
    if (manager.isExtensionLoaded(EXTENSION_ID)) await manager.refreshBlocks?.(EXTENSION_ID);
    else if (!rest.offer) await manager.loadExtensionURL(EXTENSION_ID);
    return api;
}

export {HAT_OPCODE};
