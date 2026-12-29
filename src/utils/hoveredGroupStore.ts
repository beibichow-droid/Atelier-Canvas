/**
 * 打组氛围框 / 叠卡悬停（模块级 store）
 *
 * 目的：mousemove 命中组框时不经由 App useState，避免整棵画布树随悬停重渲染；
 * 仅 GroupBorderLayer / CollectionFolderLayer 订阅以显示右侧「+」。
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

let hoveredGroupId: string | null = null;
const listeners = new Set<Listener>();

function emit(): void {
    listeners.forEach((l) => l());
}

function subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function getHoveredGroupId(): string | null {
    return hoveredGroupId;
}

export function setHoveredGroupId(next: string | null): void {
    if (next === hoveredGroupId) return;
    hoveredGroupId = next;
    emit();
}

/** 仅组框/叠卡层订阅；勿在 App 根调用 */
export function useHoveredGroupId(): string | null {
    return useSyncExternalStore(subscribe, getHoveredGroupId, getHoveredGroupId);
}
