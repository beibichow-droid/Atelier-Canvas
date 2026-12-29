import React, { memo, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ChatMessage } from '../../../types';
import type { TextNodeStream } from './textNodeStream';
import { renderTextNodeBodyContent, TextNodeLoadingSkeleton } from './textNodeRichText';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


type Props = {
    stream: TextNodeStream;
    isAnalyzing: boolean;
    antigravitySelected: boolean;
    text: string;
    streamTextOverride?: string;
    isDark: boolean;
    fontClass: string;
    imageInfoJson: boolean;
    markdown: boolean;
    placeholder: string;
    previewRef: React.RefCallback<HTMLDivElement>;
};

/** Gemini 等非 Codex 模型也要边到边显示；没正文时播原来的骨架动画，空包原因写在动画上方。 */
export function resolveTextNodePreviewDisplay(opts: {
    isAnalyzing: boolean;
    liveText: string;
    committedText: string;
    streamTextOverride?: string;
    statusMessage?: string;
}): { text: string; status: string; showSkeleton: boolean } {
    const streamed = String(opts.streamTextOverride ?? opts.liveText ?? '');
    const status = String(opts.statusMessage ?? '').trim();
    const generatingStatus = !status || status === '正在生成…';
    if (opts.isAnalyzing) {
        if (streamed) return { text: streamed, status: '', showSkeleton: false };
        return { text: '', status: generatingStatus ? '' : status, showSkeleton: true };
    }
    if (opts.committedText) return { text: opts.committedText, status: '', showSkeleton: false };
    if (streamed) return { text: streamed, status: '', showSkeleton: false };
    return { text: '', status, showSkeleton: false };
}

function TextNodeStreamStatus({
    message,
    isDark,
    isError,
}: {
    message: string;
    isDark: boolean;
    isError: boolean;
}) {
    useUiLanguage();
    const color = isError
        ? (isDark ? 'text-amber-200' : 'text-amber-800')
        : (isDark ? 'text-white/70' : 'text-gray-500');
    return (
        <div className={`px-1 py-1 text-[12px] leading-relaxed ${color}`}>
            {message}
        </div>
    );
}

/** Smooth large CLI chunks in the preview only. Saving the final answer never waits for animation. */
function useProgressiveReply(text: string, enabled: boolean, receiving: boolean) {
    const cursor = useRef<number | null>(null);
    const [length, setLength] = useState<number | null>(null);
    useLayoutEffect(() => {
        if (!enabled || (!receiving && cursor.current === null) || document.hidden ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            cursor.current = null;
            setLength(null);
            return;
        }
        let end = Math.min(cursor.current ?? 0, text.length);
        let frame = 0;
        const advance = () => {
            const remaining = text.length - end;
            end += Math.min(remaining, Math.max(3, Math.ceil(remaining / 8)));
            if (end < text.length && /[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end++;
            const more = end < text.length;
            cursor.current = receiving || more ? end : null;
            setLength(more ? end : null);
            if (more) frame = requestAnimationFrame(advance);
        };
        advance();
        return () => cancelAnimationFrame(frame);
    }, [text, enabled, receiving]);
    return length === null ? text : text.slice(0, length);
}

export const TextNodeBodyPreview = memo(function TextNodeBodyPreview(props: Props) {
    useUiLanguage();
    const { stream, isAnalyzing, streamTextOverride, isDark, imageInfoJson, markdown } = props;
    const live = useSyncExternalStore(stream.subscribe, stream.getSnapshot, stream.getSnapshot);
    const { text, status, showSkeleton } = resolveTextNodePreviewDisplay({
        isAnalyzing,
        liveText: live.text,
        committedText: props.text,
        streamTextOverride,
        statusMessage: live.status,
    });
    const displayed = useProgressiveReply(text, props.antigravitySelected && (isAnalyzing || !!live.text), isAnalyzing);
    const partial = isAnalyzing || displayed.length < text.length;
    const body = useRef<HTMLDivElement>(null);
    const followEnd = useRef<boolean | null>(null);
    useLayoutEffect(() => {
        if (props.antigravitySelected && isAnalyzing) followEnd.current = true;
    }, [props.antigravitySelected, isAnalyzing]);
    useLayoutEffect(() => {
        const scroller = body.current?.parentElement;
        if (scroller && followEnd.current) scroller.scrollTop = scroller.scrollHeight;
        if (!partial || !props.antigravitySelected) followEnd.current = null;
    }, [displayed, partial, props.antigravitySelected]);
    const content = useMemo(() => displayed ? renderTextNodeBodyContent(
        displayed, isDark, partial, markdown, imageInfoJson,
    ) : null, [displayed, isDark, partial, markdown, imageInfoJson]);
    return (
        <div ref={props.previewRef} data-scrollable="true" onScroll={event => {
            if (followEnd.current === null) return;
            const el = event.currentTarget;
            followEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 8;
        }}
            className={`text-node-rich-root canvas-text-markdown absolute inset-0 min-h-0 w-full overflow-y-auto overflow-x-hidden ${props.fontClass}`}>
            <div ref={body} data-text-node-content className="flow-root">
                {text ? content : showSkeleton ? (
                    <>
                        {status ? <TextNodeStreamStatus message={status} isDark={isDark} isError={false} /> : null}
                        <TextNodeLoadingSkeleton isDark={isDark} />
                    </>
                ) : status ? (
                    <TextNodeStreamStatus message={status} isDark={isDark} isError />
                ) : (
                    <div className="text-node-placeholder">{props.placeholder}</div>
                )}
            </div>
        </div>
    );
});

export function TextNodeCodexDetails({ stream, savedReply }: { stream: TextNodeStream; savedReply?: ChatMessage }) {
    useUiLanguage();
    const live = useSyncExternalStore(stream.subscribe, stream.getSnapshot, stream.getSnapshot);
    const reply = live.reply || savedReply;
    if (!reply?.codexUsage && !reply?.agentReasoning) return null;
    return <div className="px-3 py-1 space-y-1 text-[10px] text-zinc-400">
        {reply.codexUsage && <div>{tUi("输入 ")}{reply.codexUsage.inputTokens.toLocaleString()}{tUi(" · 缓存命中 ")}{reply.codexUsage.cachedInputTokens.toLocaleString()}{tUi(" · 输出 ")}{reply.codexUsage.outputTokens.toLocaleString()}</div>}
        {reply.agentReasoning && <details><summary className="cursor-pointer">{tUi("思考摘要")}</summary><div className="max-h-32 overflow-auto whitespace-pre-wrap">{reply.agentReasoning}</div></details>}
    </div>;
}
