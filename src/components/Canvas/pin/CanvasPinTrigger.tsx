import React, {
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
    PIN_COLORS,
    orderedPinIds,
    pinSelectorWidth,
    pinTooltip,
    type PinColorId,
    type PinToggleState,
} from '../../../utils/canvasColorPins';
import { clearPinsOnNodes, togglePinOnNodes } from '../../../stores/canvasPinActionsStore';
import {
    PIN_PRESENCE,
    buildPinDotItems,
    diffPinDotItems,
    pinDotsWidth,
    pinTriggerWidth,
    settlePinDotPresence,
    type PinDotItem,
} from './pinDotMotion';
import './canvasPin.css';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


const VIEWPORT_MARGIN = 16;
const SELECTOR_OFFSET = 8;

function findToolbarHost(trigger: HTMLElement): HTMLElement {
    const marked = trigger.closest('[data-canvas-pin-toolbar]');
    if (marked instanceof HTMLElement) return marked;
    const fallbacks = [
        '.text-node-rich-toolbar',
        '.input-node-fast-tooltip',
        '.box-select-toolbar-capsule',
        '[data-canvas-pin-ui="overlay"]',
    ];
    for (const selector of fallbacks) {
        const host = trigger.closest(selector);
        if (host instanceof HTMLElement) return host;
    }
    return trigger.parentElement instanceof HTMLElement ? trigger.parentElement : trigger;
}

function stopBubble(event: { stopPropagation: () => void }): void {
    event.stopPropagation();
}

function TagGlyph({ className = '' }: { className?: string }) {
    useUiLanguage();
    return (
        <svg
            aria-hidden
            className={className}
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
        >
            <path
                d="M2.4 8.85 8.85 2.4A1.6 1.6 0 0 1 10 2h3.2A.8.8 0 0 1 14 2.8V6a1.6 1.6 0 0 1-.4 1.15L7.15 13.6a1.2 1.2 0 0 1-1.7 0L2.4 10.55a1.2 1.2 0 0 1 0-1.7Z"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinejoin="round"
            />
            <circle cx="11.15" cy="4.85" r="0.85" fill="currentColor" />
        </svg>
    );
}

function usePinDotMotion(pinIds: readonly string[]) {
    const fingerprint = orderedPinIds(pinIds).join('|');
    const tags = useMemo(
        () => (fingerprint ? fingerprint.split('|') as PinColorId[] : []),
        [fingerprint],
    );
    const [items, setItems] = useState<PinDotItem[]>(() => buildPinDotItems(tags));

    useLayoutEffect(() => {
        setItems((prev) => diffPinDotItems(prev, tags));
    }, [fingerprint, tags]);

    const onTransitionSettled = useCallback((pinId: string) => {
        setItems((prev) => settlePinDotPresence(prev, pinId));
    }, []);

    return { items, onTransitionSettled, width: pinDotsWidth(tags.length) };
}

function PinDotStack({
    items,
    width,
    onTransitionSettled,
}: {
    items: readonly PinDotItem[];
    width: number;
    onTransitionSettled: (pinId: string) => void;
}) {
    useUiLanguage();
    if (!items.length) return null;
    return (
        <span aria-hidden className="canvas-pin-dot-stack" style={{ width }}>
            {items.map((item) => (
                <span
                    key={item.id}
                    className="canvas-pin-dot-presence"
                    data-pin-presence={item.presence}
                    data-enter-from-starting-style={item.enterFromStartingStyle ? 'true' : undefined}
                >
                    <PinMotionDot item={item} onTransitionSettled={onTransitionSettled} />
                </span>
            ))}
        </span>
    );
}

function PinMotionDot({
    item,
    onTransitionSettled,
}: {
    item: PinDotItem;
    onTransitionSettled: (pinId: string) => void;
}) {
    useUiLanguage();
    const ref = useRef<HTMLSpanElement | null>(null);

    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        el.style.translate = `${-item.offset}px 0px`;
        return () => {
            el.style.removeProperty('translate');
        };
    }, [item.offset]);

    useEffect(() => {
        const el = ref.current;
        if (!el || item.presence === PIN_PRESENCE.PRESENT) return undefined;
        const done = () => onTransitionSettled(item.id);
        el.addEventListener('transitionend', done);
        const timer = window.setTimeout(done, 400);
        return () => {
            el.removeEventListener('transitionend', done);
            window.clearTimeout(timer);
        };
    }, [item.id, item.presence, onTransitionSettled]);

    return (
        <span
            ref={ref}
            className="canvas-pin-dot"
            data-pin-color={item.id}
            data-pin-presence={item.presence}
            style={{ backgroundColor: item.hex }}
        />
    );
}

