import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

interface PromptComposerPopupProps {
    open: boolean;
    isDark: boolean;
    onClose: () => void;
    children: React.ReactNode;
}

/** 画布上的「点外面收起面板」要跳过这个弹层，否则一点击编辑区就会把节点收成空壳。 */
export function isPromptComposerPopupEventTarget(target: EventTarget | null): boolean {
    const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
    return !!el?.closest('[data-prompt-composer-popup]');
}

function focusPopupEditor(root: HTMLElement | null) {
    const editor = root?.querySelector<HTMLElement>('[data-prompt-editor-area="true"]');
    if (!editor || document.activeElement === editor) return;
    editor.focus({ preventScroll: true });
}

/** 点放大后：编辑界面居中。里面可以改字；点遮罩或 Esc 才收起，并回到原来的节点。 */
export const PromptComposerPopup: React.FC<PromptComposerPopupProps> = ({
    open,
    onClose,
    children,
}) => {
    useUiLanguage();
    const rootRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const frame = requestAnimationFrame(() => focusPopupEditor(rootRef.current));
        return () => cancelAnimationFrame(frame);
    }, [open]);
    useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            event.preventDefault();
            onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open || typeof document === 'undefined') return children;

    return createPortal(
        <div
            className="canvas-fullscreen-tool-modal prompt-composer-popup fixed inset-0 z-[10040]"
            data-prompt-composer-popup=""
            role="dialog"
            aria-modal="true"
            aria-label={tUi('展开编辑')}
            ref={rootRef}
        >
            <style>{`
                .prompt-composer-popup [data-prompt-shell="true"] {
                    height: min(52vh, 480px) !important;
                    min-height: 176px !important;
                    max-height: min(52vh, 480px) !important;
                    overflow: hidden !important;
                }
                .prompt-composer-popup [data-scrollable="true"] {
                    min-height: 0 !important;
                    overflow-x: hidden !important;
                    overflow-y: auto !important;
                    scrollbar-width: auto !important;
                    scrollbar-color: rgba(255, 255, 255, 0.45) rgba(255, 255, 255, 0.08);
                }
                .prompt-composer-popup [data-scrollable="true"]::-webkit-scrollbar {
                    display: block !important;
                    width: 14px !important;
                    height: 14px !important;
                }
                .prompt-composer-popup [data-scrollable="true"]::-webkit-scrollbar-track {
                    background: rgba(255, 255, 255, 0.08);
                }
                .prompt-composer-popup [data-scrollable="true"]::-webkit-scrollbar-thumb {
                    background: rgba(255, 255, 255, 0.45);
                    border-radius: 8px;
                    border: 3px solid transparent;
                    background-clip: padding-box;
                }
                .prompt-composer-popup [data-scrollable="true"]::-webkit-scrollbar-thumb:hover {
                    background: rgba(255, 255, 255, 0.62);
                    background-clip: padding-box;
                }
                .theme-light .prompt-composer-popup [data-scrollable="true"] {
                    scrollbar-color: rgba(0, 0, 0, 0.38) rgba(0, 0, 0, 0.08);
                }
                .theme-light .prompt-composer-popup [data-scrollable="true"]::-webkit-scrollbar-track {
                    background: rgba(0, 0, 0, 0.08);
                }
                .theme-light .prompt-composer-popup [data-scrollable="true"]::-webkit-scrollbar-thumb {
                    background: rgba(0, 0, 0, 0.38);
                }
                .theme-light .prompt-composer-popup [data-scrollable="true"]::-webkit-scrollbar-thumb:hover {
                    background: rgba(0, 0, 0, 0.52);
                }
                /* MJ 高级设置叠在提示词下面。提示词保持可滚动的一块，参数区吃掉剩余高度，整张卡片停在视口内。 */
                .prompt-composer-popup:has([data-mj-advanced="true"]) {
                    --mj-popup-prompt-h: clamp(128px, 24vh, 240px);
                }
                .prompt-composer-popup:has([data-mj-advanced="true"]) [data-gen-prompt-panel="true"] {
                    max-height: calc(100dvh - 3rem);
                    min-height: 0;
                    overflow: hidden;
                }
                .prompt-composer-popup:has([data-mj-advanced="true"]) [data-prompt-shell="true"] {
                    height: var(--mj-popup-prompt-h) !important;
                    min-height: 0 !important;
                    max-height: var(--mj-popup-prompt-h) !important;
                }
                .prompt-composer-popup [data-mj-advanced="true"] {
                    flex: 1 1 auto;
                    min-height: 0;
                    max-height: calc(100dvh - var(--mj-popup-prompt-h) - 15rem);
                    overflow-x: hidden;
                    overflow-y: auto;
                    overscroll-behavior: contain;
                    scrollbar-width: auto;
                    scrollbar-color: rgba(255, 255, 255, 0.45) rgba(255, 255, 255, 0.08);
                }
                .prompt-composer-popup [data-mj-advanced="true"]::-webkit-scrollbar {
                    width: 14px;
                    height: 14px;
                }
                .prompt-composer-popup [data-mj-advanced="true"]::-webkit-scrollbar-track {
                    background: rgba(255, 255, 255, 0.08);
                }
                .prompt-composer-popup [data-mj-advanced="true"]::-webkit-scrollbar-thumb {
                    background: rgba(255, 255, 255, 0.45);
                    border-radius: 8px;
                    border: 3px solid transparent;
                    background-clip: padding-box;
                }
                .prompt-composer-popup [data-mj-advanced="true"]::-webkit-scrollbar-thumb:hover {
                    background: rgba(255, 255, 255, 0.62);
                    background-clip: padding-box;
                }
                .theme-light .prompt-composer-popup [data-mj-advanced="true"] {
                    scrollbar-color: rgba(0, 0, 0, 0.38) rgba(0, 0, 0, 0.08);
                }
                .theme-light .prompt-composer-popup [data-mj-advanced="true"]::-webkit-scrollbar-track {
                    background: rgba(0, 0, 0, 0.08);
                }
                .theme-light .prompt-composer-popup [data-mj-advanced="true"]::-webkit-scrollbar-thumb {
                    background: rgba(0, 0, 0, 0.38);
                }
                .theme-light .prompt-composer-popup [data-mj-advanced="true"]::-webkit-scrollbar-thumb:hover {
                    background: rgba(0, 0, 0, 0.52);
                }
            `}</style>
            <div
                className="absolute inset-0 bg-black/55"
                aria-label={tUi('收起编辑')}
                onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.preventDefault();
                    event.stopPropagation();
                    onClose();
                }}
            />
            <div className="pointer-events-none absolute inset-0 z-[1] flex items-center justify-center p-6">
                <div
                    className="prompt-composer-popup-frame pointer-events-auto flex w-[min(860px,92vw)] min-h-0 max-h-[calc(100dvh-3rem)] flex-col overflow-hidden"
                    onPointerDown={(event) => event.stopPropagation()}
                    onMouseDown={(event) => event.stopPropagation()}
                    onWheel={(event) => event.stopPropagation()}
                >
                    {children}
                </div>
            </div>
        </div>,
        document.body,
    );
};
