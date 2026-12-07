/** The parts of Scratch VM that this package uses. */

export type VmVariable = {id: string; name: string; type: string; value: unknown; _monitorUpToDate?: boolean};

export type VmBlock = {
    id: string; opcode: string; parent: string | null; next: string | null;
    topLevel: boolean; shadow: boolean; x?: number; y?: number;
    inputs: Record<string, {name: string; block: string | null; shadow: string | null}>;
    fields: Record<string, {name: string; value: string; id?: string}>;
    mutation?: unknown;
};

export type VmBlocks = {
    _blocks: Record<string, VmBlock>;
    getBlock(id: string): VmBlock | undefined;
    getScripts(): string[];
    createBlock(block: VmBlock): void;
    blockToXML(id: string, comments: Record<string, unknown>): string;
    deleteBlock(id: string): void;
    resetCache(): void;
};

export type VmTarget = {
    id: string; isStage: boolean; isOriginal: boolean;
    x: number; y: number; direction: number; size: number; visible: boolean; draggable: boolean;
    rotationStyle: string; currentCostume: number; volume: number;
    variables: Record<string, VmVariable>;
    blocks: VmBlocks;
    sprite: {name: string; clones: VmTarget[]};
    runtime: VmRuntime;
    getName(): string;
    getCostumes(): {name: string}[];
    setXY(x: number, y: number, force?: boolean): void;
    setDirection(direction: number): void;
    setSize(size: number): void;
    setVisible(visible: boolean): void;
    setDraggable(draggable: boolean): void;
    setRotationStyle(style: string): void;
    setCostume(index: number): void;
    /** The renderer's order of the sprite's drawable, or null without a renderer. */
    getLayerOrder(): number | null;
    goToFront(): void;
    goToBack(): void;
    goForwardLayers(layers: number): void;
    goBackwardLayers(layers: number): void;
};

export type VmRuntime = {
    targets: VmTarget[];
    extensionStorage: Record<string, unknown>;
    getSpriteTargetByName(name: string): VmTarget | undefined;
    getEditingTarget(): VmTarget | null;
    requestTargetsUpdate(target: VmTarget): void;
    emitProjectChanged(): void;
    ext_scratch3_sound?: {_syncEffectsForTarget?(target: VmTarget): void};
};

export type Vm = {
    runtime: VmRuntime;
    extensionManager: {
        addBuiltinExtension(id: string, extension: new (runtime: VmRuntime) => unknown): void;
        isExtensionLoaded(id: string): boolean;
        loadExtensionIdSync(id: string): void;
        loadExtensionURL(id: string): Promise<unknown>;
        refreshBlocks?(id?: string): Promise<unknown>;
    };
    emitWorkspaceUpdate(): void;
};
