import {EXTENSION_ID} from './hat.ts';
import type {VmRuntime} from './vm-types.ts';

/** Where state documents are kept as YAML files. Paths are relative to the project folder. */
export type StateFiles = {
    read(path: string): string | null;
    write(path: string, text: string): void;
};

export const STATE_DIRECTORY = 'actor-states';

/** A document name is a file name: not empty, no path separators, no leading dot, at most 100 characters. */
export const validName = (name: string) =>
    name.length > 0 && name.length <= 100 && !/[/\\:*?"<>|\u0000-\u001f]/.test(name) && !name.startsWith('.') &&
    name.trim() === name;

export const statePath = (name: string) => `${STATE_DIRECTORY}/${name}.yml`;

type Storage = {files?: Record<string, string>};

/**
 * Keeps the files in the project itself, in the extension's storage, so that they are saved in
 * the SB3 and the player can read them. A project folder holds the same files under `actor-states/`.
 */
export function projectStateFiles(runtime: VmRuntime): StateFiles {
    const storage = (): Storage => {
        const current = runtime.extensionStorage[EXTENSION_ID];
        if (current && typeof current === 'object') return current as Storage;
        return (runtime.extensionStorage[EXTENSION_ID] = {}) as Storage;
    };
    return {
        read: path => {
            const text = storage().files?.[path];
            return typeof text === 'string' ? text : null;
        },
        write: (path, text) => {
            const store = storage();
            store.files = {...store.files, [path]: text};
            runtime.emitProjectChanged();
        }
    };
}

/** The files a project keeps, by path, for a host that writes them into a project folder. */
export function listStateFiles(runtime: VmRuntime): Record<string, string> {
    const current = runtime.extensionStorage[EXTENSION_ID] as Storage | undefined;
    return {...current?.files};
}
