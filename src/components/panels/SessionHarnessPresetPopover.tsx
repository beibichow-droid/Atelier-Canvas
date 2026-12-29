import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Layers } from 'lucide-react';
import { FloatingPortalMenu } from '../UI/FloatingPortalMenu';
import { truncateLabelHead3 } from '../../config/api.constants';
import {
    listSessionPresetChoices,
    SESSION_PRESETS_CHANGED,
} from '../../utils/sessionHarness';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function SessionHarnessPresetPopover({
    value,
    onChange,
    isDark = false,
    disabled = false,
    labelLimit,
    iconOnly = false,
}: {
    value: string;
    onChange: (id: string) => void;
    isDark?: boolean;
    disabled?: boolean;
    labelLimit?: number;
    /** 只显示图标，点开后在菜单里看当前模式和其他选项。 */
    iconOnly?: boolean;
}) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const [revision, setRevision] = useState(0);
    const anchorRef = useRef<HTMLButtonElement>(null);
    const choices = useMemo(() => listSessionPresetChoices(), [revision]);
    const current = choices.find((item) => item.id === value) || choices[0];
    const currentTitle = current ? (current.builtin ? tUi(current.title) : current.title) : tUi('标准模式');
    const currentDescription = current ? (current.builtin ? tUi(current.description) : current.description) : tUi('会话预设');

    useEffect(() => {
        const refresh = () => setRevision((item) => item + 1);
        window.addEventListener(SESSION_PRESETS_CHANGED, refresh);
        return () => window.removeEventListener(SESSION_PRESETS_CHANGED, refresh);
    }, []);

    useEffect(() => {
        if (!open) return;
        const onDoc = (event: MouseEvent) => {
            const el = event.target as Element | null;
            if (!el || anchorRef.current?.contains(el) || el.closest('[data-session-harness-preset]')) return;
            setOpen(false);
        };
        document.addEventListener('mousedown', onDoc, true);
        return () => document.removeEventListener('mousedown', onDoc, true);
    }, [open]);

    return (
        <div className="relative shrink-0 overflow-visible">
            <button
                ref={anchorRef}
                disabled={disabled}
                type="button"
                title={`${currentTitle} · ${currentDescription}`}
                aria-label={iconOnly ? tUi('对话模式：{0}', currentTitle) : undefined}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setOpen((next) => !next);
                }}
                className={`node-dropdown-button sketch-chat-local-skill-perm-trigger flex items-center gap-1 px-1.5 text-xs outline-none ${
                    isDark ? 'text-zinc-200' : 'text-zinc-700'
                } ${open ? 'node-dropdown-button--open' : ''}`}
            >
                <Layers size={14} />
                {iconOnly ? null : <>
                    <span className="truncate">{labelLimit && !current?.builtin ? truncateLabelHead3(currentTitle, labelLimit) : currentTitle}</span>
                    <ChevronDown size={12} className={`shrink-0 opacity-60 transition-transform ${open ? 'rotate-180' : ''}`} />
                </>}
            </button>
            <FloatingPortalMenu
                open={open}
                anchorRef={anchorRef}
                isDark={isDark}
                placement="above"
                align="left"
                gap={4}
                unstyled
                zIndex={10200}
                dataPortalAttr="data-session-harness-preset"
                className={`sketch-chat-local-skill-perm-panel session-harness-preset-panel ${isDark ? 'is-dark' : ''}`}
            >
                {choices.map((item) => {
                    const selected = item.id === current?.id;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            className={`sketch-chat-local-skill-perm-option ${selected ? 'is-selected' : ''}`}
                            onClick={() => {
                                onChange(item.id);
                                setOpen(false);
                            }}
                        >
                            <Layers size={14} className="sketch-chat-local-skill-perm-icon" />
                            <span className="min-w-0 flex-1">
                                <span className="sketch-chat-local-skill-perm-title">{item.builtin ? tUi(item.title) : item.title}</span>
                            </span>
                            {selected ? <Check size={14} className="sketch-chat-local-skill-perm-check" /> : null}
                        </button>
                    );
                })}
            </FloatingPortalMenu>
        </div>
    );
}
