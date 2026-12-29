import { createSurface, rngFrom, type PatternEnvironment, type PatternField, type PatternGenerator, type PatternState } from './engine';
import { brushDiameter } from './engine/brush';

const keptInternal = new Set(['__hidden', '__cells', '__fills', '__seeded', '__seed', '__mode', '__imageRefs', '__transparent', '__background', '__selected', '__view', '__panel', '__exportScale', '__groups', '__pan', '__size', '__brushSize']);

export function patternSize(generator: PatternGenerator, state: PatternState) {
    const saved = state.__size;
    if (!saved || ![saved.width, saved.height].every(value => Number.isFinite(value) && value >= 64 && value <= 4096)) return generator.meta.designSize;
    return { width: Math.round(saved.width), height: Math.round(saved.height) };
}

export function sizeForRatio(size: { width: number; height: number }, ratio: string) {
    const [width, height] = ratio.split(':').map(Number), edge = Math.max(size.width, size.height);
    return { width: Math.max(64, Math.round(edge * width / Math.max(width, height))), height: Math.max(64, Math.round(edge * height / Math.max(width, height))) };
}

export function patternExportScales(size: { width: number; height: number }) {
    return [1, 2, 3].filter(scale => Math.max(size.width, size.height) * scale <= 8192 && size.width * size.height * scale * scale <= 36_000_000);
}

export function serializePattern(state: PatternState): string {
    return JSON.stringify(state, (key, value) => {
        if (key.startsWith('__') && !keptInternal.has(key)) return undefined;
        if (typeof value === 'function') return undefined;
        if (typeof value === 'string' && /^(data:image\/|blob:)/.test(value)) return undefined;
        if (value instanceof Map) return { $patternMap: [...value] };
        if (value instanceof Set) return { $patternSet: [...value] };
        return value;
    });
}

export function restorePattern(generator: PatternGenerator, json?: string | null): PatternState {
    let saved: PatternState = {};
    try {
        const value = JSON.parse(json || '{}', (_key, item) => {
            if (item && Array.isArray(item.$patternMap)) return new Map(item.$patternMap);
            if (item && Array.isArray(item.$patternSet)) return new Set(item.$patternSet);
            return item;
        });
        if (value && typeof value === 'object' && !Array.isArray(value)) saved = value;
    } catch { /* A damaged draft must not prevent opening a tool. */ }
    const state = { ...generator.defaults(), ...saved };
    for (const field of generator.groups.flatMap(group => group.fields)) {
        if (!field.key || !(field.key in state)) continue;
        if (field.type === 'range' || field.type === 'number') {
            const value = Number(state[field.key]);
            state[field.key] = Number.isFinite(value) ? Math.min((field.max ?? Infinity) - (field._oneBased ? 1 : 0), Math.max((field.min ?? -Infinity) - (field._oneBased ? 1 : 0), value)) : generator.defaults()[field.key];
        }
    }
    generator.init?.(state);
    for (const key of keptInternal) if (key in saved) state[key] = saved[key];
    state.__transparent ??= state.transparentBg ?? state.transparent ?? true;
    state.__brushSize = brushDiameter(state);
    state.__background ??= state.bgColor && state.bgColor !== 'transparent' ? state.bgColor : state.background || generator.meta.background || '#ffffff';
    state.__size = patternSize(generator, state);
    state.__exportScale = patternExportScales(state.__size).includes(state.__exportScale) ? state.__exportScale : 1;
    if (state.__view && ![state.__view.x, state.__view.y, state.__view.zoom].every(Number.isFinite)) delete state.__view;
    if (state.__view) state.__view.zoom = Math.min(10, Math.max(.1, state.__view.zoom));
    return state;
}

export function patternEnvironment(generator: PatternGenerator, state: PatternState): PatternEnvironment {
    const { width, height } = patternSize(generator, state);
    const sequences = new Map<string, () => number>();
    return { width, height, cx: width / 2, cy: height / 2, pointer: null, mode: state.__mode || generator.defaultMode || 'select',
        rand: (key = 'default') => {
            if (!sequences.has(key)) sequences.set(key, rngFrom(`${generator.meta.id}:${key}`));
            return sequences.get(key)!();
        } };
}

export function renderPattern(generator: PatternGenerator, state: PatternState) {
    if ('transparentBg' in state) state.transparentBg = state.__transparent;
    if ('transparent' in state) state.transparent = state.__transparent;
    if ('bgColor' in state) state.bgColor = state.__background;
    if ('background' in state) state.background = state.__background;
    const background = state.__transparent ? null : state.__background;
    const surface = createSurface({ ...patternSize(generator, state), background });
    generator.render(surface, state, patternEnvironment(generator, state));
    return surface;
}

export function changePatternField(generator: PatternGenerator, state: PatternState, field: PatternField, value: unknown) {
    if (!field.key) return;
    if (field.type === 'range' || field.type === 'number') {
        const number = Number(value);
        if (!Number.isFinite(number)) return;
        value = Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, number)) - (field._oneBased ? 1 : 0);
    }
    if (generator.changeField) generator.changeField(state, field.key, value);
    else { state[field.key] = value; generator.recompute?.(state, field.key); }
}

export function patternAction(generator: PatternGenerator, state: PatternState, action: string) {
    if (action === 'restoreErased' && (state.__hidden instanceof Set || state.__hidden instanceof Map)) { state.__hidden.clear(); generator.onDragEnd?.(state); }
    else if (action === 'random' || action === 'randomize') generator.randomize?.(state);
    else generator.onAction?.(state, action);
}
