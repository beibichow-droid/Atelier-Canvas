import { ChevronRight, Ellipsis } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { StudioSidebarThemeControl, StudioThemeDialog } from './StudioSidebarThemeControl';
import { studioSidebarCssVars, useStudioSidebarTheme } from './studioSidebarTheme';
import { useCreatorProfile, type CreatorProfile } from './studioCreatorProfile';
import { setStudioView } from './studioShellStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import './studioCreator.css';

function SettingsTileIcon({ size = 18, strokeWidth = 1.6 }: { size?: number; strokeWidth?: number }) {
    return (
        <svg className="profile-icon-settings" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path className="profile-settings-gear" d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            <circle className="profile-settings-core" cx="12" cy="12" r="3" />
        </svg>
    );
}

function BrainRowIcon({ size = 16, strokeWidth = 1.6 }: { size?: number; strokeWidth?: number }) {
    return (
        <svg className="profile-icon-brain" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <g className="profile-brain-left">
                <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
                <path d="M6.003 5.125A3 3 0 0 0 6.401 6.5" />
                <path d="M3.477 10.896a4 4 0 0 1 .585-.396" />
                <path d="M6 18a4 4 0 0 1-1.967-.516" />
            </g>
            <g className="profile-brain-right">
                <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
                <path d="M17.599 6.5a3 3 0 0 0 .399-1.375" />
                <path d="M19.938 10.5a4 4 0 0 1 .585.396" />
                <path d="M19.967 17.484A4 4 0 0 1 18 18" />
            </g>
            <path className="profile-brain-fold" d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4" />
        </svg>
    );
}

function TerminalRowIcon({ size = 16, strokeWidth = 1.6 }: { size?: number; strokeWidth?: number }) {
    return (
        <svg className="profile-icon-terminal" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline className="profile-terminal-prompt" points="4 17 10 11 4 5" />
            <line className="profile-terminal-cursor" x1="12" x2="20" y1="19" y2="19" />
        </svg>
    );
}

export function CreatorAvatar({ profile, className = '' }: { profile: CreatorProfile; className?: string }) {
    return <span className={`creator-avatar ${className}`} aria-hidden="true">{profile.avatar ? <img src={profile.avatar} alt="" draggable={false} /> : <span>{Array.from(profile.name)[0] || '创'}</span>}</span>;
}