function usePinSelectorSession({
    open,
    onOpen,
    onClose,
}: {
    open: boolean;
    onOpen: () => void;
    onClose: () => void;
}) {
    const [source, setSource] = useState<'pointer' | 'keyboard'>('keyboard');

    return {
        autoFocusOnOpen: source === 'keyboard',
        onTriggerClick: (next: 'pointer' | 'keyboard') => {
            if (open) {
                onClose();
                return;
            }
            setSource(next);
            onOpen();
        },
    };
}

function measureVisualSlot(trigger: HTMLElement, rect: DOMRect): DOMRect {
    const slot = trigger.querySelector('[data-canvas-tag-trigger-visual-slot]');
    if (!(slot instanceof HTMLElement)) return rect;
    const tw = trigger.offsetWidth;
    const th = trigger.offsetHeight;
    const sw = slot.offsetWidth;
    const sh = slot.offsetHeight;
    if (tw > 0 && th > 0 && sw > 0 && sh > 0) {
        const width = sw * (rect.width / tw);
        const height = sh * (rect.height / th);
        return new DOMRect(
            rect.right - width,
            rect.top + slot.offsetTop * (rect.height / th),
            width,
            height,
        );
    }
    const side = Math.min(rect.width, rect.height);
    return new DOMRect(rect.right - side, rect.top, side, side);
}

function observeCanvasTransforms(el: HTMLElement | null, onChange: () => void): MutationObserver | null {
    if (!el || typeof MutationObserver === 'undefined') return null;
    const targets = [
        el.closest('.node-wrapper'),
        el.closest('.canvas-world'),
        document.getElementById('canvas-bg'),
    ].filter((node): node is HTMLElement => node instanceof HTMLElement);
    if (!targets.length) return null;
    const observer = new MutationObserver(onChange);
    for (const target of targets) {
        observer.observe(target, { attributes: true, attributeFilter: ['style', 'class'] });
    }
    return observer;
}

function useAnchoredPosition(
    selectorRef: React.RefObject<HTMLElement | null>,
    triggerRef: React.RefObject<HTMLElement | null>,
    open: boolean,
    preferBelow = true,
): boolean {
    const [positioned, setPositioned] = useState(false);
    const doneRef = useRef(false);
    const posRef = useRef<{ left: number; top: number } | null>(null);

    const measure = useCallback(() => {
        const selector = selectorRef.current;
        const trigger = triggerRef.current;
        if (!selector || !trigger) return;
        const size = { width: selector.offsetWidth || 260, height: selector.offsetHeight || 44 };
        const rect = trigger.getBoundingClientRect();
        const host = findToolbarHost(trigger);
        const hostRect = host.getBoundingClientRect();
        const anchor = measureVisualSlot(trigger, rect);
        const vw = document.documentElement.clientWidth || window.innerWidth;
        const vh = document.documentElement.clientHeight || window.innerHeight;
        const width = Math.min(size.width, Math.max(0, vw - VIEWPORT_MARGIN * 2));
        const maxLeft = Math.max(VIEWPORT_MARGIN, vw - VIEWPORT_MARGIN - width);
        const left = Math.min(
            Math.max(anchor.right - anchor.width / 2 - width / 2, VIEWPORT_MARGIN),
            maxLeft,
        );
        const above = hostRect.top - SELECTOR_OFFSET - size.height;
        const below = hostRect.bottom + SELECTOR_OFFSET;
        const fitsAbove = above >= VIEWPORT_MARGIN;
        const fitsBelow = below + size.height <= vh - VIEWPORT_MARGIN;
        const useBelow = preferBelow ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow;
        // 贴着整条工具栏外侧，绝不压住胶囊按钮。
        const top = useBelow ? below : above;
        const prev = posRef.current;
        if (prev?.left !== left || prev.top !== top) {
            selector.style.left = `${left}px`;
            selector.style.top = `${top}px`;
            posRef.current = { left, top };
        }
        if (!doneRef.current) {
            doneRef.current = true;
            setPositioned(true);
        }
    }, [preferBelow, selectorRef, triggerRef]);

    useLayoutEffect(() => {
        if (!open) {
            doneRef.current = false;
            posRef.current = null;
            setPositioned(false);
            return undefined;
        }
        measure();
        const observer = observeCanvasTransforms(triggerRef.current, measure);
        window.addEventListener('resize', measure);
        window.addEventListener('scroll', measure, true);
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', measure);
            window.removeEventListener('scroll', measure, true);
        };
    }, [measure, open, triggerRef]);

    return positioned;
}

