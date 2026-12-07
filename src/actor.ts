import type {ActorLayer, ActorState, ActorValue, Problem, Result} from './document.ts';
import type {VmTarget, VmVariable} from './vm-types.ts';

const own = (target: VmTarget, type: string): VmVariable[] =>
    Object.values(target.variables).filter(variable => variable.type === type);

const asValue = (value: unknown): ActorValue =>
    typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' ? value : String(value);

/** The other sprites (originals, not clones), each with its layer, when there is a renderer. */
const others = (target: VmTarget) => target.runtime.targets
    .filter(other => other.isOriginal && !other.isStage && other.sprite !== target.sprite)
    .map(other => ({other, order: other.getLayerOrder()}))
    .filter((entry): entry is {other: VmTarget; order: number} => entry.order !== null);

/**
 * Where a sprite is among the others: `front` when none is in front of it, `back` when none is
 * behind it, or else just above the sprite directly behind it. Undefined without a renderer.
 */
export function layerOf(target: VmTarget): ActorLayer | undefined {
    const order = target.getLayerOrder();
    if (order === null) return undefined;
    const rest = others(target);
    if (!rest.some(entry => entry.order > order)) return 'front';
    const behind = rest.filter(entry => entry.order < order);
    if (!behind.length) return 'back';
    return {above: behind.reduce((a, b) => (b.order > a.order ? b : a)).other.getName()};
}

/** The sprite a relative layer names, when it is another original sprite. */
const layerSprite = (layer: ActorLayer, target: VmTarget): {name: string; sprite: VmTarget | null} | null => {
    if (typeof layer === 'string') return null;
    const name = 'above' in layer ? layer.above : layer.below;
    const sprite = target.runtime.getSpriteTargetByName(name) ?? null;
    return {name, sprite: sprite && sprite.sprite !== target.sprite ? sprite : null};
};

/**
 * Takes the state of a sprite: its position, look, volume and its own variables and lists.
 * Global variables and lists belong to the stage and are not part of an actor's state.
 */
export function capture(target: VmTarget, {name}: {name?: string} = {}): ActorState {
    const state: ActorState = {kind: 'actor-state', version: 1};
    if (name !== undefined) state.name = name;
    Object.assign(state, {
        from: target.getName(),
        x: target.x, y: target.y, direction: target.direction, size: target.size,
        visible: target.visible, draggable: target.draggable,
        rotationStyle: target.rotationStyle as ActorState['rotationStyle'],
        costume: target.getCostumes()[target.currentCostume]?.name,
        volume: target.volume
    });
    const layer = layerOf(target);
    if (layer !== undefined) state.layer = layer;
    const variables = own(target, '');
    if (variables.length) state.variables = Object.fromEntries(variables.map(v => [v.name, asValue(v.value)]));
    const lists = own(target, 'list');
    if (lists.length) {
        state.lists = Object.fromEntries(lists.map(l => [l.name, (l.value as unknown[]).map(asValue)]));
    }
    return state;
}

/**
 * Lists why a state cannot be applied to a sprite. A sprite is compatible with a state when it
 * has the costume, and its own variables and lists, that the state names.
 */
export function check(state: ActorState, target: VmTarget): Problem[] {
    if (target.isStage) return [{code: 'stage', path: '/'}];
    const problems: Problem[] = [];
    if (state.costume !== undefined && !target.getCostumes().some(costume => costume.name === state.costume)) {
        problems.push({code: 'costume', path: '/costume', name: state.costume});
    }
    const named = state.layer === undefined ? null : layerSprite(state.layer, target);
    if (named && !named.sprite) problems.push({code: 'layer', path: '/layer', name: named.name});
    for (const [key, type, code] of [['variables', '', 'variable'], ['lists', 'list', 'list']] as const) {
        const names = new Set(own(target, type).map(variable => variable.name));
        for (const name of Object.keys(state[key] ?? {})) {
            if (!names.has(name)) problems.push({code, path: `/${key}/${pointer(name)}`, name});
        }
    }
    return problems;
}

const pointer = (name: string) => name.replace(/~/g, '~0').replace(/\//g, '~1');

/** Applies a state to a sprite, or changes nothing when `check` finds a problem. */
export function apply(state: ActorState, target: VmTarget): Result<VmTarget> {
    const problems = check(state, target);
    if (problems.length) return {ok: false, problems};
    if (state.x !== undefined || state.y !== undefined) target.setXY(state.x ?? target.x, state.y ?? target.y, true);
    if (state.direction !== undefined) target.setDirection(state.direction);
    if (state.size !== undefined) target.setSize(state.size);
    if (state.visible !== undefined) target.setVisible(state.visible);
    if (state.draggable !== undefined) target.setDraggable(state.draggable);
    if (state.rotationStyle !== undefined) target.setRotationStyle(state.rotationStyle);
    if (state.costume !== undefined) {
        target.setCostume(target.getCostumes().findIndex(costume => costume.name === state.costume));
    }
    if (state.layer === 'front') target.goToFront();
    else if (state.layer === 'back') target.goToBack();
    else if (state.layer !== undefined) {
        const other = layerSprite(state.layer, target)!.sprite!;
        const from = target.getLayerOrder();
        const to = other.getLayerOrder();
        // Moved by the distance between the two, as "go forward/backward layers" does: the VM's own
        // "go behind" is for a new clone, which is always in front, and lands above a sprite behind it.
        if (from !== null && to !== null) {
            const steps = 'above' in state.layer ? (from < to ? to - from : to - from + 1) : (from < to ? to - from - 1 : to - from);
            if (steps > 0) target.goForwardLayers(steps);
            else if (steps < 0) target.goBackwardLayers(-steps);
        }
    }
    if (state.volume !== undefined) {
        target.volume = state.volume;
        // As the "set volume" block does, so that playing sounds follow the new volume.
        target.runtime.ext_scratch3_sound?._syncEffectsForTarget?.(target);
    }
    for (const [key, type] of [['variables', ''], ['lists', 'list']] as const) {
        const values: Record<string, unknown> = state[key] ?? {};
        for (const variable of own(target, type)) {
            if (!(variable.name in values)) continue;
            const value = values[variable.name];
            variable.value = Array.isArray(value) ? [...value] : value;
            if (type === 'list') variable._monitorUpToDate = false;
        }
    }
    target.runtime.requestTargetsUpdate(target);
    return {ok: true, value: target};
}
