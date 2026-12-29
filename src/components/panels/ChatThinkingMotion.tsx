import React, { memo, useEffect, useRef, useState, type CSSProperties, type ElementType, type ReactNode } from 'react';
import {
    CHAT_THINKING_ELAPSED_THRESHOLD,
    chatThinkingElapsedText,
    pickChatThinkingPhase,
    resolveChatPendingLabel,
    type ChatThinkingPhase,
    type ChatThinkingTone,
} from '../../utils/chatThinkingMotion';

type FlashTextProps = {
    as?: ElementType;
    duration?: number;
    spread?: number;
    className?: string;
    children?: ReactNode;
};

/** mask 扫光：保留继承色，比整段 opacity 脉冲省一次文字重绘。 */
export const ChatFlashText = memo(function ChatFlashText({
    as: Tag = 'span',
    duration = 1.7,
    spread = 1.4,
    className,
    children,
}: FlashTextProps) {
    return (
        <Tag
            className={['sketch-chat-flash-text', className].filter(Boolean).join(' ')}
            style={
                {
                    '--flash-duration': `${duration}s`,
                    '--flash-spread': spread,
                } as CSSProperties
            }
        >
            {children}
        </Tag>
    );
});

export const ChatThinkingDotsIcon = memo(function ChatThinkingDotsIcon({
    className,
}: {
    className?: string;
}) {
    return (
        <svg
            className={['sketch-chat-thinking-dots', className].filter(Boolean).join(' ')}
            width="14"
            height="14"
            viewBox="0 0 14 14"
            aria-hidden
        >
            <circle cx="7" cy="3" r="1.55" />
            <circle cx="11" cy="7" r="1.55" />
            <circle cx="7" cy="11" r="1.55" />
            <circle cx="3" cy="7" r="1.55" />
        </svg>
    );
});

/**
 * 活跃时每秒读一次墙钟；满 threshold 才 setState，避免思考行前 5 秒空转渲染。
 */
export function useChatThinkingElapsed(active: boolean, threshold = CHAT_THINKING_ELAPSED_THRESHOLD): number {
    const startedAtRef = useRef<number | null>(null);
    const [seconds, setSeconds] = useState(0);

    useEffect(() => {
        if (!active) {
            startedAtRef.current = null;
            setSeconds(0);
            return;
        }

        startedAtRef.current = Date.now();
        setSeconds(0);

        const sync = () => {
            if (startedAtRef.current == null) return;
            const next = Math.floor((Date.now() - startedAtRef.current) / 1000);
            setSeconds((prev) => {
                const shown = next >= threshold ? next : 0;
                return prev === shown ? prev : shown;
            });
        };

        const first = window.setTimeout(() => {
            sync();
            timer = window.setInterval(sync, 1000);
        }, threshold * 1000);
        let timer = 0;

        return () => {
            window.clearTimeout(first);
            if (timer) window.clearInterval(timer);
        };
    }, [active, threshold]);

    return seconds;
}

export function useChatThinkingPhase(): ChatThinkingPhase {
    const [phase] = useState<ChatThinkingPhase>(() => pickChatThinkingPhase());
    return phase;
}

type ThinkingStatusLineProps = {
    label: string;
    isStreaming: boolean;
    elapsedText?: string;
    isDark?: boolean;
    className?: string;
};

export const ChatThinkingStatusLine = memo(function ChatThinkingStatusLine({
    label,
    isStreaming,
    elapsedText = '',
    isDark = false,
    className,
}: ThinkingStatusLineProps) {
    return (
        <output
            aria-live={isStreaming ? 'polite' : 'off'}
            data-no-quote
            className={[
                'sketch-chat-agent-cursor-thinking',
                'sketch-chat-thinking-status',
                isDark ? 'sketch-chat-agent-cursor-dark' : '',
                className,
            ]
                .filter(Boolean)
                .join(' ')}
        >
            <ChatThinkingDotsIcon />
            {isStreaming ? (
                <ChatFlashText as="span" duration={1.7} spread={1.4} className="sketch-chat-thinking-status-label">
                    {label}
                </ChatFlashText>
            ) : (
                <span className="sketch-chat-thinking-status-label">{label}</span>
            )}
            {elapsedText ? (
                <span className="sketch-chat-agent-cursor-duration" aria-hidden>
                    · {elapsedText}
                </span>
            ) : null}
        </output>
    );
});

type ChatPendingThinkingProps = {
    active: boolean;
    isDark: boolean;
    tone?: ChatThinkingTone;
    label?: string;
};

export const ChatPendingThinking = memo(function ChatPendingThinking({
    active,
    isDark,
    tone = 'chat',
    label: statusLabel,
}: ChatPendingThinkingProps) {
    const phase = useChatThinkingPhase();
    const seconds = useChatThinkingElapsed(active);
    const label = statusLabel || resolveChatPendingLabel(tone, phase);
    const elapsedText = chatThinkingElapsedText(seconds);

    return (
        <ChatThinkingStatusLine
            label={label}
            isStreaming={active}
            elapsedText={elapsedText}
            isDark={isDark}
        />
    );
});