function PinSwatchButton({
    colorId,
    hex,
    name,
    state,
    onToggle,
}: {
    colorId: PinColorId;
    hex: string;
    name: string;
    state: PinToggleState;
    onToggle: (colorId: PinColorId, state: PinToggleState) => void;
}) {
    useUiLanguage();
    const label = state === 'all' ? `移除“${name}”` : `添加“${name}”`;
    return (
        <button
            type="button"
            aria-label={tUi(label)}
            aria-pressed={state === 'partial' ? 'mixed' : state === 'all'}
            data-canvas-tag-state={state}
            className="canvas-pin-swatch group"
            onClick={(event) => {
                event.stopPropagation();
                onToggle(colorId, state);
            }}
        >
            <span aria-hidden className="relative h-7 w-7 shrink-0">
                {state === 'all' ? (
                    <span className="canvas-pin-ring canvas-pin-ring--active" />
                ) : (
                    <span className="canvas-pin-ring canvas-pin-ring--hover" />
                )}
                <span className="canvas-pin-swatch-dot" style={{ backgroundColor: hex }} />
                {state === 'partial' ? (
                    <span className="canvas-pin-indicator canvas-pin-indicator--partial">−</span>
                ) : null}
                <span className="canvas-pin-indicator canvas-pin-indicator--hover">
                    {state === 'all' ? '−' : '+'}
                </span>
            </span>
        </button>
    );
}

function PinSelector({
    isDark,
    selectorId,
    triggerRef,
    toggleStates,
    autoFocusOnOpen,
    preferBelow,
    onToggle,
    onClear,
    onClose,
}: {
    isDark: boolean;
    selectorId: string;
    triggerRef: React.RefObject<HTMLElement | null>;
    toggleStates: Record<PinColorId, PinToggleState>;
    autoFocusOnOpen: boolean;
    preferBelow?: boolean;
    onToggle: (colorId: PinColorId, state: PinToggleState) => void;
    onClear: () => void;
    onClose: () => void;
}) {
    useUiLanguage();
    const ref = useRef<HTMLDivElement | null>(null);
    const positioned = useAnchoredPosition(ref, triggerRef, true, preferBelow);

    useEffect(() => {
        if (autoFocusOnOpen) {
            ref.current?.querySelector('button')?.focus({ preventScroll: true });
        }
    }, [autoFocusOnOpen]);

    useEffect(() => {
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (!target) return;
            if (ref.current?.contains(target) || triggerRef.current?.contains(target)) return;
            const hadFocus = ref.current?.contains(document.activeElement) ?? false;
            onClose();
            if (hadFocus) {
                queueMicrotask(() => triggerRef.current?.focus({ preventScroll: true }));
            }
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('keydown', onKey);
        };
    }, [onClose, triggerRef]);

    return (
        <div
            ref={ref}
            id={selectorId}
            role="toolbar"
            aria-label={tUi("标签选择")}
            data-canvas-pin-ui="selector"
            data-testid="canvas-node-tag-selector"
            data-theme={isDark ? 'dark' : 'light'}
            className="canvas-pin-selector nodrag nopan"
            style={{
                left: 0,
                top: 0,
                width: pinSelectorWidth(),
                visibility: positioned ? 'visible' : 'hidden',
                zIndex: 10240,
            }}
            onClick={stopBubble}
            onContextMenu={stopBubble}
            onDoubleClick={stopBubble}
            onMouseDown={stopBubble}
            onMouseUp={stopBubble}
            onPointerDown={stopBubble}
            onPointerUp={stopBubble}
        >
            <button
                type="button"
                aria-label={tUi("全部清空")}
                className="canvas-pin-swatch canvas-pin-clear"
                onClick={(event) => {
                    event.stopPropagation();
                    onClear();
                }}
            >
                <span aria-hidden className="relative h-7 w-7 shrink-0">
                    <span className="canvas-pin-ring canvas-pin-ring--hover" />
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
                        <path
                            d="M3.2 8.7 8.7 3.2A1.2 1.2 0 0 1 9.55 2.85H12.2A.8.8 0 0 1 13 3.65v2.65a1.2 1.2 0 0 1-.35.85L7.3 12.8a1 1 0 0 1-1.4 0L3.2 10.1a1 1 0 0 1 0-1.4Z"
                            stroke="currentColor"
                            strokeWidth="1.35"
                            strokeLinejoin="round"
                        />
                        <path d="m4.15 4.15 7.7 7.7" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
                    </svg>
                </span>
            </button>
            {PIN_COLORS.map((color) => (
                <PinSwatchButton
                    key={color.id}
                    colorId={color.id}
                    hex={color.hex}
                    name={color.name}
                    state={toggleStates[color.id] ?? 'none'}
                    onToggle={onToggle}
                />
            ))}
        </div>
    );
}

