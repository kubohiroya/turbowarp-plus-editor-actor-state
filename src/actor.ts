import type {ActorState, ActorValue, Problem, Result} from './document.ts';
import type {VmTarget, VmVariable} from './vm-types.ts';

const own = (target: VmTarget, type: string): VmVariable[] =>
    Object.values(target.variables).filter(variable => variable.type === type);

const asValue = (value: unknown): ActorValue =>
    typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' ? value : String(value);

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
