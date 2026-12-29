import React from 'react';
import { Layers, Loader2 } from 'lucide-react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


type LayerSplitMenuItemProps = {
    isDark?: boolean;
    active?: boolean;
    processing?: boolean;
    onCustom: () => void;
    menuItemClass: (active?: boolean) => string;
};

/** 工具栏「图层分解」：打开自定义框选面板 */
export function LayerSplitMenuItem({
    active = false,
    processing = false,
    onCustom,
    menuItemClass,
}: LayerSplitMenuItemProps) {
    useUiLanguage();
    return (
        <button
            type="button"
            disabled={processing}
            className={menuItemClass(active)}
            onClick={(e) => {
                e.stopPropagation();
                if (processing) return;
                onCustom();
            }}
        >
            {processing ? (
                <Loader2 size={14} className="shrink-0 animate-spin" />
            ) : (
                <Layers size={14} className="shrink-0" />
            )}
            <span className="flex-1">{processing ? tUi("图层分解中…") : active ? tUi("关闭图层分解") : tUi("图层分解")}</span>
        </button>
    );
}
