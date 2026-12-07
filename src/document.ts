import {Ajv2020} from 'ajv/dist/2020.js';
import {parse as parseYaml, stringify} from 'yaml';
import {actorStateSchema} from './schema.ts';

export type ActorValue = number | string | boolean;
/** Where a sprite is among the others, relative to them rather than by a layer number. */
export type ActorLayer = 'front' | 'back' | {above: string} | {below: string};

/** One actor's state. Every value but `kind` and `version` may be left out; a left-out value is not changed. */
export type ActorState = {
    kind: 'actor-state';
    version: 1;
    name?: string;
    description?: string;
    from?: string;
    x?: number;
    y?: number;
    direction?: number;
    size?: number;
    visible?: boolean;
    draggable?: boolean;
    rotationStyle?: 'all around' | 'left-right' | "don't rotate";
    costume?: string;
    volume?: number;
    layer?: ActorLayer;
    variables?: Record<string, ActorValue>;
    lists?: Record<string, ActorValue[]>;
};

/**
 * Why a document cannot be read or applied. `path` is a JSON Pointer into the document;
 * `name` is the sprite, costume, variable, list or document the problem is about.
 */
export type Problem = {code: ProblemCode; path: string; name?: string; detail?: string};
export type ProblemCode = 'yaml' | 'schema' | 'not-found' | 'invalid-name' | 'no-sprite' | 'stage' |
    'costume' | 'variable' | 'list' | 'layer' | 'duplicate-hat' | 'hat-item' | 'hat-value';

export type Result<T> = {ok: true; value: T} | {ok: false; problems: Problem[]};

const ajv = new Ajv2020({strict: true, allowUnionTypes: true, allErrors: true});
const validator = ajv.compile(actorStateSchema);

/** Checks a value against the schema. */
export function validate(value: unknown): Result<ActorState> {
    if (validator(value)) return {ok: true, value: value as ActorState};
    return {ok: false, problems: (validator.errors ?? []).map(error => ({
        code: 'schema' as const, path: error.instancePath || '/',
        detail: [error.message, error.params && 'additionalProperty' in error.params ?
            String(error.params.additionalProperty) : ''].filter(Boolean).join(': ')
    }))};
}

/** Reads a YAML (1.2) document and checks it against the schema. */
export function parse(text: string): Result<ActorState> {
    let value: unknown;
    try {
        value = parseYaml(text);
    } catch (error) {
        return {ok: false, problems: [{code: 'yaml', path: '/', detail: (error as Error).message}]};
    }
    return validate(value);
}

/**
 * Writes a document as YAML. Strings that YAML 1.1 reads as booleans, such as `y`, `on` and `no`,
 * are quoted, so that a reader of either version gets the same values.
 */
export function toYaml(state: ActorState): string {
    return stringify(state, {version: '1.1'});
}
