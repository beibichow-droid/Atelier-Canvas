import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Hand, Shield, ShieldAlert } from 'lucide-react';
import { FloatingPortalMenu } from '../UI/FloatingPortalMenu';
import { STUDIO_PERMISSION_DESCRIPTIONS } from '../../utils/studioLocalSkillPermission';
import {
    LOCAL_SKILL_PERMISSION_OPTIONS,
    type LocalSkillPermissionMode,
} from '../../utils/localSkillPermission';
import {
    AGENT_CROSS_CALL_OPTIONS,
    resolveSkillCanvasAccess,
    saveAgentRuntimePermission,
    saveSkillSourcePermission,
    type AgentCrossCallAccess,
} from '../../utils/agentRuntimePermission';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function ChatLocalSkillPermissionPopover({
    value,
    onChange,
    isDark = false,
    className = 'shrink-0',
    skillId,
    showCanvasAccess = true,
    coding = false,
}: {
    value: LocalSkillPermissionMode;
    onChange: (next: LocalSkillPermissionMode) => void;
    isDark?: boolean;
    className?: string;
    workspaceLabel?: string;
    skillId?: string;
    showCanvasAccess?: boolean;
    coding?: boolean;
}) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const [canvasAccess, setCanvasAccess] = useState<AgentCrossCallAccess>(() => resolveSkillCanvasAccess(skillId));
    const anchorRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        setCanvasAccess(resolveSkillCanvasAccess(skillId));
    }, [skillId, open]);

    useEffect(() => {
        if (!open) return;
        const onDoc = (e: MouseEvent) => {
            const el = e.target as Element | null;
            if (!el) return;
            if (anchorRef.current?.contains(el)) return;
            if (el.closest('[data-local-skill-permission-panel]')) return;
            setOpen(false);
        };
        document.addEventListener('mousedown', onDoc, true);
        return () => document.removeEventListener('mousedown', onDoc, true);
    }, [open]);

    const current = LOCAL_SKILL_PERMISSION_OPTIONS.find((opt) => opt.value === value) || LOCAL_SKILL_PERMISSION_OPTIONS[0];

    return (
        <div className={`relative overflow-visible ${className}`} data-local-skill-permission>
            <button
                ref={anchorRef}
                type="button"
                title={tUi(coding ? STUDIO_PERMISSION_DESCRIPTIONS[value] : current.description)}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen((v) => !v);
                }}
                className={`node-dropdown-button sketch-chat-local-skill-perm-trigger flex items-center gap-1 px-1.5 text-xs outline-none ${
                    isDark ? 'text-zinc-200' : 'text-zinc-700'
                } ${value === 'full' ? 'is-warn' : ''} ${open ? 'node-dropdown-button--open' : ''}`}
            >
                {value === 'full' ? <ShieldAlert size={14} /> : value === 'assist' ? <Shield size={14} /> : <Hand size={14} />}
                <span className="truncate">{tUi(current.title)}</span>
                <ChevronDown size={12} className={`shrink-0 opacity-60 transition-transform ${open ? 'rotate-180' : ''}`} />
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
                dataPortalAttr="data-local-skill-permission-panel"
                className={`sketch-chat-local-skill-perm-panel ${isDark ? 'is-dark' : ''}`}
            >
                {LOCAL_SKILL_PERMISSION_OPTIONS.map((opt) => {
                    const selected = opt.value === value;
                    const Icon = opt.value === 'full' ? ShieldAlert : opt.value === 'assist' ? Shield : Hand;
                    return (
                        <button
                            key={opt.value}
                            type="button"
                            title={tUi(coding ? STUDIO_PERMISSION_DESCRIPTIONS[opt.value] : opt.description)}
                            className={`sketch-chat-local-skill-perm-option ${selected ? 'is-selected' : ''} ${
                                opt.tone === 'warn' ? 'is-warn' : ''
                            }`}
                            onClick={() => {
                                if (opt.value === 'full' && value !== 'full') {
                                    const ok = window.confirm(
                                        coding ? tUi("完全访问将允许 Agent 读写文件并以当前用户权限执行命令。命令不受工作区路径限制。确定开启？") : tUi("完全访问将允许 Agent 读写本机用户目录（文档 / 下载 / 桌面 / 图片等）。确定开启？"),
                                    );
                                    if (!ok) return;
                                }
                                onChange(opt.value);
                                setOpen(false);
                            }}
                        >
                            <Icon size={14} className="sketch-chat-local-skill-perm-icon" />
                            <span className="sketch-chat-local-skill-perm-title min-w-0 flex-1">{tUi(opt.title)}</span>
                            {selected ? <Check size={14} className="sketch-chat-local-skill-perm-check" /> : null}
                        </button>
                    );
                })}
                {showCanvasAccess ? <div className="sketch-chat-local-skill-perm-label">{tUi("Skill 调画布")}</div> : null}
                {showCanvasAccess ? AGENT_CROSS_CALL_OPTIONS.map((opt) => {
                    const selected = opt.value === canvasAccess;
                    return (
                        <button
                            key={`canvas-${opt.value}`}
                            type="button"
                            title={tUi(opt.description)}
                            className={`sketch-chat-local-skill-perm-option ${selected ? 'is-selected' : ''} ${
                                opt.value === 'allow' ? 'is-warn' : ''
                            }`}
                            onClick={() => {
                                if (opt.value === 'allow' && canvasAccess !== 'allow') {
                                    const ok = window.confirm(
                                        tUi("允许后，此 Skill 可在当前画布权限下改节点、连线或提交生成。高风险删除仍会询问。确定开启？"),
                                    );
                                    if (!ok) return;
                                }
                                if (skillId) saveSkillSourcePermission(skillId, { canvasAccess: opt.value });
                                else saveAgentRuntimePermission({ skillCanvasAccess: opt.value });
                                setCanvasAccess(opt.value);
                                setOpen(false);
                            }}
                        >
                            <span className="sketch-chat-local-skill-perm-title min-w-0 flex-1">{tUi(opt.title)}</span>
                            {selected ? <Check size={14} className="sketch-chat-local-skill-perm-check" /> : null}
                        </button>
                    );
                }) : null}
            </FloatingPortalMenu>
        </div>
    );
}

export { localSkillPermissionLabel } from '../../utils/localSkillPermission';
