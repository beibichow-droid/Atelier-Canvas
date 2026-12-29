import React, { useSyncExternalStore } from 'react';

export const THREE_D_CHROME = {
    bar: 'border border-white/10 bg-[rgba(38,38,38,0.5)] text-white shadow-[0_4px_8px_rgba(0,0,0,0.04),inset_0_0.5px_0_rgba(255,255,255,0.12)] backdrop-blur-[28px]',
    statusBubble:
        'rounded-full border border-white/10 bg-[rgba(30,30,30,0.85)] text-white/80 shadow-[0_4px_16px_rgba(0,0,0,0.16),inset_0_0.5px_0_rgba(255,255,255,0.12)] backdrop-blur-[28px]',
    iconButton:
        'inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-[rgba(38,38,38,0.5)] text-white/90 backdrop-blur-[28px] hover:bg-white/10 disabled:opacity-40',
    pillButton:
        'inline-flex h-10 items-center gap-2 rounded-full border border-white/10 bg-[rgba(38,38,38,0.5)] px-3 text-sm text-white/90 backdrop-blur-[28px] hover:bg-white/10 disabled:opacity-40',
};

type ToastVariant = 'success' | 'info' | 'error' | 'loading';

interface ToastItem {
    id: string;
    variant: ToastVariant;
    title: string;
    action?: { label: string; onClick: () => void };
    timer: number | null;
}

const MAX_TOASTS = 3;
const DURATION: Record<ToastVariant, number> = { success: 2500, info: 2500, error: 4000, loading: 0 };

let toasts: ToastItem[] = [];
const toastListeners = new Set<() => void>();
let toastSeq = 0;

function notifyToasts() {
    for (const listener of toastListeners) listener();
}

function clearTimer(item: ToastItem) {
    if (item.timer != null) window.clearTimeout(item.timer);
}

function schedule(item: ToastItem, duration: number) {
    if (!duration) return null;
    return window.setTimeout(() => threeDToast.dismiss(item.id), duration);
}

function enforceLimit(list: ToastItem[]) {
    if (list.length <= MAX_TOASTS) return list;
    const next = [...list];
    while (next.length > MAX_TOASTS) {
        const victim = next.findIndex((item, index) => index < next.length - 1 && item.variant !== 'loading');
        const idx = victim >= 0 ? victim : 0;
        const [removed] = next.splice(idx, 1);
        if (removed) clearTimer(removed);
    }
    return next;
}

function pushToast(variant: ToastVariant, title: string, opts?: { id?: string; action?: ToastItem['action'] }) {
    const id = opts?.id ?? `3d-toast-${++toastSeq}`;
    const duration = DURATION[variant];
    const existing = toasts.findIndex((item) => item.id === id);
    const item: ToastItem = { id, variant, title, action: opts?.action, timer: null };
    if (existing >= 0) {
        clearTimer(toasts[existing]);
        toasts = toasts.map((current, index) => (index === existing ? item : current));
    } else {
        toasts = enforceLimit([...toasts, item]);
    }
    const found = toasts.find((current) => current.id === id);
    if (found) found.timer = schedule(found, duration);
    notifyToasts();
    return id;
}

export const threeDToast = {
    success: (title: string, opts?: { id?: string; action?: ToastItem['action'] }) => pushToast('success', title, opts),
    info: (title: string, opts?: { id?: string; action?: ToastItem['action'] }) => pushToast('info', title, opts),
    error: (title: string, opts?: { id?: string; action?: ToastItem['action'] }) => pushToast('error', title, opts),
    loading: (title: string, opts?: { id?: string; action?: ToastItem['action'] }) => pushToast('loading', title, opts),
    dismiss: (id?: string) => {
        if (id === undefined) {
            for (const item of toasts) clearTimer(item);
            toasts = [];
        } else {
            const item = toasts.find((current) => current.id === id);
            if (!item) return;
            clearTimer(item);
            toasts = toasts.filter((current) => current.id !== id);
        }
        notifyToasts();
    },
};

export function ThreeDToaster({ className = '' }: { className?: string }) {
    const list = useSyncExternalStore(
        (listener) => {
            toastListeners.add(listener);
            return () => toastListeners.delete(listener);
        },
        () => toasts,
        () => toasts,
    );
    if (list.length === 0) return null;
    return (
        <div className={`pointer-events-none flex max-w-full flex-col items-center gap-1.5 ${className}`}>
            {list.map((item) => (
                <div
                    key={item.id}
                    className={`pointer-events-auto flex max-w-[min(360px,calc(100vw-2rem))] items-center gap-2 px-3 py-2 text-sm ${THREE_D_CHROME.statusBubble}`}
                >
                    <span className="min-w-0">{item.title}</span>
                    {item.action ? (
                        <button type="button" className="shrink-0 text-white/80 underline" onClick={item.action.onClick}>
                            {item.action.label}
                        </button>
                    ) : null}
                </div>
            ))}
        </div>
    );
}

export function ActivityOverlay({
    visible,
    failed = false,
    detail,
    actions,
    baseVisualReady = false,
}: {
    visible: boolean;
    failed?: boolean;
    detail: string;
    actions?: React.ReactNode;
    baseVisualReady?: boolean;
}) {
    if (!visible) return null;
    return (
        <div
            className={`absolute inset-0 z-20 flex items-center justify-center px-6 ${
                actions ? 'pointer-events-auto' : 'pointer-events-none'
            } ${baseVisualReady ? 'bg-black/55' : 'bg-black'}`}
        >
            <div className="flex w-[min(320px,calc(100vw-48px))] flex-col items-center gap-3 text-center">
                <div className="min-h-5 text-sm font-medium leading-5 text-white/80">{detail}</div>
                {!failed ? (
                    <div className="relative h-px w-56 overflow-hidden bg-white/10">
                        <div
                            className="absolute inset-y-0 w-16 bg-white/70"
                            style={{ animation: 'three-d-indeterminate 1.45s ease-in-out infinite' }}
                        />
                        <style>{`@keyframes three-d-indeterminate { 0% { transform: translateX(-100%); } 100% { transform: translateX(350%); } }`}</style>
                    </div>
                ) : null}
                {actions}
            </div>
        </div>
    );
}
