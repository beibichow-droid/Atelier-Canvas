import { Check, ChevronDown, Hand, ShieldCheck, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { WorkspaceAskMode } from './workspaceHarnessTypes';

const MODES: Array<{ value: WorkspaceAskMode; icon: typeof Zap; label: string; hint: string }> = [
    { value: 'direct', icon: Zap, label: '直接执行', hint: '生成和批量删除无需确认' },
    { value: 'when-needed', icon: Hand, label: '必要时询问', hint: '高消耗或批量删除前确认' },
    { value: 'before-generation', icon: ShieldCheck, label: '生成前询问', hint: '每次生成或批量删除前确认' },
];

/** 输入条左侧的执行方式。三种模式写进本轮 Agent 指令，实际确认走 Harness 的问题卡。 */
export function WorkspaceAskModeMenu({ value, onChange, isDark, disabled }: {
    value: WorkspaceAskMode; onChange: (mode: WorkspaceAskMode) => void; isDark: boolean; disabled?: boolean;
}) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const anchor = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!open) return;
        const down = (event: PointerEvent) => {
            const target = event.target as Element | null;
            if (anchor.current?.contains(target) || target?.closest('[data-pw-ask-menu]')) return;
            setOpen(false);
        };
        const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); anchor.current?.focus(); } };
        document.addEventListener('pointerdown', down, true);
        document.addEventListener('keydown', key);
        return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key); };
    }, [open]);
    const current = MODES.find(mode => mode.value === value) ?? MODES[1];
    const Icon = current.icon;
    return (
        <>
            <button ref={anchor} type="button" className="harness-composer-action" aria-haspopup="menu" aria-expanded={open}
                aria-label={tUi('执行方式：{0}', tUi(current.label))} disabled={disabled} onClick={() => setOpen(value => !value)}>
                <Icon size={14} /><span>{tUi(current.label)}</span><ChevronDown size={12} />
            </button>
            <FloatingPortalMenu open={open} anchorRef={anchor} isDark={isDark} placement="above" gap={8} unstyled zIndex={10250} minWidth={0}
                dataPortalAttr="data-pw-ask-menu" className={`harness-picker pw-ask-menu ${isDark ? 'is-dark' : ''}`}>
                <div role="menu" aria-label={tUi('权限模式')}>
                    <div className="harness-picker-head"><span>{tUi('权限模式')}</span></div>
                    {MODES.map(mode => {
                        const ModeIcon = mode.icon;
                        const checked = mode.value === current.value;
                        return (
                            <button key={mode.value} type="button" role="menuitemradio" aria-checked={checked} className="harness-picker-option pw-ask-option"
                                onClick={() => { onChange(mode.value); setOpen(false); }}>
                                <ModeIcon size={14} />
                                <span><strong>{tUi(mode.label)}</strong><small>{tUi(mode.hint)}</small></span>
                                {checked ? <Check size={14} /> : null}
                            </button>
                        );
                    })}
                </div>
            </FloatingPortalMenu>
        </>
    );
}
