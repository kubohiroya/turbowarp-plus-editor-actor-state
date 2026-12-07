import {writeFileSync} from 'node:fs';
import {actorStateSchema} from '../dist/schema.js';

writeFileSync(new URL('../schema/actor-state.schema.json', import.meta.url), `${JSON.stringify(actorStateSchema, null, 2)}\n`);
