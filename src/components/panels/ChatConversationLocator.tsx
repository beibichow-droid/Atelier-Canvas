import { memo, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isCompiledAskFeedback } from '../../utils/chatAgentAskEngine';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type LocatorMessage = {
    id: string;
    role: string;
    content: string;
    files?: unknown[];
    agentPlanContent?: string;
    agentReasoning?: string;
    agentStatusDetail?: string;
    statusDetail?: string;
};

export function buildChatQueryLocatorItems(displayMessages: LocatorMessage[], isChatSending = false): ChatQueryLocatorItem[] {
    const items: ChatQueryLocatorItem[] = [];
    for (let i = 0; i < displayMessages.length; i += 1) {
        const msg = displayMessages[i];
        if (msg?.role !== 'user') continue;
        if (isCompiledAskFeedback(msg.content)) continue;

        let responsePreview = '等待回复';
        for (let j = i + 1; j < displayMessages.length; j += 1) {
            const next = displayMessages[j];
            if (next?.role === 'user') break;
            if (next?.role === 'assistant') {
                responsePreview = compactChatLocatorText(
                    next.agentPlanContent || next.content || next.agentReasoning || next.agentStatusDetail || next.statusDetail,
                    isChatSending && j === displayMessages.length - 1 ? '正在回复…' : '已回复',
                );
                break;
            }
        }

        const emptyFallback = msg.files?.length
            ? `发送了 ${msg.files.length} 个附件`
            : '新问题';

        items.push({
            id: msg.id,
            messageIndex: i,
            query: compactChatLocatorText(msg.content, emptyFallback),
            responsePreview,
        });
    }
    return items;
}

export type ChatQueryLocatorItem = {
    id: string;
    messageIndex: number;
    query: string;
    responsePreview: string;
};

function compactChatLocatorText(value: string | undefined, fallback: string): string {
    const compacted = (value || '')
        .replace(/```[\s\S]*?```/g, ' 代码内容 ')
        .replace(/[`*_#>~-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return compacted || fallback;
}

/** qiaodomayi / Codex 式当前会话问题定位横条（右侧短线）
 * 默认统一短灰线；悬停/点击才加亮波浪。不再跟滚动自动标记当前条。
 */
export const ChatConversationLocator = memo(function ChatConversationLocator({
    items,
    isDark,
    onJump,
    previewPlacement,
}: {
    items: ChatQueryLocatorItem[];
    isDark: boolean;
    onJump: (item: ChatQueryLocatorItem) => void;
    previewPlacement?: 'right';
}) {
    useUiLanguage();
    const [hoveredId, setHoveredId] = useState<string | null>(null);
    const markerRef = useRef<HTMLButtonElement | null>(null);
    const previewRef = useRef<HTMLDivElement | null>(null);

    const markerStep = items.length <= 1
        ? 0
        : Math.min(12, 240 / (items.length - 1));
    const centerOffset = (items.length - 1) / 2;
    const hoveredItem = items.find((item) => item.id === hoveredId) ?? null;
    const hoveredIndex = hoveredItem ? items.findIndex((item) => item.id === hoveredItem.id) : -1;
    const getMarkerTop = (index: number) => (index - centerOffset) * markerStep;
    const hoveredTop = hoveredIndex >= 0 ? getMarkerTop(hoveredIndex) : 0;

    useLayoutEffect(() => {
        if (!hoveredItem || previewPlacement !== 'right' || !previewRef.current) return;
        const update = () => {
            const marker = markerRef.current;
            const preview = previewRef.current;
            if (!marker || !preview) return;
            const rect = marker.getBoundingClientRect();
            const edge = 8, gap = 12;
            const spaceRight = window.innerWidth - rect.right - gap - edge;
            const onRight = spaceRight >= 200;
            const width = Math.min(360, onRight ? spaceRight : window.innerWidth - edge * 2);
            preview.style.width = `${width}px`;
            preview.style.left = `${onRight ? rect.right + gap : Math.max(edge, rect.left - gap - width)}px`;
            preview.style.top = `${Math.max(edge, Math.min(rect.top + rect.height / 2 - preview.offsetHeight / 2, window.innerHeight - edge - preview.offsetHeight))}px`;
        };
        update();
        let frame = 0;
        const follow = () => { update(); frame = requestAnimationFrame(follow); };
        frame = requestAnimationFrame(follow);
        return () => cancelAnimationFrame(frame);
    }, [hoveredItem, previewPlacement]);

    if (items.length < 2) return null;

    const preview = hoveredItem ? <div
        ref={previewRef}
        className="sketch-chat-query-preview"
        style={previewPlacement === 'right' ? undefined : { top: `calc(50% + ${hoveredTop}px)` }}
        aria-hidden="true"
    >
        <div className="sketch-chat-query-preview-title">{hoveredItem.query}</div>
        <div className="sketch-chat-query-preview-response">{hoveredItem.responsePreview}</div>
    </div> : null;

    return (
        <nav
            className={`sketch-chat-query-locator ${isDark ? 'sketch-chat-query-locator-dark' : ''}`}
            aria-label={tUi("对话问题定位")}
        >
            {items.map((item, index) => {
                const markerTop = getMarkerTop(index);
                return (
                    <button
                        key={item.id}
                        type="button"
                        className="sketch-chat-query-marker"
                        style={{ top: `calc(50% + ${markerTop}px)` }}
                        aria-label={tUi("跳转到第 {0} 个问题：{1}", index + 1, item.query)}
                        onMouseEnter={event => { markerRef.current = event.currentTarget; setHoveredId(item.id); }}
                        onMouseLeave={() => setHoveredId((current) => current === item.id ? null : current)}
                        onFocus={event => { markerRef.current = event.currentTarget; setHoveredId(item.id); }}
                        onBlur={() => setHoveredId((current) => current === item.id ? null : current)}
                        onClick={() => onJump(item)}
                    >
                        <span className="sketch-chat-query-marker-line" aria-hidden="true" />
                    </button>
                );
            })}

            {preview && (previewPlacement === 'right'
                ? createPortal(<div className={`sketch-chat-query-portal ${isDark ? 'sketch-chat-query-locator-dark' : ''}`}>{preview}</div>, document.body)
                : preview)}
        </nav>
    );
});

