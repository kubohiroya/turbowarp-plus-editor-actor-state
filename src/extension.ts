import {capture, apply} from './actor.ts';
import {parse, toYaml, validate, type ActorState, type Problem, type Result} from './document.ts';
import {EXTENSION_ID, HAT_OPCODE, ITEMS, findHat, hatToState, writeHat} from './hat.ts';
import {projectStateFiles, statePath, validName, type StateFiles} from './files.ts';
import {describe, messages} from './messages.ts';
import type {Vm, VmRuntime, VmTarget} from './vm-types.ts';

export type Kind = 'file' | 'hat';
export type Outcome = {ok: boolean; problems: Problem[]; reason: string};

export type ActorStateOptions = {
    /** The language of the block text and of the reasons. Defaults to English. */
    locale?: string;
    /** Where YAML files are kept. Defaults to the project's own storage (`projectStateFiles`). */
    files?: (runtime: VmRuntime) => StateFiles;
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

export function createActorStateApi(vm: Vm, options: ActorStateOptions = {}): ActorStateApi {
    const runtime = vm.runtime;
    const locale = options.locale ?? 'en';
    const files = (options.files ?? projectStateFiles)(runtime);
    let last: Outcome = {ok: true, problems: [], reason: ''};
    const done = (problems: Problem[]): Outcome =>
        (last = {ok: problems.length === 0, problems, reason: describe(problems, locale)});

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

    return {
        save(target, kind, name) {
            const bad = named(name);
            if (bad.length) return done(bad);
            if (target.isStage) return done([{code: 'stage', path: '/'}]);
            const state = capture(target, {name});
            if (kind === 'file') {
                files.write(statePath(name), toYaml(state));
                return done([]);
            }
            const original = target.isOriginal ? target : target.sprite.clones[0] ?? target;
            const written = writeHat(runtime, name, state, original);
            if (!written.ok) return done(written.problems);
            refreshWorkspace(written.value);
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
    const api = createActorStateApi(vm, options);
    const text = messages(options.locale ?? 'en');
    const runtime = vm.runtime;
    const spriteOf = (value: unknown, util: Util): VmTarget | null =>
        String(value) === MYSELF ? util.target : runtime.getSpriteTargetByName(String(value)) ?? null;
    const kindOf = (value: unknown): Kind => (String(value) === 'hat' ? 'hat' : 'file');
    const missingSprite = (name: unknown) => void api.report([{code: 'no-sprite', path: '/', name: String(name)}]);

    class ActorStateExtension {
        getInfo() {
            const number = (defaultValue: number) => ({type: 'number', defaultValue});
            const string = (defaultValue: string) => ({type: 'string', defaultValue});
            const items = ITEMS.map(item => ({
                opcode: item.op, blockType: 'command', text: text[item.op as keyof typeof text] as string,
                arguments: {[item.arg]: item.kind === 'number' ? number(item.op === 'size' || item.op === 'volume' ? 100 :
                    item.op === 'direction' ? 90 : 0) :
                    item.kind === 'text' ? string('costume1') :
                        {type: 'string', menu: item.op, defaultValue: item.op === 'rotationStyle' ? 'all around' : 'true'}}
            }));
            const kind = {type: 'string', menu: 'kind', defaultValue: 'file'};
            return {
                id: EXTENSION_ID,
                name: text.category,
                color1: '#3f8f8a',
                color2: '#357a76',
                color3: '#2b6461',
                blocks: [
                    {opcode: 'save', blockType: 'command', text: text.save,
                        arguments: {SPRITE: {type: 'string', menu: 'sprites', defaultValue: MYSELF}, KIND: kind,
                            NAME: string('start')}},
                    {opcode: 'apply', blockType: 'command', text: text.apply,
                        arguments: {KIND: kind, NAME: string('start'),
                            SPRITE: {type: 'string', menu: 'sprites', defaultValue: MYSELF}}},
                    {opcode: 'exists', blockType: 'Boolean', text: text.exists, arguments: {KIND: kind, NAME: string('start')}},
                    {opcode: 'lastOk', blockType: 'Boolean', text: text.lastOk},
                    {opcode: 'lastError', blockType: 'reporter', text: text.lastError},
                    '---',
                    {opcode: 'state', blockType: 'hat', text: text.state, isEdgeActivated: false,
                        arguments: {NAME: string('start')}},
                    ...items,
                    {opcode: 'variable', blockType: 'command', text: text.variable,
                        arguments: {VARIABLE: string('my variable'), VALUE: string('0')}},
                    {opcode: 'list', blockType: 'command', text: text.list,
                        arguments: {LIST: string('my list'), ITEMS: string('[]')}}
                ],
                menus: {
                    sprites: {acceptReporters: true, items: 'spriteMenu'},
                    kind: {acceptReporters: false, items: [{text: text.file, value: 'file'}, {text: text.hat, value: 'hat'}]},
                    visible: {acceptReporters: false, items: [{text: text.shown, value: 'true'}, {text: text.hidden, value: 'false'}]},
                    draggable: {acceptReporters: false, items: [{text: text.yes, value: 'true'}, {text: text.no, value: 'false'}]},
                    rotationStyle: {acceptReporters: false, items: [{text: text.allAround, value: 'all around'},
                        {text: text.leftRight, value: 'left-right'}, {text: text.dontRotate, value: "don't rotate"}]}
                }
            };
        }

        spriteMenu() {
            const names = runtime.targets.filter(t => t.isOriginal && !t.isStage).map(t => t.getName());
            return [{text: text.myself, value: MYSELF}, ...names.map(name => ({text: name, value: name}))];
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
    }
    for (const item of [...ITEMS.map(i => i.op), 'variable', 'list']) {
        (ActorStateExtension.prototype as unknown as Record<string, () => void>)[item] = () => {};
    }
    vm.extensionManager.addBuiltinExtension(EXTENSION_ID, ActorStateExtension);
    return api;
}

export {HAT_OPCODE};
