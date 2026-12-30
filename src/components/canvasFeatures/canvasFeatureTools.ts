import { useSyncExternalStore } from 'react';
import { openSettingsPanel } from '../../utils/settingsStorageModalStore';

export const CANVAS_TOOL_NAV_ITEMS = [
    { id: 'platform', label: '平台令牌' },
    { id: 'media', label: '图床' },
    { id: 'pet', label: '桌宠' },
    { id: 'jimeng', label: '即梦' },
    { id: 'codex', label: 'Codex' },
    { id: 'openai', label: 'OpenAI' },
    { id: 'google', label: 'Google' },
    { id: 'superRes', label: '超清' },
    { id: 'cache', label: '清理缓存' },
] as const;

export type CanvasToolNavId = (typeof CANVAS_TOOL_NAV_ITEMS)[number]['id'];

export const CANVAS_TOOL_PAGE_TITLES: Record<CanvasToolNavId, string> = {
    platform: '平台 API 令牌',
    media: '图床 / 媒体存储',
    pet: '麻衣桌宠',
    jimeng: '即梦画布 CLI',
    codex: 'Codex 生图与 Chat',
    openai: 'OpenAI API 额度',
    google: 'Google API 额度',
    superRes: '即梦智能超清',
    cache: '清理缓存',
};

export function isCanvasToolNavId(id: string): id is CanvasToolNavId {
    return CANVAS_TOOL_NAV_ITEMS.some((item) => item.id === id);
}

export function visibleCanvasToolNavItems() {
    return [...CANVAS_TOOL_NAV_ITEMS];
}

let page = 'connection';
const pageListeners = new Set<() => void>();

export function getCanvasFeaturePage(): string {
    return page;
}

export function setCanvasFeaturePage(next: string): void {
    if (next === page) return;
    page = next;
    pageListeners.forEach((listener) => listener());
}

export function useCanvasFeaturePage(): string {
    return useSyncExternalStore(
        (listener) => {
            pageListeners.add(listener);
            return () => pageListeners.delete(listener);
        },
        getCanvasFeaturePage,
        () => 'connection',
    );
}

export function openCanvasFeatureSettings(next: CanvasToolNavId): void {
    setCanvasFeaturePage(next);
    openSettingsPanel('Canvas');
}

export function openCanvasFeaturePage(pageId: string): void {
    setCanvasFeaturePage(pageId);
    openSettingsPanel('Canvas');
}

let host: HTMLDivElement | null = null;
const hostListeners = new Set<() => void>();

export function setCanvasToolContentHost(next: HTMLDivElement | null) {
    host = next;
    hostListeners.forEach((listener) => listener());
}

export function useCanvasToolContentHost(): HTMLDivElement | null {
    return useSyncExternalStore(
        (listener) => {
            hostListeners.add(listener);
            return () => hostListeners.delete(listener);
        },
        () => host,
        () => null,
    );
}
