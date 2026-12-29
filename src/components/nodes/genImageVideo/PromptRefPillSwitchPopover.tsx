import React from 'react';
import { Music } from 'lucide-react';
import { REF_PILL_SWITCH_POPOVER_SELECTOR } from '../../UI/PromptTextareaWithAssetAtMention';
import { asElementRef } from '../../../utils/asElementRef';
import type { PromptReferenceDisplayItem } from '../../../utils/referenceStripAtTag';
import { formatPromptReferencePillDisplayLabel, referenceStripTypeLabel } from '../../../utils/referenceStripAtTag';
import { isReferenceStripPosterImage } from '../../../utils/connectedReferenceStripUtils';
import {
    recoverCompactUiThumbnailImage,
    resolveCompactUiThumbnailUrl,
} from '../../../utils/ossThumbLodUrl';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export { REF_PILL_SWITCH_POPOVER_SELECTOR };

function SlotThumb({ item, isDark }: { item: PromptReferenceDisplayItem; isDark: boolean }) {
    useUiLanguage();
    const safeThumb =
        item.thumbSrc && isReferenceStripPosterImage(item.thumbSrc, item.mediaType)
            ? item.thumbSrc
            : undefined;
    if (safeThumb) {
        return (
            <img
                src={resolveCompactUiThumbnailUrl(safeThumb)}
                alt=""
                className="h-7 w-7 shrink-0 rounded object-cover border border-white/10"
                draggable={false}
                onError={(event) => {
                    recoverCompactUiThumbnailImage(event.currentTarget);
                }}
            />
        );
    }
    if (item.mediaType === 'audio') {
        return (
            <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded ${
                    isDark ? 'bg-[#1f1f1f] text-zinc-300' : 'bg-zinc-100 text-zinc-600'
                }`}
            >
                <Music size={12} aria-hidden />
            </div>
        );
    }
    return (
        <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded text-[9px] ${
                isDark ? 'bg-[#1f1f1f] text-zinc-400' : 'bg-zinc-100 text-zinc-500'
            }`}
        >
            {item.mediaType === 'video' ? '▶' : tUi("图")}
        </div>
    );
}

export type PromptRefPillSwitchPopoverProps = {
    isDark: boolean;
    anchorRect: DOMRect;
    items: PromptReferenceDisplayItem[];
    currentPosition1Based: number;
    onSelectSlot: (position1Based: number) => void;
    onPointerDownCapture: (e: React.PointerEvent) => void;
    onPointerDown?: (e: React.PointerEvent) => void;
    onMouseDown: (e: React.MouseEvent) => void;
    popoverRef?: React.RefObject<HTMLDivElement | null>;
};

export function PromptRefPillSwitchPopover({
    isDark,
    anchorRect,
    items,
    currentPosition1Based,
    onSelectSlot,
    onPointerDownCapture,
    onPointerDown,
    onMouseDown,
    popoverRef,
}: PromptRefPillSwitchPopoverProps) {
    useUiLanguage();
    const left = anchorRect.left + anchorRect.width / 2;
    const top = anchorRect.top - 6;

    return (
        <div
            ref={asElementRef(popoverRef)}
            data-ref-pill-switch-popover
            className={`fixed z-[10450] min-w-[108px] overflow-hidden rounded-lg border py-1 shadow-xl ${
                isDark ? 'border-zinc-600 bg-[#1f1f1f] text-zinc-100' : 'border-zinc-300 bg-white text-zinc-900'
            }`}
            style={{
                left,
                top,
                transform: 'translate(-50%, -100%)',
            }}
            onPointerDownCapture={onPointerDownCapture}
            onPointerDown={onPointerDown}
            onMouseDown={onMouseDown}
        >
            {items.map((item) => {
                const selected = item.position1Based === currentPosition1Based;
                const label = formatPromptReferencePillDisplayLabel(
                    item.mediaType,
                    item.position1Based,
                    item.displayLabel || item.nodeName,
                    items,
                );
                return (
                    <button
                        key={item.position1Based}
                        type="button"
                        title={`@${referenceStripTypeLabel(item.mediaType, item.position1Based, items)} ${label}`}
                        onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onSelectSlot(item.position1Based);
                        }}
                        className={`mx-1 flex w-[calc(100%-8px)] items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                            selected
                                ? isDark
                                    ? 'border border-zinc-500/80 bg-zinc-800'
                                    : 'border border-zinc-300 bg-zinc-100'
                                : isDark
                                  ? 'border border-transparent hover:bg-zinc-800/80'
                                  : 'border border-transparent hover:bg-zinc-50'
                        }`}
                    >
                        <SlotThumb item={item} isDark={isDark} />
                        <span className="min-w-0 truncate font-medium">{label}</span>
                    </button>
                );
            })}
        </div>
    );
}
