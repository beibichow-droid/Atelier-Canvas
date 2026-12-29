import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Sparkle, Undo2 } from 'lucide-react';
import { runPromptEnhance, type PromptEnhanceKind } from '../../utils/promptEnhance';
import type { ReasoningEffort } from '../../utils/reasoningEffort';
import { toastError } from '../../utils/toastStore';
import {
    applyAgentPromptToGenNodeEditor,
    extractGenNodePromptFromContentEditable,
    getGenNodePromptEditorElement,
} from '../../utils/genNodePromptContentEditable';

export type PromptEnhanceVariant = 'boxed' | 'icon';

type PromptEnhanceControlProps = {
    kind: PromptEnhanceKind;
    value: string;
    onChange: (next: string) => void;
    isDark: boolean;
    scopeId: string;
    mediaCount?: number;
    disabled?: boolean;
    variant?: PromptEnhanceVariant;
    className?: string;
    /** 文本节点 / Chat 底栏已选模型；绘画视频不传，跟文字节点再跟对话模型 */
    fallbackModelId?: string;
    /** Chat 底栏思考档位；官方 DeepSeek 增强与对话同一套 thinking 格式 */
    reasoningEffort?: ReasoningEffort;
};

const ERROR_TTL_MS = 5000;
const promptEnhanceAbortByScope = new Map<string, AbortController>();

function readLivePrompt(scopeId: string, fallback: string): { text: string; fromEditor: boolean } {
    const el = getGenNodePromptEditorElement(scopeId);
    if (!el) return { text: fallback, fromEditor: false };
    return { text: extractGenNodePromptFromContentEditable(el), fromEditor: true };
}

