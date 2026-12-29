/**
 * 应用内控制台：拦截 console 输出（不含 Sources / 代码），供打包后用户查看发送内容。
 * 只保存已序列化的短文本，避免把 payload / Blob 引用留在内存里。
 */
import { useSyncExternalStore } from 'react';
import { summarizeDebugValue } from './debugValueSummary';

export type AppConsoleLevel = 'log' | 'info' | 'warn' | 'error';

export interface AppConsoleEntry {
    id: number;
    ts: number;
    level: AppConsoleLevel;
    text: string;
}

const MAX_ENTRIES = 800;
const MAX_ENTRY_CHARS = 16_000;

const SECRET_KEY_PATTERN =
    /(api[_-]?key|authorization|access[_-]?token|secret|password)(["']?\s*[:=]\s*["']?)([^"'\s,}\]]{6,})/gi;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._\-+/=]{8,}/gi;
const SK_TOKEN_PATTERN = /\bsk-[A-Za-z0-9_-]{8,}/g;
const AI_TOKEN_PATTERN = /\bAI-[A-Za-z0-9_-]{8,}/g;

let entries: AppConsoleEntry[] = [];
let nextId = 1;
let snapshotVersion = 0;
const listeners = new Set<() => void>();
let emitRaf = 0;
let unhandledInstalled = false;

function emitSoon(): void {
    if (typeof requestAnimationFrame !== 'function') {
        snapshotVersion += 1;
        listeners.forEach((l) => l());
        return;
    }
    if (emitRaf) return;
    emitRaf = requestAnimationFrame(() => {
        emitRaf = 0;
        snapshotVersion += 1;
        listeners.forEach((l) => l());
    });
}

export function redactConsoleSecrets(text: string): string {
    return text
        .replace(BEARER_PATTERN, 'Bearer ***')
        .replace(SK_TOKEN_PATTERN, 'sk-***')
        .replace(AI_TOKEN_PATTERN, 'AI-***')
        .replace(SECRET_KEY_PATTERN, '$1$2***');
}

export function formatConsoleArg(arg: unknown): string {
    if (typeof arg === 'string') return arg;
    if (typeof arg === 'number' || typeof arg === 'boolean' || arg == null) return String(arg);
    if (arg instanceof Error) {
        return arg.stack || `${arg.name}: ${arg.message}`;
    }
    try {
        const summarized = summarizeDebugValue(arg);
        if (typeof summarized === 'string') return summarized;
        return JSON.stringify(summarized, null, 2);
    } catch {
        try {
            return String(arg);
        } catch {
            return '[Unserializable]';
        }
    }
}

export function formatConsoleArgs(args: unknown[]): string {
    const text = args.map(formatConsoleArg).join(' ');
    const redacted = redactConsoleSecrets(text);
    if (redacted.length <= MAX_ENTRY_CHARS) return redacted;
    return `${redacted.slice(0, MAX_ENTRY_CHARS)}\n… [已截断，共 ${redacted.length} 字符]`;
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function getAppConsoleEntries(): readonly AppConsoleEntry[] {
    return entries;
}

export function getAppConsoleSnapshotVersion(): number {
    return snapshotVersion;
}

/** 仅控制台面板订阅；勿挂在 App 根 */
export function useAppConsoleEntries(): readonly AppConsoleEntry[] {
    useSyncExternalStore(subscribe, getAppConsoleSnapshotVersion, getAppConsoleSnapshotVersion);
    return entries;
}

export function pushAppConsoleEntry(level: AppConsoleLevel, args: unknown[]): void {
    const text = formatConsoleArgs(args);
    if (!text) return;
    entries = entries.concat({
        id: nextId++,
        ts: Date.now(),
        level,
        text,
    });
    if (entries.length > MAX_ENTRIES) {
        entries = entries.slice(entries.length - MAX_ENTRIES);
    }
    emitSoon();
}

export function clearAppConsoleEntries(): void {
    if (entries.length === 0) return;
    entries = [];
    emitSoon();
}

export function getAppConsolePlainText(filter?: AppConsoleLevel | 'all'): string {
    const list = !filter || filter === 'all'
        ? entries
        : filter === 'log'
          ? entries.filter((e) => e.level === 'log' || e.level === 'info')
          : entries.filter((e) => e.level === filter);
    return list
        .map((e) => {
            const time = new Date(e.ts).toLocaleTimeString('zh-CN', { hour12: false });
            return `[${time}] ${e.level.toUpperCase()} ${e.text}`;
        })
        .join('\n');
}

/** 捕获未走 console 的 Promise 拒绝；console 拦截在 main.tsx 过滤之后调用 pushAppConsoleEntry */
export function installAppConsoleUnhandledRejectionCapture(): void {
    if (unhandledInstalled || typeof window === 'undefined') return;
    unhandledInstalled = true;
    window.addEventListener('unhandledrejection', (event) => {
        const reason = (event as PromiseRejectionEvent).reason;
        pushAppConsoleEntry('error', ['[未处理的 Promise]', reason]);
    });
}
