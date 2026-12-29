import { useSyncExternalStore } from 'react';

/**
 * 生成历史侧栏展示样式：
 * - gallery：新版双列画廊（纯图主角、搜索默认折叠、悬停操作、单击底部查看详情）
 * - classic：旧版单列卡片（经典单列大图、常驻提示词、时间与模型信息）
 */
export type HistoryPanelStyle = 'gallery' | 'classic';

export const HISTORY_PANEL_STYLE_OPTIONS: ReadonlyArray<{
    id: HistoryPanelStyle;
    label: string;
    description: string;
}> = [
    {
        id: 'gallery',
        label: '新版画廊',
        description: '双列极简纯图画廊，搜索默认折叠，单击底部查看详情',
    },
    {
        id: 'classic',
        label: '旧版卡片',
        description: '经典单列大图卡片，下方常驻提示词、时间与模型信息',
    },
];

const STORAGE_KEY = 'qiaodoumayi_history_panel_style';
const DEFAULT_STYLE: HistoryPanelStyle = 'gallery';

const listeners = new Set<() => void>();

export function parseHistoryPanelStyle(raw: string | null | undefined): HistoryPanelStyle {
    if (raw === 'classic' || raw === 'gallery') {
        return raw;
    }
    return DEFAULT_STYLE;
}

export function getHistoryPanelStyle(): HistoryPanelStyle {
    if (typeof window === 'undefined') return DEFAULT_STYLE;
    try {
        return parseHistoryPanelStyle(window.localStorage.getItem(STORAGE_KEY));
    } catch {
        return DEFAULT_STYLE;
    }
}

export function setHistoryPanelStyle(next: HistoryPanelStyle): void {
    const normalized = parseHistoryPanelStyle(next);
    if (typeof window !== 'undefined') {
        try {
            window.localStorage.setItem(STORAGE_KEY, normalized);
        } catch {
            // 忽略隐私模式等存储异常，内存态仍触发通知
        }
    }
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
        if (event.key === STORAGE_KEY) listener();
    };
    if (typeof window !== 'undefined') {
        window.addEventListener('storage', onStorage);
    }
    return () => {
        listeners.delete(listener);
        if (typeof window !== 'undefined') {
            window.removeEventListener('storage', onStorage);
        }
    };
}

export function useHistoryPanelStyle(): HistoryPanelStyle {
    return useSyncExternalStore(subscribe, getHistoryPanelStyle, () => DEFAULT_STYLE);
}
