import { useSyncExternalStore } from 'react';
import { canonicalWorkspaceRoot } from '../../utils/conversationBinding';
import { localSkillWorkspaceName } from '../../utils/localSkillRoots';
import type { StudioHomeProductMode } from './studioHomeMode';
import { isTeachingMode, isTeachingVisible, teachingTag } from '../../utils/teachingMode';

export const STUDIO_HOME_THREADS_LS_KEY = 'qiaodoumayi_studio_home_threads';
export const STUDIO_HOME_CHAT_THREAD_ID = 'studio-home-chat';

export type StudioHomeThread = {
    teaching?: boolean;
    id: string;
    kind: StudioHomeProductMode;
    title: string;
    updatedAt: number;
    rootPath?: string;
    pinned?: boolean;
    titleManual?: boolean;
    archived?: boolean;
    /** Missing only on legacy records written to the homepage's dedicated index. */
    surfaceKind?: 'studio-home' | 'canvas';
};

type Listener = () => void;

function normalizeRoot(path: string): string {
    return canonicalWorkspaceRoot(path);
}

export function isStudioHomeConversation(value: unknown): boolean {
    if (!value || typeof value !== 'object') return false;
    const record = value as { surfaceKind?: unknown; binding?: { surfaceKind?: unknown } };
    return (record.surfaceKind === undefined || record.surfaceKind === 'studio-home')
        && (record.binding?.surfaceKind === undefined || record.binding.surfaceKind === 'studio-home');
}

function readThreads(): StudioHomeThread[] {
    try {
        const raw = JSON.parse(localStorage.getItem(STUDIO_HOME_THREADS_LS_KEY) || '[]');
        if (!Array.isArray(raw)) return [];
        return raw
            .filter((item) => item && isStudioHomeConversation(item) && (item.kind === 'chat' || item.kind === 'local-skill') && item.id)
            .map((item) => ({
                id: String(item.id),
                ...(item.teaching === true ? { teaching: true } : {}),
                surfaceKind: 'studio-home' as const,
                kind: item.kind as StudioHomeProductMode,
                title: String(item.title || '').trim() || (item.kind === 'local-skill' ? 'Local Skill' : '对话'),
                updatedAt: Number(item.updatedAt) || Date.now(),
                rootPath: item.rootPath ? String(item.rootPath) : undefined,
                ...(item.pinned === true ? { pinned: true } : {}),
                ...(item.titleManual === true ? { titleManual: true } : {}),
                ...(item.archived === true ? { archived: true } : {}),
            }));
    } catch {
        return [];
    }
}

function writeThreads(next: StudioHomeThread[]): void {
    try {
        // Preserve any explicitly foreign records already in this key; never migrate or delete their history.
        let foreign: unknown[] = [];
        try {
            const raw = JSON.parse(localStorage.getItem(STUDIO_HOME_THREADS_LS_KEY) || '[]');
            foreign = Array.isArray(raw) ? raw.filter(item => item && !isStudioHomeConversation(item)) : [];
        } catch { /* A malformed old index must not prevent saving new homepage conversations. */ }
        localStorage.setItem(STUDIO_HOME_THREADS_LS_KEY, JSON.stringify([...next, ...foreign]));
    } catch {
        /* ignore */
    }
}

let threads: StudioHomeThread[] = typeof window === 'undefined' ? [] : readThreads();
let visibleThreads = threads.filter(isTeachingVisible);
const listeners = new Set<Listener>();

function emit(): void {
    listeners.forEach((listener) => listener());
}

function sortThreads(list: StudioHomeThread[]): StudioHomeThread[] {
    return [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt);
}

function setThreads(next: StudioHomeThread[]): void {
    threads = sortThreads(next);
    visibleThreads = threads.filter(isTeachingVisible);
    writeThreads(threads);
    emit();
}

export function subscribeStudioHomeThreads(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getStudioHomeThreads(): StudioHomeThread[] {
    return visibleThreads;
}

export function localSkillThreadId(rootPath: string): string {
    return `ls_${isTeachingMode() ? 'teaching' : 'v2'}_${encodeURIComponent(normalizeRoot(rootPath))}`;
}

export function upsertStudioHomeThread(partial: {
    id: string;
    kind: StudioHomeProductMode;
    title?: string;
    rootPath?: string;
    surfaceKind?: 'studio-home' | 'canvas';
    updatedAt?: number;
}): void {
    if (!isStudioHomeConversation(partial)) return;
    const now = Date.now();
    const existing = threads.find((item) => item.id === partial.id);
    if (existing && existing.kind !== partial.kind) return;
    const titleManual = existing?.titleManual === true;
    const title = titleManual
        ? existing!.title
        : String(partial.title || existing?.title || '').trim()
            || (partial.kind === 'local-skill' ? localSkillWorkspaceName(partial.rootPath || '') : '新对话');
    const next: StudioHomeThread = {
        ...(existing ? { teaching: existing.teaching } : teachingTag()),
        id: partial.id,
        surfaceKind: 'studio-home',
        kind: partial.kind,
        title,
        updatedAt: Math.max(existing?.updatedAt ?? 0, partial.updatedAt ?? existing?.updatedAt ?? now),
        rootPath: partial.rootPath || existing?.rootPath,
        ...(existing?.pinned ? { pinned: true } : {}),
        ...(titleManual ? { titleManual: true } : {}),
        ...(existing?.archived ? { archived: true } : {}),
    };
    setThreads(existing ? threads.map(item => item.id === partial.id ? next : item) : [next, ...threads]);
}

export function pinStudioHomeThread(id: string): void {
    setThreads(threads.map((item) => (
        item.id === id && !item.archived ? { ...item, pinned: item.pinned ? undefined : true } : item
    )));
}

export function archiveStudioHomeThread(id: string, archived = true): void {
    setThreads(threads.map(item => item.id === id
        ? { ...item, archived: archived || undefined, ...(archived ? { pinned: undefined } : {}) } : item));
}

export function renameStudioHomeThread(id: string, title: string): void {
    const trimmed = title.trim();
    if (!trimmed) return;
    setThreads(threads.map((item) => (item.id === id ? { ...item, title: trimmed, titleManual: true } : item)));
}

export function removeStudioHomeThread(id: string): void {
    setThreads(threads.filter((item) => item.id !== id));
}

export function useStudioHomeThreads(): StudioHomeThread[] {
    return useSyncExternalStore(subscribeStudioHomeThreads, () => visibleThreads, () => []);
}