export function StudioProfileMenu({ onOpenSettings, onOpenLogs }: { onOpenSettings: () => void; onOpenLogs: () => void }) {
    useUiLanguage();
    const profile = useCreatorProfile();
    const theme = useStudioSidebarTheme();
    const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [choosingTheme, setChoosingTheme] = useState(false);
    const [position, setPosition] = useState({ left: 0, top: 0 });
    const close = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }); };
    useLayoutEffect(() => {
        if (!open || !trigger.current || !panel.current) return;
        const rect = trigger.current.getBoundingClientRect();
        const sidebar = trigger.current.closest('.studio-sidebar');
        const slot = trigger.current.closest('.studio-sidebar-slot');
        const showFullSidebar = !slot
            || slot.classList.contains('is-sidebar-preview')
            || slot.hasAttribute('data-sidebar-menu-open')
            || !!document.querySelector('.studio-root.is-sidebar-open');
        const sidebarRight = (showFullSidebar ? sidebar : slot)?.getBoundingClientRect().right
            ?? sidebar?.getBoundingClientRect().right
            ?? rect.right;
        const bounds = panel.current.getBoundingClientRect();
        setPosition({ left: Math.max(8, Math.min(sidebarRight + 10, window.innerWidth - bounds.width - 8)), top: Math.max(8, Math.min(rect.bottom - bounds.height, window.innerHeight - bounds.height - 8)) });
        panel.current.querySelector('button')?.focus();
    }, [open]);
    useEffect(() => {
        if (!open) return;
        const outside = (event: PointerEvent) => {
            if (panel.current?.contains(event.target as Node) || trigger.current?.contains(event.target as Node)) return;
            // The existing color picker has its own body portal; keep it usable.
            if ((event.target as Element).closest?.('[data-canvas-bg-picker-portal]')) return;
            setOpen(false);
        };
        const resize = () => setOpen(false);
        window.addEventListener('pointerdown', outside); window.addEventListener('resize', resize);
        return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('resize', resize); };
    }, [open]);
    const act = (action: () => void) => { close(); action(); };
    return <>
        <button ref={trigger} type="button" className="studio-profile-trigger" aria-label={tUi('个人菜单')} title={tUi('个人菜单')} aria-haspopup="dialog" aria-expanded={open} data-profile-menu-open={open ? '' : undefined} onClick={() => setOpen(value => !value)}>
            <CreatorAvatar profile={profile} />
            <span className="studio-nav-label studio-profile-trigger-name"><strong>{profile.name}</strong></span>
            <Ellipsis className="studio-nav-label" size={17} />
        </button>
        {open && createPortal(<div ref={panel} role="dialog" aria-label={tUi('个人菜单')} className="studio-profile-menu" style={{ ...studioSidebarCssVars(theme), ...position } as CSSProperties}
            onKeyDown={event => {
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
                if (['ArrowDown', 'ArrowUp', 'Tab'].includes(event.key)) {
                    const items = Array.from(panel.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
                    const index = items.indexOf(document.activeElement as HTMLButtonElement);
                    if (event.key === 'Tab') { if ((event.shiftKey && index === 0) || (!event.shiftKey && index === items.length - 1)) { event.preventDefault(); items[event.shiftKey ? items.length - 1 : 0]?.focus(); } }
                    else { event.preventDefault(); items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus(); }
                }
            }}>
            <button className="studio-profile-card" aria-label={`${profile.name} · ${tUi('创作档案')}`} onClick={() => act(() => setStudioView('profile'))}>
                <CreatorAvatar profile={profile} className="is-menu" />
                <span className="studio-profile-card-meta">
                    <strong>{profile.name}</strong>
                    <small>{profile.bio || tUi('查看创作档案')}</small>
                </span>
                <span className="studio-profile-card-action">
                    <em>{tUi('档案')}</em>
                    <ChevronRight size={13} strokeWidth={1.7} />
                </span>
            </button>
            <div className="studio-profile-bento">
                <StudioSidebarThemeControl variant="tile" onOpen={() => act(() => setChoosingTheme(true))} />
                <button type="button" className="studio-profile-tile studio-profile-tile--settings" onClick={() => act(onOpenSettings)}>
                    <span className="studio-profile-icon-well" aria-hidden><SettingsTileIcon size={18} strokeWidth={1.6} /></span>
                    <span className="studio-profile-tile-text">
                        <strong>{tUi('设置')}</strong>
                        <small>{tUi('模型与偏好')}</small>
                    </span>
                </button>
            </div>
            <div className="studio-profile-group">
                <button type="button" className="creator-menu-row studio-profile-row--memory" onClick={() => act(() => setStudioView('memory'))}>
                    <span className="studio-profile-icon-well is-row" aria-hidden><BrainRowIcon size={16} strokeWidth={1.6} /></span>
                    <span>{tUi('知序')}</span>
                    <ChevronRight className="studio-profile-row-arrow" size={14} strokeWidth={1.6} />
                </button>
                <button type="button" className="creator-menu-row studio-profile-row--logs" onClick={() => act(onOpenLogs)}>
                    <span className="studio-profile-icon-well is-row" aria-hidden><TerminalRowIcon size={16} strokeWidth={1.6} /></span>
                    <span>{tUi('日志')}</span>
                    <ChevronRight className="studio-profile-row-arrow" size={14} strokeWidth={1.6} />
                </button>
            </div>
        </div>, document.body)}
        {choosingTheme && <StudioThemeDialog onClose={() => setChoosingTheme(false)} />}
    </>;
}
