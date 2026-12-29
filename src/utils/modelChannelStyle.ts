import { useSyncExternalStore } from 'react';

/**
 * 模型菜单渠道展示样式：
 * - split：方案 A · 极简分段双栏（左精简渠道列 + 右模型列表与轻搜索）
 * - pills：方案 B · 单栏胶囊流（顶部横向渠道胶囊 + 单列模型流，更省空间）
 * - grouped：方案 C · 系列折叠聚合（支持跨渠道「全部已启用」+ 同系列版本折叠）
 * - bubbles：经典胶囊（旧版悬浮横向气泡，保持兼容）
 */
export type ModelChannelStyle = 'split' | 'pills' | 'grouped' | 'bubbles';

export const MODEL_CHANNEL_STYLE_OPTIONS: ReadonlyArray<{
    id: ModelChannelStyle;
    label: string;
    description: string;
}> = [
    {
        id: 'split',
        label: '极简双栏',
        description: '左精简渠道列 + 右模型列表，支持轻搜索与星标置顶',
    },
    {
        id: 'pills',
        label: '单栏胶囊',
        description: '省去左栏，顶部横向渠道胶囊，更窄更轻盈',
    },
    {
        id: 'grouped',
        label: '系列聚合',
        description: '支持「全部已启用」跨渠道直选，同系列多版本折叠成一行',
    },
    {
        id: 'bubbles',
        label: '经典气泡',
        description: '旧版顶部下拉与横向悬浮气泡',
    },
];

const STORAGE_KEY = 'qiaodoumayi_model_channel_style';
const DEFAULT_STYLE: ModelChannelStyle = 'split';

const listeners = new Set<() => void>();

export function parseModelChannelStyle(raw: string | null | undefined): ModelChannelStyle {
    if (raw === 'bubbles' || raw === 'pills' || raw === 'grouped' || raw === 'split') {
        return raw;
    }
    return DEFAULT_STYLE;
}

export function isSplitModelChannelStyle(style: ModelChannelStyle): boolean {
    return style === 'split';
}

export function isSingleColumnMinimalStyle(style: ModelChannelStyle): boolean {
    return style === 'pills' || style === 'grouped';
}

export function getModelChannelStyle(): ModelChannelStyle {
    if (typeof window === 'undefined') return DEFAULT_STYLE;
    try {
        return parseModelChannelStyle(window.localStorage.getItem(STORAGE_KEY));
    } catch {
        return DEFAULT_STYLE;
    }
}

export function setModelChannelStyle(next: ModelChannelStyle): void {
    const normalized = parseModelChannelStyle(next);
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

export function useModelChannelStyle(): ModelChannelStyle {
    return useSyncExternalStore(subscribe, getModelChannelStyle, () => DEFAULT_STYLE);
}
