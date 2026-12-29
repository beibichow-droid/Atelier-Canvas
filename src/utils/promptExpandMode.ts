import { useSyncExternalStore } from 'react';

/** 节点内：拉高提示词区。弹出：点放大后把当前编辑界面居中盖在画布上。 */
export const PROMPT_EXPAND_MODES = ['inline', 'popup'] as const;

export type PromptExpandMode = (typeof PROMPT_EXPAND_MODES)[number];

const STORAGE_KEY = 'qiaodoumayi_prompt_expand_mode';

export function parsePromptExpandMode(raw: unknown): PromptExpandMode {
    return raw === 'popup' ? 'popup' : 'inline';
}

function readStoredPromptExpandMode(): PromptExpandMode {
    try {
        return parsePromptExpandMode(localStorage.getItem(STORAGE_KEY));
    } catch {
        return 'inline';
    }
}

let promptExpandMode: PromptExpandMode = readStoredPromptExpandMode();
const listeners = new Set<() => void>();

export function getPromptExpandMode(): PromptExpandMode {
    return promptExpandMode;
}

export function setPromptExpandMode(next: PromptExpandMode): void {
    const parsed = parsePromptExpandMode(next);
    if (parsed === promptExpandMode) return;
    promptExpandMode = parsed;
    try {
        localStorage.setItem(STORAGE_KEY, parsed);
    } catch {
        /* 这一会话里的内存选择仍然生效 */
    }
    listeners.forEach((listener) => listener());
}

export function usePromptExpandMode(): PromptExpandMode {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        getPromptExpandMode,
        () => 'inline',
    );
}