export function CanvasPinTrigger({
    nodeIds,
    pins,
    toggleStates: toggleStatesProp,
    isDark,
    size = 'toolbar',
    className = '',
    placement = 'top',
}: {
    nodeIds: readonly string[];
    pins?: readonly string[];
    toggleStates?: Partial<Record<PinColorId, PinToggleState>>;
    isDark: boolean;
    size?: 'toolbar' | 'compact';
    className?: string;
    placement?: 'top' | 'bottom';
}) {
    useUiLanguage();
    const selectorId = useId();
    const [open, setOpen] = useState(false);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const displayPins = useMemo(() => {
        if (toggleStatesProp) {
            return PIN_COLORS
                .map((color) => color.id)
                .filter((id) => toggleStatesProp[id] === 'all');
        }
        return orderedPinIds(pins);
    }, [pins, toggleStatesProp]);
    const toggleStates = useMemo(() => {
        const next = Object.fromEntries(
            PIN_COLORS.map((color) => [color.id, 'none' as PinToggleState]),
        ) as Record<PinColorId, PinToggleState>;
        if (toggleStatesProp) {
            for (const color of PIN_COLORS) {
                next[color.id] = toggleStatesProp[color.id] ?? 'none';
            }
            return next;
        }
        for (const id of displayPins) next[id] = 'all';
        return next;
    }, [displayPins, toggleStatesProp]);
    const motion = usePinDotMotion(displayPins);
    const session = usePinSelectorSession({
        open,
        onOpen: () => setOpen(true),
        onClose: () => setOpen(false),
    });
    const tooltip = pinTooltip(displayPins);
    const hasTags = displayPins.length > 0;
    const customChrome = Boolean(className);
    const box = size === 'toolbar' ? 'w-11 h-11' : 'w-10 h-10';
    const visualWidth = pinTriggerWidth(displayPins.length);
    const minBox = size === 'compact' ? 40 : 44;
    const preferBelow = placement === 'bottom';

    if (!nodeIds.length) return null;

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                className={`group/pin-trigger relative inline-flex shrink-0 items-center justify-center rounded-full ${
                    customChrome
                        ? ''
                        : `${box} ${
                            open
                                ? isDark ? 'text-white' : 'text-zinc-900'
                                : isDark ? 'text-zinc-200' : 'text-zinc-700'
                        }`
                } ${className}`}
                style={{
                    width: Math.max(customChrome ? 40 : minBox, visualWidth + 8),
                    minWidth: customChrome ? 40 : minBox,
                }}
                data-canvas-pin-ui="trigger"
                data-pin-popover-open={String(open)}
                data-tip={tooltip}
                aria-label={tooltip}
                aria-expanded={open}
                aria-controls={selectorId}
                onClick={(event) => {
                    event.stopPropagation();
                    session.onTriggerClick(event.detail === 0 ? 'keyboard' : 'pointer');
                }}
                onMouseDown={stopBubble}
                onPointerDown={stopBubble}
            >
                <span
                    className="relative flex h-6 min-w-6 items-center justify-center"
                    data-canvas-tag-trigger-visual-slot=""
                    style={{ width: visualWidth }}
                >
                    <span
                        aria-hidden
                        className={`absolute inset-0 flex items-center justify-center transition-opacity duration-150 ${
                            hasTags ? 'opacity-0' : 'opacity-100'
                        } ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}
                        data-canvas-tag-trigger-glyph=""
                    >
                        <TagGlyph />
                    </span>
                    {motion.items.length ? (
                        <span
                            className="absolute top-1/2 flex -translate-y-1/2 items-center justify-end"
                            data-canvas-tag-trigger-dots=""
                            style={{ right: 5 }}
                        >
                            <PinDotStack
                                items={motion.items}
                                width={motion.width}
                                onTransitionSettled={motion.onTransitionSettled}
                            />
                        </span>
                    ) : null}
                </span>
            </button>
            {open && typeof document !== 'undefined'
                ? createPortal(
                    <PinSelector
                        isDark={isDark}
                        selectorId={selectorId}
                        triggerRef={triggerRef}
                        toggleStates={toggleStates}
                        autoFocusOnOpen={session.autoFocusOnOpen}
                        preferBelow={preferBelow}
                        onToggle={(colorId) => togglePinOnNodes(nodeIds, colorId)}
                        onClear={() => clearPinsOnNodes(nodeIds)}
                        onClose={() => setOpen(false)}
                    />,
                    document.body,
                )
                : null}
        </>
    );
}
