import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { CanvasNode } from '../../../types';
import {
    buildCompactGenResultRemovalPatch,
    buildCompactGenResultSelectionPatch,
    getCompactGenResultEntries,
    type CompactGenResultEntry,
} from '../../../utils/compactGenVersions';
import {
    COMPACT_RESULT_FAN_MS,
    compactResultDisplaySize,
    compactResultExpandCards,
    isCompactResultsExpanded,
} from './compactResultExpandLayout';
import { GenResultExpandCard } from './GenResultExpandCard';

type GenResultGalleryProps = {
    node: CanvasNode;
    isVideoNode: boolean;
    isDark: boolean;
    updateNode: (id: string, patch: Partial<CanvasNode>) => void;
    onViewResult?: (entry: CompactGenResultEntry, card: HTMLElement) => void;
    onApplyResult?: (entry: CompactGenResultEntry) => void;
};

export function GenResultGallery({
    node,
    isVideoNode,
    isDark,
    updateNode,
    onViewResult,
    onApplyResult,
}: GenResultGalleryProps) {
    const entries = useMemo(() => getCompactGenResultEntries(node), [node]);
    const hasMultipleEntries = entries.length > 1;
    const activeIndex = Math.min(
        Math.max(0, Number((node.settings as Record<string, unknown> | undefined)?.activeGenerationVersionIndex ?? 0)),
        Math.max(0, entries.length - 1),
    );
    const expanded = isCompactResultsExpanded(node.settings as Record<string, unknown> | undefined);
    const nodeRef = useRef(node);
    nodeRef.current = node;
    const toggleButtonRef = useRef<HTMLButtonElement>(null);
    const wrapperElRef = useRef<HTMLElement | null>(null);
    const [poseExpanded, setPoseExpanded] = useState(expanded && hasMultipleEntries);
    const [exiting, setExiting] = useState(false);
    const mountedRef = useRef(false);
    const prevExpandedRef = useRef(expanded && hasMultipleEntries);
    useLayoutEffect(() => {
        const isExpandedGallery = expanded && hasMultipleEntries;
        const wasExpandedGallery = prevExpandedRef.current;
        prevExpandedRef.current = isExpandedGallery;

        if (!mountedRef.current) {
            mountedRef.current = true;
            setPoseExpanded(isExpandedGallery);
            return;
        }
        if (!hasMultipleEntries) {
            wrapperElRef.current?.removeAttribute('data-compact-results-exiting');
            setExiting(false);
            setPoseExpanded(false);
            return;
        }
        if (isExpandedGallery) {
            wrapperElRef.current?.removeAttribute('data-compact-results-exiting');
            setExiting(false);
            setPoseExpanded(false);
            let raf2 = 0;
            const raf1 = window.requestAnimationFrame(() => {
                raf2 = window.requestAnimationFrame(() => setPoseExpanded(true));
            });
            return () => {
                window.cancelAnimationFrame(raf1);
                window.cancelAnimationFrame(raf2);
            };
        }
        if (!wasExpandedGallery) {
            wrapperElRef.current?.removeAttribute('data-compact-results-exiting');
            setExiting(false);
            setPoseExpanded(false);
            return;
        }
        const wrapper = toggleButtonRef.current?.closest<HTMLElement>('.node-wrapper') ?? wrapperElRef.current;
        wrapperElRef.current = wrapper;
        wrapper?.setAttribute('data-compact-results-exiting', 'true');
        setPoseExpanded(false);
        setExiting(true);
        const timer = window.setTimeout(() => {
            setExiting(false);
            wrapper?.removeAttribute('data-compact-results-exiting');
        }, COMPACT_RESULT_FAN_MS);
        return () => {
            window.clearTimeout(timer);
            wrapper?.removeAttribute('data-compact-results-exiting');
        };
    }, [expanded, hasMultipleEntries]);

    if (!hasMultipleEntries) return null;

    const alts = entries
        .map((entry, index) => ({ entry, index }))
        .filter((item) => item.index !== activeIndex);
    const animating = expanded || exiting || poseExpanded;
    const visibleAlts = animating ? alts : [];

    const fallbackSize = { width: node.width, height: node.height };
    const expandCards = compactResultExpandCards(
        alts.map((alt) => compactResultDisplaySize(alt.entry, fallbackSize)),
        entries.length,
        compactResultDisplaySize(entries[activeIndex], fallbackSize),
    );

    const useResult = (index: number) => {
        const patch = buildCompactGenResultSelectionPatch(nodeRef.current, index);
        if (patch) updateNode(nodeRef.current.id, patch);
    };

    const removeFromNodeDisplay = (index: number) => {
        const patch = buildCompactGenResultRemovalPatch(nodeRef.current, index);
        if (patch) updateNode(nodeRef.current.id, patch);
    };

    const toggleExpanded = () => {
        const current = nodeRef.current;
        const nextExpanded = !isCompactResultsExpanded(current.settings as Record<string, unknown> | undefined);
        updateNode(current.id, {
            settings: {
                ...(current.settings || {}),
                compactResultsExpanded: nextExpanded,
            },
        });
    };

    return (
        <>
            <button
                ref={toggleButtonRef}
                type="button"
                aria-expanded={expanded}
                data-compact-results-expanded={expanded ? 'true' : undefined}
                aria-label={(expanded ? '收起' : '展开') + (isVideoNode ? '视频' : '图片') + '，共' + entries.length + '项'}
                className="absolute right-2 top-2 z-[55] flex h-7 items-center gap-0.5 rounded-full border border-white/10 bg-black/55 px-2.5 text-[11px] font-semibold text-white shadow-lg backdrop-blur-md transition hover:bg-black/75"
                onPointerDown={(event) => event.stopPropagation()}
                onMouseDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    toggleExpanded();
                }}
            >
                <span>{entries.length}</span>
                {expanded ? <ChevronUp size={12} strokeWidth={2.2} /> : <ChevronDown size={12} strokeWidth={2.2} />}
            </button>
            {visibleAlts.map((item, altIndex) => {
                const pos = expandCards[altIndex] || {
                    x: 0,
                    y: 0,
                    width: fallbackSize.width,
                    height: fallbackSize.height,
                };
                return (
                    <GenResultExpandCard
                        key={item.entry.id}
                        entry={item.entry}
                        left={pos.x}
                        top={pos.y}
                        width={pos.width}
                        height={pos.height}
                        isDark={isDark}
                        expanded={poseExpanded}
                        fanIndex={altIndex}
                        onUse={() => useResult(item.index)}
                        onRemove={() => removeFromNodeDisplay(item.index)}
                        onView={onViewResult ? (card) => onViewResult(item.entry, card) : undefined}
                        onApply={onApplyResult ? () => onApplyResult(item.entry) : undefined}
                    />
                );
            })}
        </>
    );
}
