# turbowarp-plus-editor-actor-state

[日本語](README.ja.md)

Writes the state of a sprite (an actor) to a document, and applies a document to the same sprite or to a compatible one, in TurboWarp Plus Editor. A document has two equivalent forms:

- **A YAML file**, `actor-states/<name>.yml`. It is kept in the extension's storage inside the project (SB3), so the player can read it too. The VM saves that storage only when a block of the extension is in the project, so saving to a file also places the hat `keep the actor state files in this project` in the stage, once. The hat never runs and is not in the palette; deleting it loses the files when the project is saved, unless another block of the extension is in the project.
- **A named hat**, `actor state [name]`, with item blocks such as `x [ ]`, `costume [ ]` and `variable [ ] = [ ]` under it. The hat never runs. In `variable [ ] = [ ]` the value reads as a number when it is one in its shortest form (`3`), as a boolean when it is `true` or `false`, and as the string inside double quotes when it is quoted (`"3"`); anything else is the text itself. Saving writes quotes only where the plain text would read back as another value. A list holds its items as JSON.

Both are checked against one JSON Schema, `schema/actor-state.schema.json`.

## Blocks

| Block | What it does |
|---|---|
| `save the state of [sprite] to [file/hat] [name]` | Overwrites the document with the state at the moment it runs, whether clicked in the palette or run by a script. A missing hat is made below that sprite's scripts. |
| `apply the state of [file/hat] [name] to [sprite]` | Reads, checks and applies the document. If anything does not fit, nothing changes. |
| `[file/hat] [name] exists?` | Whether the document is there and can be read. |
| `last state operation worked?`, `why the last state operation failed` | The outcome of the last save or apply. |
| `actor state [name]` and the item blocks | A document written as blocks. |

The layer is kept relative to the other sprites rather than as a number, since a number means a different place in a project with a different number of sprites: `front`, `back`, `{above: <sprite>}` or `{below: <sprite>}`. Saving writes `front` or `back` when nothing is in front of or behind the sprite, and otherwise `above` the sprite directly behind it.

A sprite is **compatible** with a document when it has the costume, and its own variables and lists, that the document names, and the sprite its `above` or `below` names exists. Global variables are not part of an actor's state.

## Use

```ts
import {registerActorStateExtension} from '@kubohiroya/turbowarp-plus-editor-actor-state';

const api = registerActorStateExtension(vm, {locale: 'en'});
vm.extensionManager.loadExtensionIdSync('twplusactorstate');
```

An editor whose language can change calls `attachActorStateExtension(vm, {getLocale, getBlockly})` each time it attaches to a workspace instead: it registers the extension once per VM, loads it into the palette, and remakes the blocks when the extension is loaded already. Registering again only replaces the options. With Scratch Blocks from `getBlockly`, a hat written into the workspace being shown becomes one change the editor can undo, instead of a reload that clears its undo history.

Pass `files` to keep the YAML files elsewhere, such as in the open project folder as well. `listStateFiles(runtime)` returns the files a project holds, for a host that writes them into a project folder.

## Project folders

In a project folder each document is the file `actor-states/<name>.yml`. sb3-toolchain unpacks and builds them, and `turbowarp-plus-editor-project-folder` opens, saves and watches them. The project keeps the files in path order, so a project passes through a folder unchanged.

## License

MPL-2.0
