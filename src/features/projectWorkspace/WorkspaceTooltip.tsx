import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import './workspaceTooltip.css';

/** 只给纯图标按钮加提示；带文字的按钮本身就能看懂。 */
const TARGETS = [
    '.pw-action', '.pw-icon-btn', '.pw-tab__close', '.pw-tabs__nav', '.pw-board__controls button', '.pw-zoom button',
    '.pw-icon-tools .harness-composer-action', '.pw-harness-composer .harness-composer-action.is-icon', '.pw-send-white',
    '.pw-history__delete', '.pw-ref-chip button', '.studio-harness-icon-tools .harness-composer-action', '[data-pw-tip]',
].join(',');
const DELAY_MS = 350;

type Tip = { text: string; x: number; y: number; below: boolean };

/**
 * 工作台统一的悬停提示（Flova 样式：深色圆角气泡，按钮上方居中）。
 * 全局已去掉原生 title，这里读按钮的 aria-label / data-pw-tip。一个监听覆盖整个工作台，不给每个按钮包组件。
 */
export function WorkspaceTooltip({ rootRef }: { rootRef: RefObject<HTMLElement> }) {
    const [tip, setTip] = useState<Tip | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>();
    const current = useRef<Element | null>(null);

    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        const hide = () => { clearTimeout(timer.current); current.current = null; setTip(null); };
        const over = (event: PointerEvent) => {
            if (event.pointerType === 'touch') return;
            const target = (event.target as Element | null)?.closest(TARGETS);
            if (!target || !root.contains(target)) { if (current.current) hide(); return; }
            if (target === current.current) return;
            hide();
            current.current = target;
            timer.current = setTimeout(() => {
                const text = target.getAttribute('data-pw-tip') || target.getAttribute('aria-label') || '';
                if (!text || !target.isConnected || (target as HTMLButtonElement).getAttribute('aria-expanded') === 'true') return;
                const rect = target.getBoundingClientRect();
                const below = rect.top < 44;
                setTip({ text, x: rect.left + rect.width / 2, y: below ? rect.bottom + 8 : rect.top - 8, below });
            }, DELAY_MS);
        };
        root.addEventListener('pointerover', over);
        root.addEventListener('pointerleave', hide);
        root.addEventListener('pointerdown', hide, true);
        window.addEventListener('scroll', hide, true);
        window.addEventListener('keydown', hide);
        return () => {
            hide();
            root.removeEventListener('pointerover', over);
            root.removeEventListener('pointerleave', hide);
            root.removeEventListener('pointerdown', hide, true);
            window.removeEventListener('scroll', hide, true);
            window.removeEventListener('keydown', hide);
        };
    }, [rootRef]);

    if (!tip) return null;
    return createPortal(
        <div className={`pw-tooltip${tip.below ? ' is-below' : ''}`} role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>,
        document.body,
    );
}
