/**
 * 「流光」生成动画的配色。每套两种光色 + 一个底色；种子只决定运动，不决定颜色。
 * 浅色一组沿用 motif generation-overlay 原版：两团柔光 + 微带色相的近白底；
 * 深色一组是最早那版暗底蓝紫的做法。
 */
import { useSyncExternalStore } from 'react';

export type FlowPaletteTone = 'light' | 'dark';

export interface FlowGenerationPalette {
    id: string;
    label: string;
    tone: FlowPaletteTone;
    /** 第一层光（主色） */
    a: string;
    /** 第二层光（副色） */
    b: string;
    /** 底色 */
    base: string;
}

export const FLOW_GENERATION_PALETTES: ReadonlyArray<FlowGenerationPalette> = [
    // 晴空即原版：oklch(0.81 0.12 252) / oklch(0.78 0.08 280)
    { id: 'original', label: '晴空', tone: 'light', a: 'oklch(0.81 0.12 252)', b: 'oklch(0.78 0.08 280)', base: '#f2f2f4' },
    { id: 'mint', label: '薄荷', tone: 'light', a: 'oklch(0.83 0.12 165)', b: 'oklch(0.82 0.09 205)', base: '#eff4f2' },
    { id: 'peach', label: '蜜桃', tone: 'light', a: 'oklch(0.82 0.11 45)', b: 'oklch(0.80 0.10 10)', base: '#f6f0ee' },
    { id: 'lemon', label: '柠檬', tone: 'light', a: 'oklch(0.88 0.15 100)', b: 'oklch(0.82 0.10 190)', base: '#f2f3ec' },
    { id: 'sakura', label: '樱花', tone: 'light', a: 'oklch(0.82 0.10 350)', b: 'oklch(0.79 0.09 300)', base: '#f5eff3' },
    { id: 'sunset', label: '晚霞', tone: 'light', a: 'oklch(0.85 0.11 70)', b: 'oklch(0.78 0.10 330)', base: '#f6f1ee' },
    { id: 'grape', label: '青提', tone: 'light', a: 'oklch(0.86 0.13 130)', b: 'oklch(0.80 0.08 240)', base: '#f0f3ee' },
    // 深色：极光是最早那版暗底蓝紫
    { id: 'aurora', label: '极光', tone: 'dark', a: 'rgba(79,140,255,0.62)', b: 'rgba(150,98,255,0.58)', base: '#16151a' },
    { id: 'starry', label: '星夜', tone: 'dark', a: 'rgba(110,120,255,0.55)', b: 'rgba(70,190,230,0.45)', base: '#10121c' },
    { id: 'lavender', label: '薰衣草', tone: 'dark', a: 'rgba(176,130,255,0.55)', b: 'rgba(240,140,210,0.42)', base: '#17131d' },
    { id: 'lake', label: '湖光', tone: 'dark', a: 'rgba(60,200,180,0.48)', b: 'rgba(80,140,255,0.50)', base: '#0e1518' },
    { id: 'firefly', label: '萤火', tone: 'dark', a: 'rgba(190,230,110,0.40)', b: 'rgba(70,180,150,0.46)', base: '#10150f' },
    { id: 'ember', label: '暖炉', tone: 'dark', a: 'rgba(255,170,110,0.48)', b: 'rgba(230,110,150,0.44)', base: '#19120f' },
];

const STORAGE_KEY = 'qiaodoumayi_flow_generation_palette';
const DEFAULT_ID = 'original';

function findPalette(id: string | null | undefined): FlowGenerationPalette {
    return FLOW_GENERATION_PALETTES.find((p) => p.id === id) ?? FLOW_GENERATION_PALETTES[0];
}

function readStored(): string {
    try {
        return findPalette(localStorage.getItem(STORAGE_KEY) || DEFAULT_ID).id;
    } catch {
        return DEFAULT_ID;
    }
}

let paletteId = readStored();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};
const getPaletteId = () => paletteId;

export function setFlowGenerationPalette(id: string): void {
    const next = findPalette(id).id;
    if (next === paletteId) return;
    paletteId = next;
    try {
        localStorage.setItem(STORAGE_KEY, next);
    } catch {
        /* 无存储时只在本次会话生效 */
    }
    listeners.forEach((listener) => listener());
}

export function useFlowGenerationPaletteId(): string {
    return useSyncExternalStore(subscribe, getPaletteId, getPaletteId);
}

export function useFlowGenerationPalette(): FlowGenerationPalette {
    return findPalette(useFlowGenerationPaletteId());
}
