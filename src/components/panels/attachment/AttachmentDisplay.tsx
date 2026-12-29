import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    attachmentChipLabel,
    attachmentId,
    normalizeKind,
    tokenizeText,
    videoPosterFrameUrl,
    type ChatDisplayAttachment,
    type MentionToken,
} from '../../../utils/chatAttachmentDisplay';
import './qiaodoumayi-attachment.css';

function PlaceholderIcon({ size = 18 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" style={{ opacity: 0.6 }}>
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <circle cx="8.5" cy="10" r="1.4" />
            <path d="m21 16-4.5-4.5L9 19" />
        </svg>
    );
}

function FadeScrollRow({ children }: { children: React.ReactNode }) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [overflowing, setOverflowing] = useState(false);
    const [atStart, setAtStart] = useState(true);
    const [atEnd, setAtEnd] = useState(true);
    const measure = useCallback(() => {
        const el = ref.current;
        if (!el) return;
        setOverflowing(el.scrollWidth > el.clientWidth + 1);
        setAtStart(el.scrollLeft <= 1);
        setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
    }, []);
    useEffect(() => {
        measure();
        const el = ref.current;
        if (!el) return;
        el.addEventListener('scroll', measure, { passive: true });
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => {
            el.removeEventListener('scroll', measure);
            observer.disconnect();
        };
    }, [measure, children]);
    return (
        <div className="qiaodoumayi-fade-row">
            {overflowing && !atStart ? <div className="qiaodoumayi-fade-mask is-start" aria-hidden="true" /> : null}
            {overflowing && !atEnd ? <div className="qiaodoumayi-fade-mask is-end" aria-hidden="true" /> : null}
            <div ref={ref} className="qiaodoumayi-fade-row-scroller">{children}</div>
        </div>
    );
}

function ChipThumbnail({ thumb, label }: { thumb?: string; label: string }) {
    const [failed, setFailed] = useState(false);
    if (!thumb?.trim() || failed) return <PlaceholderIcon size={14} />;
    return (
        <img
            src={thumb}
            alt={label}
            style={{ width: 14, height: 14, borderRadius: 3, objectFit: 'cover', flexShrink: 0 }}
            onError={() => setFailed(true)}
        />
    );
}

function InlineChip({
    label,
    thumb,
    title,
    onClick,
}: {
    label: string;
    thumb?: string;
    title?: string;
    onClick?: () => void;
}) {
    const inner = (
        <span className="qiaodoumayi-chip-inner">
            <ChipThumbnail thumb={thumb} label={label} />
            <span className="qiaodoumayi-chip-label">{label}</span>
        </span>
    );
    if (onClick) {
        return (
            <button type="button" className="qiaodoumayi-chip is-button" title={title || label} onClick={onClick}>
                {inner}
            </button>
        );
    }
    return (
        <span className="qiaodoumayi-chip" title={title || label}>
            {inner}
        </span>
    );
}

export function AttachmentThumb({ attachment, onClick }: { attachment: ChatDisplayAttachment; onClick?: () => void }) {
    const kind = normalizeKind(attachment);
    const src = attachment.poster || attachment.src;
    const hasVisual = Boolean(src);
    const [failed, setFailed] = useState(false);
    const className = `qiaodoumayi-attach-thumb${hasVisual && !failed ? ' has-visual' : ''}${onClick ? ' is-button' : ''}`;
    const inner = !src || failed ? (
        <PlaceholderIcon />
    ) : kind === 'video' && !attachment.poster ? (
        <video src={videoPosterFrameUrl(src)} muted playsInline preload="metadata" onError={() => setFailed(true)} />
    ) : (
        <img src={src} alt="" onError={() => setFailed(true)} />
    );
    if (onClick) {
        return <button type="button" className={className} onClick={onClick}>{inner}</button>;
    }
    return <div className={className}>{inner}</div>;
}

export type MentionNodeInfo = { id: string; title?: string; thumb?: string };

export function MessageThumbRow({
    nodeIds,
    attachments,
    nodeInfoMap,
}: {
    nodeIds?: readonly string[] | null;
    attachments?: readonly ChatDisplayAttachment[] | null;
    nodeInfoMap?: ReadonlyMap<string, MentionNodeInfo>;
    onLocateNode?: (nodeId: string) => void;
}) {
    const nodes = nodeIds && nodeIds.length > 0 ? nodeIds : [];
    const items = attachments && attachments.length > 0 ? attachments : [];
    if (nodes.length === 0 && items.length === 0) return null;
    return (
        <FadeScrollRow>
            {nodes.map((id) => {
                const info = nodeInfoMap?.get(id);
                return (
                    <AttachmentThumb
                        key={id}
                        attachment={{ src: info?.thumb || '', type: 'image', fileName: info?.title, fileId: id }}
                    />
                );
            })}
            {items.map((attachment) => (
                <AttachmentThumb key={attachment.fileId || attachment.src} attachment={attachment} />
            ))}
        </FadeScrollRow>
    );
}

function MentionNode({
    token,
    attachmentsById,
    nodeInfoMap,
}: {
    token: MentionToken;
    attachmentsById?: ReadonlyMap<string, ChatDisplayAttachment>;
    nodeInfoMap?: ReadonlyMap<string, MentionNodeInfo>;
    onLocateNode?: (nodeId: string) => void;
}) {
    if (token.kind === 'file_ref') {
        const attachment = attachmentsById?.get(token.value);
        return (
            <InlineChip
                label={attachment ? attachmentChipLabel(attachment) : `file_${token.value.slice(0, 6)}`}
                thumb={attachment?.poster || attachment?.src}
                title={attachment?.fileName || attachment?.src}
            />
        );
    }
    if (token.kind === 'node' || token.kind === 'node_id') {
        const info = nodeInfoMap?.get(token.value);
        return (
            <InlineChip
                label={info?.title || `node_${token.value.slice(0, 6)}`}
                thumb={info?.thumb}
                title={info?.title || token.value}
            />
        );
    }
    return <>{token.raw}</>;
}

export function MentionText({
    text,
    attachmentsById,
    nodeInfoMap,
    onLocateNode,
}: {
    text: string;
    attachmentsById?: ReadonlyMap<string, ChatDisplayAttachment>;
    nodeInfoMap?: ReadonlyMap<string, MentionNodeInfo>;
    onLocateNode?: (nodeId: string) => void;
}) {
    const segments = useMemo(() => tokenizeText(text), [text]);
    if (!text) return null;
    return (
        <span className="qiaodoumayi-mention-body">
            {segments.map((segment, index) =>
                segment.kind === 'text' ? (
                    <React.Fragment key={`t${index}`}>{segment.text}</React.Fragment>
                ) : (
                    <MentionNode
                        key={`m${index}`}
                        token={segment.token}
                        attachmentsById={attachmentsById}
                        nodeInfoMap={nodeInfoMap}
                    />
                ),
            )}
        </span>
    );
}

export function indexAttachmentMap(attachments: readonly ChatDisplayAttachment[]): Map<string, ChatDisplayAttachment> {
    const byId = new Map<string, ChatDisplayAttachment>();
    for (const attachment of attachments) {
        const id = attachmentId(attachment);
        if (id) byId.set(id, attachment);
    }
    return byId;
}
