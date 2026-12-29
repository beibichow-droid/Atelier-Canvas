import { useSyncExternalStore } from 'react';

/** 空白处左键拖动。当前画布是平移，经典方案是框选。 */
export type CanvasBlankDrag = 'pan' | 'marquee';
/** 滚轮主行为。当前画布是缩放，经典方案是平移。 */
export type CanvasWheelAction = 'zoom' | 'pan';
/** 右键拖动。轻点仍走原来的右键。 */
export type CanvasRightDrag = 'menu' | 'pan';
/** 按住空格时左键改为平移。开启后空格不再切换选中视频的播放。 */
export type CanvasSpaceHand = 'off' | 'pan';
export type CanvasInteractionPreset = 'atelier' | 'jimeng' | 'custom';

export interface CanvasInteractionBindings {
    preset: CanvasInteractionPreset;
    blankDrag: CanvasBlankDrag;
    /** 空白左键是平移时，Ctrl/⌘ + 拖动改为框选。 */
    modifierMarquee: boolean;
    wheel: CanvasWheelAction;
    /** 滚轮是平移时，Ctrl/⌘ + 滚轮改为缩放。 */
    ctrlWheelZoom: boolean;
    /** 滚轮是平移时，非 Mac 的 Shift + 滚轮改为横向。 */
    shiftWheelPanX: boolean;
    rightDrag: CanvasRightDrag;
    spaceHand: CanvasSpaceHand;
}

const ATELIER_FIELDS = {
    blankDrag: 'pan',
    modifierMarquee: true,
    wheel: 'zoom',
    ctrlWheelZoom: false,
    shiftWheelPanX: false,
    rightDrag: 'menu',
    spaceHand: 'off',
} as const satisfies Omit<CanvasInteractionBindings, 'preset'>;

const JIMENG_FIELDS = {
    blankDrag: 'marquee',
    modifierMarquee: false,
    wheel: 'pan',
    ctrlWheelZoom: true,
    shiftWheelPanX: true,
    rightDrag: 'pan',
    spaceHand: 'pan',
} as const satisfies Omit<CanvasInteractionBindings, 'preset'>;

export const ATELIER_BINDINGS: CanvasInteractionBindings = { preset: 'atelier', ...ATELIER_FIELDS };
export const JIMENG_BINDINGS: CanvasInteractionBindings = { preset: 'jimeng', ...JIMENG_FIELDS };

const STORAGE_KEY = 'qiaodoumayi_canvas_interaction';

function sameFields(a: Omit<CanvasInteractionBindings, 'preset'>, b: Omit<CanvasInteractionBindings, 'preset'>): boolean {
    return (Object.keys(ATELIER_FIELDS) as (keyof typeof ATELIER_FIELDS)[]).every((key) => a[key] === b[key]);
}

export function bindingsForPreset(preset: 'atelier' | 'jimeng'): CanvasInteractionBindings {
    return preset === 'jimeng' ? JIMENG_BINDINGS : ATELIER_BINDINGS;
}

export function applyInteractionPreset(
    current: CanvasInteractionBindings,
    preset: CanvasInteractionPreset,
): CanvasInteractionBindings {
    if (preset === 'atelier' || preset === 'jimeng') return bindingsForPreset(preset);
    return { ...current, preset: 'custom' };
}

export function patchInteractionBinding<K extends keyof Omit<CanvasInteractionBindings, 'preset'>>(
    current: CanvasInteractionBindings,
    key: K,
    value: CanvasInteractionBindings[K],
): CanvasInteractionBindings {
    const next = { ...current, [key]: value };
    const { preset: _preset, ...fields } = next;
    const preset: CanvasInteractionPreset = sameFields(fields, ATELIER_FIELDS)
        ? 'atelier'
        : sameFields(fields, JIMENG_FIELDS)
            ? 'jimeng'
            : 'custom';
    return { ...next, preset };
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
    return allowed.includes(value as T) ? (value as T) : fallback;
}

export function normalizeCanvasInteraction(raw: unknown): CanvasInteractionBindings {
    if (!raw || typeof raw !== 'object') return ATELIER_BINDINGS;
    const source = raw as Partial<CanvasInteractionBindings>;
    if (source.preset === 'atelier') return ATELIER_BINDINGS;
    if (source.preset === 'jimeng') return JIMENG_BINDINGS;
    if (source.preset !== 'custom') return ATELIER_BINDINGS;
    return {
        preset: 'custom',
        blankDrag: pick(source.blankDrag, ['pan', 'marquee'] as const, 'pan'),
        modifierMarquee: source.modifierMarquee !== false,
        wheel: pick(source.wheel, ['zoom', 'pan'] as const, 'zoom'),
        ctrlWheelZoom: source.ctrlWheelZoom === true,
        shiftWheelPanX: source.shiftWheelPanX === true,
        rightDrag: pick(source.rightDrag, ['menu', 'pan'] as const, 'menu'),
        spaceHand: pick(source.spaceHand, ['off', 'pan'] as const, 'off'),
    };
}