export function PromptEnhanceControl({
    kind,
    value,
    onChange,
    isDark,
    scopeId,
    mediaCount = 0,
    disabled = false,
    variant = 'boxed',
    className = '',
    fallbackModelId,
    reasoningEffort,
}: PromptEnhanceControlProps) {
    const [isEnhancing, setIsEnhancing] = useState(false);
    const [hasBackup, setHasBackup] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const backupRef = useRef<string | null>(null);
    const afterRef = useRef('');
    const abortRef = useRef<AbortController | null>(null);
    const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const mountedRef = useRef(true);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const applyRafRef = useRef<number | null>(null);
    const pendingApplyRef = useRef<string | null>(null);

    const commitPrompt = useCallback((next: string, immediate = false) => {
        afterRef.current = next;
        onChangeRef.current(next);
        pendingApplyRef.current = next;
        const flushEditor = () => {
            applyRafRef.current = null;
            const text = pendingApplyRef.current;
            pendingApplyRef.current = null;
            if (text != null) applyAgentPromptToGenNodeEditor(scopeId, text);
        };
        if (immediate) {
            if (applyRafRef.current != null) {
                window.cancelAnimationFrame(applyRafRef.current);
                applyRafRef.current = null;
            }
            flushEditor();
            return;
        }
        if (applyRafRef.current != null) return;
        applyRafRef.current = window.requestAnimationFrame(flushEditor);
    }, [scopeId]);

    useEffect(() => {
        if (!hasBackup || !afterRef.current) return;
        if (value !== afterRef.current) {
            backupRef.current = null;
            afterRef.current = '';
            setHasBackup(false);
        }
    }, [value, hasBackup]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            // 收起提示词框会卸载按钮，但不能掐断进行中的增强流，否则结果写不回去。
            abortRef.current = null;
            if (applyRafRef.current != null) {
                window.cancelAnimationFrame(applyRafRef.current);
                applyRafRef.current = null;
            }
            const pending = pendingApplyRef.current;
            pendingApplyRef.current = null;
            if (pending != null) applyAgentPromptToGenNodeEditor(scopeId, pending);
            if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
        };
    }, [scopeId]);

    const showError = useCallback((msg: string) => {
        setError(msg);
        toastError(msg);
        if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
        errorTimerRef.current = setTimeout(() => {
            setError(null);
            errorTimerRef.current = null;
        }, ERROR_TTL_MS);
    }, []);

    const handleEnhance = useCallback(async () => {
        if (isEnhancing || disabled) return;
        const live = readLivePrompt(scopeId, value);
        // 编辑器已挂载且为空：框里是「提示词由上游节点提供」，不要用落库的上游副本去增强
        const text = live.fromEditor ? live.text : (live.text.trim() ? live.text : value);
        promptEnhanceAbortByScope.get(scopeId)?.abort();
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        promptEnhanceAbortByScope.set(scopeId, ctrl);
        backupRef.current = text;
        afterRef.current = '';
        setHasBackup(false);
        setIsEnhancing(true);
        setError(null);
        try {
            const next = await runPromptEnhance({
                kind,
                text,
                mediaCount,
                signal: ctrl.signal,
                modelId: fallbackModelId,
                reasoningEffort,
                onDelta: (partial) => {
                    if (promptEnhanceAbortByScope.get(scopeId) !== ctrl) return;
                    commitPrompt(partial);
                },
            });
            if (promptEnhanceAbortByScope.get(scopeId) !== ctrl) return;
            commitPrompt(next, true);
            if (mountedRef.current) setHasBackup(true);
        } catch (e) {
            if ((e as Error)?.name === 'AbortError') return;
            if (promptEnhanceAbortByScope.get(scopeId) !== ctrl) return;
            if (backupRef.current != null) commitPrompt(backupRef.current, true);
            backupRef.current = null;
            afterRef.current = '';
            if (mountedRef.current) setHasBackup(false);
            showError(e instanceof Error ? e.message : '优化失败，请稍后重试');
        } finally {
            if (promptEnhanceAbortByScope.get(scopeId) === ctrl) {
                promptEnhanceAbortByScope.delete(scopeId);
            }
            if (abortRef.current === ctrl) abortRef.current = null;
            if (mountedRef.current) setIsEnhancing(false);
        }
    }, [commitPrompt, disabled, fallbackModelId, isEnhancing, kind, mediaCount, reasoningEffort, scopeId, showError, value]);

    const handleRevert = useCallback(() => {
        if (!backupRef.current) return;
        commitPrompt(backupRef.current, true);
        backupRef.current = null;
        afterRef.current = '';
        setHasBackup(false);
    }, [commitPrompt]);

    const tooltip = error
        ? error
        : isEnhancing
          ? '正在优化...'
          : hasBackup
            ? '恢复优化前内容'
            : '增强提示词';

    const ghostClass = `inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent shadow-none ${
        disabled || isEnhancing
            ? isDark
                ? 'cursor-not-allowed text-white/35'
                : 'cursor-not-allowed text-zinc-400'
            : isDark
              ? 'text-white/70 hover:bg-white/[0.06] hover:text-white'
              : 'text-zinc-600 hover:bg-black/[0.05] hover:text-zinc-900'
    }`;
    const iconClass = 'sketch-chat-toolbar-icon-btn';

    return (
        <div
            className={`inline-flex shrink-0 items-center ${className}`}
            data-prompt-enhance-control
            onMouseDown={(e) => e.stopPropagation()}
        >
            <button
                type="button"
                disabled={disabled || isEnhancing}
                title={tooltip}
                aria-label={tooltip}
                className={variant === 'icon' ? iconClass : ghostClass}
                onClick={(e) => {
                    e.stopPropagation();
                    if (hasBackup && !isEnhancing) handleRevert();
                    else void handleEnhance();
                }}
            >
                {isEnhancing ? (
                    <Loader2 size={variant === 'icon' ? 16 : 14} className="animate-spin" />
                ) : hasBackup ? (
                    <Undo2 size={variant === 'icon' ? 16 : 14} />
                ) : (
                    <Sparkle size={variant === 'icon' ? 16 : 14} strokeWidth={1.75} />
                )}
            </button>
        </div>
    );
}
