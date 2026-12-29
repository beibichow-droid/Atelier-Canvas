import { useSyncExternalStore } from 'react';

/**
 * 节点提示词底栏「API 渠道路由与 B64 传图」的摆放方式：
 * - in-model（方案三）：收进模型下拉面板底部脚注栏，底栏仅保留高频创作参数
 * - toolbar：沿用原底栏外露排布
 */
export const MODEL_ROUTE_FOOTER_MODES = ['in-model', 'toolbar'] as const;

export type ModelRouteFooterMode = (typeof MODEL_ROUTE_FOOTER_MODES)[number];

export const MODEL_ROUTE_FOOTER_MODE_OPTIONS: readonly { id: ModelRouteFooterMode; label: string }[] = [
    { id: 'in-model', label: '收进模型面板' },
    { id: 'toolbar', label: '底栏展开' },
];

const STORAGE_KEY = 'qiaodoumayi_model_route_footer_mode';

export function parseModelRouteFooterMode(raw: unknown): ModelRouteFooterMode {
    return raw === 'toolbar' ? 'toolbar' : 'in-model';
}

function readStoredModelRouteFooterMode(): ModelRouteFooterMode {
    try {
        return parseModelRouteFooterMode(localStorage.getItem(STORAGE_KEY));
    } catch {
        return 'in-model';
    }
}

let modelRouteFooterMode: ModelRouteFooterMode = readStoredModelRouteFooterMode();
const listeners = new Set<() => void>();

export function getModelRouteFooterMode(): ModelRouteFooterMode {
    return modelRouteFooterMode;
}

export function setModelRouteFooterMode(next: ModelRouteFooterMode): void {
    const parsed = parseModelRouteFooterMode(next);
    if (parsed === modelRouteFooterMode) return;
    modelRouteFooterMode = parsed;
    try {
        localStorage.setItem(STORAGE_KEY, parsed);
    } catch {
        /* 这一会话里的内存选择仍然生效 */
    }
    listeners.forEach((listener) => listener());
}

/** 磁盘 localStorage 镜像灌入后同步内存状态 */
export function hydrateModelRouteFooterModeFromStorage(): ModelRouteFooterMode {
    const stored = readStoredModelRouteFooterMode();
    if (stored !== modelRouteFooterMode) {
        modelRouteFooterMode = stored;
        listeners.forEach((listener) => listener());
    }
    return stored;
}

export function useModelRouteFooterMode(): ModelRouteFooterMode {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        getModelRouteFooterMode,
        () => 'in-model',
    );
}