export function canvasPlatformMac(): boolean {
    if (typeof navigator === 'undefined') return false;
    return /mac/i.test(navigator.platform || navigator.userAgent || '');
}

export function canvasModLabel(): string {
    return canvasPlatformMac() ? '⌘' : 'Ctrl';
}

/** 滚轮落到缩放还是平移。缩放锁定由调用方另判，这里不看。 */
export function canvasWheelGesture(
    bindings: CanvasInteractionBindings,
    event: {
        ctrlKey: boolean;
        metaKey: boolean;
        shiftKey: boolean;
        deltaX: number;
        deltaY: number;
        mac: boolean;
    },
): { mode: 'zoom' | 'pan'; deltaX: number; deltaY: number; zoomStep?: 'atelier' | 'classic' } {
    const ctrlZoom = bindings.ctrlWheelZoom && (event.ctrlKey || event.metaKey);
    const zoom = bindings.wheel === 'zoom' || ctrlZoom;
    if (zoom) {
        return {
            mode: 'zoom',
            deltaX: 0,
            deltaY: event.deltaY,
            zoomStep: ctrlZoom ? 'classic' : 'atelier',
        };
    }
    let deltaX = event.deltaX;
    let deltaY = event.deltaY;
    if (
        bindings.shiftWheelPanX &&
        event.shiftKey &&
        !event.mac &&
        Math.abs(event.deltaY) >= Math.abs(event.deltaX)
    ) {
        deltaX = event.deltaY;
        deltaY = 0;
    }
    return { mode: 'pan', deltaX, deltaY };
}

export function gestureKeyLabels(bindings: CanvasInteractionBindings, mod: string): Record<string, string> {
    const pan = ['中键'];
    if (bindings.blankDrag === 'pan') pan.unshift('左键空白');
    if (bindings.rightDrag === 'pan') pan.push('右键拖动');
    if (bindings.spaceHand === 'pan') pan.push('空格+左键');
    const zoom = bindings.wheel === 'zoom'
        ? '滚轮 / 双指捏合'
        : bindings.ctrlWheelZoom
            ? `${mod}+滚轮 / 双指捏合`
            : '双指捏合';
    const marquee = bindings.blankDrag === 'marquee'
        ? '左键拖空白'
        : bindings.modifierMarquee
            ? `${mod}+拖动`
            : '';
    return {
        拖动画布: pan.join(' / '),
        缩放: zoom,
        创建节点: '双击画布',
        框选: marquee,
    };
}

export function emptyCanvasGestureHints(
    bindings: CanvasInteractionBindings,
    mod: string,
): { label: string; keys: string }[] {
    const keys = gestureKeyLabels(bindings, mod);
    const hints = [
        { label: '拖动画布', keys: keys['拖动画布'] },
        { label: '缩放', keys: keys['缩放'] },
        { label: '创建节点', keys: keys['创建节点'] },
    ];
    if (bindings.blankDrag === 'marquee') hints.push({ label: '框选', keys: keys['框选'] });
    return hints.filter((item) => item.keys);
}

const SLOT = '__qiaodoumayiCanvasInteraction';

type InteractionBox = {
    current: CanvasInteractionBindings;
    raw: string | null;
    listeners: Set<() => void>;
};

function readRaw(): string | null {
    try {
        if (typeof localStorage === 'undefined') return null;
        return localStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

function parseRaw(raw: string | null): CanvasInteractionBindings {
    if (!raw) return ATELIER_BINDINGS;
    try {
        return normalizeCanvasInteraction(JSON.parse(raw));
    } catch {
        return ATELIER_BINDINGS;
    }
}

function interactionBox(): InteractionBox {
    const host = globalThis as typeof globalThis & { [SLOT]?: InteractionBox };
    if (!host[SLOT]) {
        const raw = readRaw();
        host[SLOT] = { current: parseRaw(raw), raw, listeners: new Set() };
    }
    return host[SLOT];
}

export function getCanvasInteractionBindings(): CanvasInteractionBindings {
    const state = interactionBox();
    const raw = readRaw();
    if (raw != null && raw !== state.raw) {
        state.raw = raw;
        state.current = parseRaw(raw);
    }
    return state.current;
}

export function setCanvasInteractionBindings(next: CanvasInteractionBindings): void {
    const state = interactionBox();
    const raw = JSON.stringify(next);
    state.current = next;
    state.raw = raw;
    try {
        localStorage.setItem(STORAGE_KEY, raw);
    } catch { /* 写不进去时，这一会话里的内存配置仍然生效。 */ }
    state.listeners.forEach((listener) => listener());
}

export function useCanvasInteractionBindings(): CanvasInteractionBindings {
    return useSyncExternalStore(
        (listener) => {
            const listeners = interactionBox().listeners;
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        getCanvasInteractionBindings,
        () => ATELIER_BINDINGS,
    );
}
