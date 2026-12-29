import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { useCompactPromptParams } from '../../../utils/compactPromptParams';


export type GenToolbarParamsFoldProps = {
    summary: string;
    children: React.ReactNode;
};

const FOLD_ANIM_MS = 320;

function isInsideFoldOrMenu(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return Boolean(
        target.closest('[data-gen-params-fold]') ||
            target.closest('[data-gen-node-portal-dropdown]') ||
            target.closest('.node-dropdown-menu') ||
            target.closest('[data-qiaodoumayi-camera-panel]'),
    );
}

function isDropdownOptionClick(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    if (!target.closest('button')) return false;
    // 自定义 Key 还要接着选发送地址，这一下不能把底栏收回去
    if (target.closest('[data-keep-params-fold]')) return false;
    return Boolean(
        target.closest('.node-dropdown-menu') || target.closest('[data-gen-node-portal-dropdown]'),
    );
}

export function GenToolbarParamsFold({ summary, children }: GenToolbarParamsFoldProps) {
    const compact = useCompactPromptParams();
    return compact ? <CollapsibleParams summary={summary}>{children}</CollapsibleParams> : (
        <div className="qiaodoumayi-gen-params-fold" data-gen-params-fold="true">
            {children}
        </div>
    );
}

/** 底栏次级选项：··· 点开后在同一行展开，选完或点外面收回 */
function CollapsibleParams({ summary, children }: GenToolbarParamsFoldProps) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const [shown, setShown] = useState(false);
    const closeTimerRef = useRef(0);

    useEffect(() => {
        if (open) {
            setShown(true);
            return;
        }
        closeTimerRef.current = window.setTimeout(() => setShown(false), FOLD_ANIM_MS);
        return () => window.clearTimeout(closeTimerRef.current);
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: PointerEvent) => {
            if (isInsideFoldOrMenu(event.target)) return;
            setOpen(false);
        };
        const onClick = (event: MouseEvent) => {
            if (!isDropdownOptionClick(event.target)) return;
            setOpen(false);
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('click', onClick, true);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('click', onClick, true);
        };
    }, [open]);

    return (
        <div
            className="qiaodoumayi-gen-params-fold"
            data-gen-params-fold="true"
            data-open={open ? 'true' : undefined}
        >
            {shown ? null : (
                <button
                    type="button"
                    className="node-dropdown-button qiaodoumayi-gen-params-fold-trigger"
                    aria-expanded={false}
                    title={summary}
                    aria-label={tUi("展开参数")}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                        e.stopPropagation();
                        setOpen(true);
                    }}
                >
                    <MoreHorizontal size={14} strokeWidth={2} className="qiaodoumayi-gen-params-fold-icon" aria-hidden />
                </button>
            )}
            {shown ? (
                <div
                    className="qiaodoumayi-gen-params-fold-tray"
                    data-gen-params-fold-panel="true"
                    data-state={open ? 'open' : 'closing'}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {children}
                </div>
            ) : null}
        </div>
    );
}
