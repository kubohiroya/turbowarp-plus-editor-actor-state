/** JSON Schema (2020-12) of one actor's state. `scripts/write-schema.mjs` writes it to `schema/actor-state.schema.json`. */
export const ACTOR_STATE_SCHEMA_ID = 'https://kubohiroya.github.io/turbowarp-plus/schemas/actor-state/v1.json';

const value = {type: ['number', 'string', 'boolean']};

export const actorStateSchema = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: ACTOR_STATE_SCHEMA_ID,
    title: 'Actor state',
    description: 'The state of one sprite (actor). A value that is left out is not changed when the state is applied.',
    type: 'object',
    required: ['kind', 'version'],
    additionalProperties: false,
    properties: {
        kind: {type: 'string', const: 'actor-state'},
        version: {type: 'integer', const: 1},
        name: {type: 'string', description: 'The name of the document.'},
        description: {type: 'string'},
        from: {type: 'string', description: 'The sprite the state was taken from.'},
        x: {type: 'number'},
        y: {type: 'number'},
        direction: {type: 'number'},
        size: {type: 'number', minimum: 0},
        visible: {type: 'boolean'},
        draggable: {type: 'boolean'},
        rotationStyle: {type: 'string', enum: ['all around', 'left-right', "don't rotate"]},
        costume: {type: 'string', minLength: 1, description: 'A costume name.'},
        volume: {type: 'number', minimum: 0, maximum: 100},
        layer: {
            description: 'Where the sprite is among the other sprites: in front of all, behind all, or just above or ' +
                'just below another sprite, by name. A layer number is not used, since it means a different place ' +
                'in a project with a different number of sprites.',
            oneOf: [
                {type: 'string', enum: ['front', 'back']},
                {type: 'object', required: ['above'], additionalProperties: false,
                    properties: {above: {type: 'string', minLength: 1}}},
                {type: 'object', required: ['below'], additionalProperties: false,
                    properties: {below: {type: 'string', minLength: 1}}}
            ]
        },
        variables: {
            type: 'object', description: "The sprite's own variables, by name.",
            additionalProperties: value
        },
        lists: {
            type: 'object', description: "The sprite's own lists, by name.",
            additionalProperties: {type: 'array', items: value}
        }
    }
} as const;
