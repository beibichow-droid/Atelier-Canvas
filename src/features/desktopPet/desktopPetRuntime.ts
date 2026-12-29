import {
    actionById,
    lookCell,
    lookIndexFromVector,
    type StandardActionId,
} from './desktopPetFormat';

export type PetMood = 'idle' | 'generating' | 'waiting' | 'success' | 'failed' | 'thinking';
export type DragDir = 'left' | 'right' | 'none';
export type TransientAction = 'waving' | 'jumping' | null;
export const IDLE_FIDGET_ACTIONS: StandardActionId[] = ['idle', 'waving', 'jumping', 'waiting', 'review'];
const IDLE_FIDGET_WEIGHTS = [4, 2, 2, 2, 1] as const;
export const BUSY_FIDGET_ACTIONS: StandardActionId[] = ['running', 'waiting', 'waving', 'jumping', 'review'];
const BUSY_FIDGET_WEIGHTS = [3, 3, 2, 2, 1] as const;
export const IDLE_REST_MIN_MS = 1600;
export const IDLE_REST_MAX_MS = 8000;
export const IDLE_HOVER_REST_MIN_MS = 280;
export const IDLE_HOVER_REST_MAX_MS = 1400;
export const BUSY_REST_MIN_MS = 900;
export const BUSY_REST_MAX_MS = 2800;

export type IdleRestKind = 'idle' | 'hover' | 'busy';

export function nextIdleRestMs(rng: () => number = Math.random, kind: IdleRestKind = 'idle'): number {
    const min = kind === 'hover' ? IDLE_HOVER_REST_MIN_MS : kind === 'busy' ? BUSY_REST_MIN_MS : IDLE_REST_MIN_MS;
    const max = kind === 'hover' ? IDLE_HOVER_REST_MAX_MS : kind === 'busy' ? BUSY_REST_MAX_MS : IDLE_REST_MAX_MS;
    return min + rng() * (max - min);
}

function pickWeightedAction(
    actions: readonly StandardActionId[],
    weights: readonly number[],
    prev: StandardActionId | null,
    rng: () => number,
): StandardActionId {
    const entries = actions
        .map((id, index) => ({ id, weight: weights[index] }))
        .filter((entry) => entry.id !== prev);
    const pool = entries.length ? entries : actions.map((id, index) => ({ id, weight: weights[index] }));
    const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = rng() * total;
    for (const entry of pool) {
        roll -= entry.weight;
        if (roll <= 0) return entry.id;
    }
    return pool[pool.length - 1].id;
}

export function nextIdleFidgetAction(prev: StandardActionId | null = null, rng: () => number = Math.random): StandardActionId {
    return pickWeightedAction(IDLE_FIDGET_ACTIONS, IDLE_FIDGET_WEIGHTS, prev, rng);
}

export function nextBusyFidgetAction(prev: StandardActionId | null = null, rng: () => number = Math.random): StandardActionId {
    return pickWeightedAction(BUSY_FIDGET_ACTIONS, BUSY_FIDGET_WEIGHTS, prev, rng);
}

export type PetPresentation = {
    action: StandardActionId | 'look';
    row: number;
    col: number;
    frames: number;
    fps: number;
    loop: boolean;
    lookIndex?: number;
};

export const DRAG_THRESHOLD = 4;
export const DIR_DEADZONE = 10;
export const LOOK_DEADZONE = 36;
export const PLAYER_MAX_DT_MS = 250;
export const PLAYER_MAX_STEPS = 8;

export function dragDirectionOf(dx: number, dy: number): DragDir {
    if (Math.abs(dx) < DIR_DEADZONE && Math.abs(dy) < DIR_DEADZONE) return 'none';
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
    return 'none';
}

export function resolvePetPresentation(input: {
    mood: PetMood;
    dragging: boolean;
    dragDir: DragDir;
    lookIndex: number | null;
    transient: TransientAction;
    hasLookRows: boolean;
    idleAction?: StandardActionId | null;
}): PetPresentation {
    if (input.dragging && input.dragDir === 'left') return fromAction('running-left', true);
    if (input.dragging && input.dragDir === 'right') return fromAction('running-right', true);
    if (input.dragging) return fromAction('running', true);
    if (input.transient === 'jumping') return fromAction('jumping', false);
    if (input.transient === 'waving') return fromAction('waving', false);
    if (input.mood === 'thinking' || input.mood === 'generating' || input.mood === 'waiting') {
        if (input.idleAction) return fromAction(input.idleAction, false);
        return fromAction(input.mood === 'waiting' ? 'waiting' : 'idle', false);
    }
    if (input.mood === 'failed') return fromAction('failed', true);
    if (input.mood === 'success') return fromAction('waving', false);
    if (input.mood === 'idle' && input.idleAction) return fromAction(input.idleAction, false);
    if (input.hasLookRows && input.lookIndex != null) {
        const cell = lookCell(input.lookIndex);
        return {
            action: 'look',
            row: cell.row,
            col: cell.col,
            frames: 1,
            fps: 1,
            loop: false,
            lookIndex: input.lookIndex,
        };
    }
    return fromAction('idle', true);
}

function fromAction(id: StandardActionId, loop: boolean): PetPresentation {
    const action = actionById(id);
    return {
        action: id,
        row: action.row,
        col: 0,
        frames: action.frames,
        fps: action.fps,
        loop,
    };
}

export function advanceFrame(frame: number, frames: number, loop: boolean): { frame: number; done: boolean } {
    const max = Math.max(1, frames);
    if (loop) return { frame: (frame + 1) % max, done: false };
    if (frame + 1 >= max) return { frame: max - 1, done: true };
    return { frame: frame + 1, done: false };
}

export function lookIndexToward(petCenterX: number, petCenterY: number, pointerX: number, pointerY: number): number | null {
    return lookIndexFromVector(pointerX - petCenterX, pointerY - petCenterY, LOOK_DEADZONE);
}

export function clampPetPos(
    x: number,
    y: number,
    width: number,
    height: number,
    viewportW: number,
    viewportH: number,
    inset = 8,
): { x: number; y: number } {
    return {
        x: Math.min(Math.max(inset, x), Math.max(inset, viewportW - width - inset)),
        y: Math.min(Math.max(inset, y), Math.max(inset, viewportH - height - inset)),
    };
}

export function defaultPetPos(width: number, height: number, viewportW: number, viewportH: number, rightReserve = 88): { x: number; y: number } {
    return clampPetPos(viewportW - width - rightReserve, viewportH - height - 88, width, height, viewportW, viewportH);
}

/** 输入栏优先跟在宠物下方，贴底时翻到上方；宠物本身不为输入栏预留边界。 */
export function petComposerTop(y: number, height: number, viewportHeight: number): number {
    const below = y + height + 8;
    return below + 44 <= viewportHeight ? below : Math.max(8, y - 48);
}

export function petDisplaySize(size: 'small' | 'medium' | 'large', cellW: number, cellH: number): { width: number; height: number; scale: number } {
    const height = size === 'small' ? 72 : size === 'large' ? 128 : 96;
    const scale = height / cellH;
    return { width: cellW * scale, height, scale };
}

export function bubbleTextFor(mood: PetMood): string | null {
    if (mood === 'thinking') return '正在想…';
    if (mood === 'generating') return '正在出图…';
    if (mood === 'waiting') return '等你批准一下';
    if (mood === 'failed') return '这次没过';
    if (mood === 'success') return '做好了';
    return null;
}
