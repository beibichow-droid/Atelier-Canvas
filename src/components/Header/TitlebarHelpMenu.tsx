import { useState } from 'react';
import { CanvasHelpPanel } from '../UI/CanvasHelpPanel';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function TitlebarHelpMenu({ isDark }: { isDark: boolean }) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    return (
        <>
            <button
                type="button"
                className="desktop-titlebar-menu-btn"
                aria-haspopup="dialog"
                aria-expanded={open}
                title={open ? tUi("收起帮助") : tUi("显示帮助")}
                onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setOpen((value) => !value);
                }}
                onDoubleClick={(event) => event.stopPropagation()}
            >
                {tUi("帮助")}</button>
            <CanvasHelpPanel
                isDark={isDark}
                isExpanded={open}
                onClose={() => setOpen(false)}
            />
        </>
    );
}
