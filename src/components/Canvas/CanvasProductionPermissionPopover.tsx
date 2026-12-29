import React, { useEffect, useRef, useState } from 'react';
import { Check, Eye, Hand, ShieldCheck, Zap } from 'lucide-react';
import { FloatingPortalMenu } from '../UI/FloatingPortalMenu';
import type { ProductionPermissionProfile } from '../../utils/productionRun';
import { CANVAS_PRODUCTION_PERMISSION_OPTIONS } from '../../utils/canvasProductionPermission';
import {
    AGENT_CROSS_CALL_OPTIONS,
    loadAgentRuntimePermission,
    saveAgentRuntimePermission,
    type AgentCrossCallAccess,
} from '../../utils/agentRuntimePermission';
import { setActiveProductionRunPermission } from '../../stores/productionRunStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


function PermissionIcon({ profile, size = 13 }: { profile: ProductionPermissionProfile; size?: number }) {
    useUiLanguage();
    if (profile === 'preview') return <Eye size={size} />;
    if (profile === 'supervised') return <Hand size={size} />;
    if (profile === 'production') return <ShieldCheck size={size} />;
    return <Zap size={size} />;
}

export function CanvasProductionPermissionPopover({
    runId,
    value,
    isDark,
}: {
    runId: string;
    value: ProductionPermissionProfile;
    isDark: boolean;
}) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const [fileAccess, setFileAccess] = useState<AgentCrossCallAccess>(
        () => loadAgentRuntimePermission().canvasFileAccess,
    );
    const anchorRef = useRef<HTMLButtonElement>(null);
    const current = CANVAS_PRODUCTION_PERMISSION_OPTIONS.find((item) => item.value === value)
        ?? CANVAS_PRODUCTION_PERMISSION_OPTIONS[1];

    useEffect(() => {
        if (!open) return;
        setFileAccess(loadAgentRuntimePermission().canvasFileAccess);
        const close = (event: MouseEvent) => {
            const target = event.target as Element | null;
            if (anchorRef.current?.contains(target)) return;
            if (target?.closest('[data-production-permission-panel]')) return;
            setOpen(false);
        };
        document.addEventListener('mousedown', close, true);
        return () => document.removeEventListener('mousedown', close, true);
    }, [open]);

    return (
        <>
            <button
                ref={anchorRef}
                type="button"
                className={`production-zone-bar__button production-permission-trigger is-${value}`}
                title={`${tUi(current.title)}：${tUi(current.description)}`}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((state) => !state)}
            >
                <PermissionIcon profile={value} />
            </button>
            <FloatingPortalMenu
                open={open}
                anchorRef={anchorRef}
                isDark={isDark}
                placement="below"
                align="right"
                gap={6}
                unstyled
                zIndex={10300}
                dataPortalAttr="data-production-permission-panel"
                className={`production-permission-panel ${isDark ? 'is-dark' : 'is-light'}`}
            >
                <div className="production-permission-panel__label">{tUi("画布 Agent 应如何执行？")}</div>
                {CANVAS_PRODUCTION_PERMISSION_OPTIONS.map((option) => (
                    <button
                        key={option.value}
                        type="button"
                        className={`production-permission-option ${option.value === value ? 'is-selected' : ''} ${option.tone === 'warn' ? 'is-warn' : ''}`}
                        onClick={() => {
                            if (option.value === 'studio' && value !== 'studio') {
                                const accepted = window.confirm(
                                    tUi("工作室模式会自动执行非破坏性画布操作，并把并发上限提高到 8。删除、清理等危险动作仍会单独询问。确定开启？"),
                                );
                                if (!accepted) return;
                            }
                            setActiveProductionRunPermission(runId, option.value);
                            setOpen(false);
                        }}
                    >
                        <span className="production-permission-option__icon">
                            <PermissionIcon profile={option.value} size={14} />
                        </span>
                        <span className="production-permission-option__copy">
                            <strong>{tUi(option.title)}</strong>
                            <small>{tUi(option.description)}</small>
                        </span>
                        <span className="production-permission-option__concurrency">
                            ×{option.maxConcurrentJobs}
                        </span>
                        {option.value === value ? <Check size={14} /> : null}
                    </button>
                ))}
                <div className="production-permission-panel__label">{tUi("画布 Agent 调文件")}</div>
                {AGENT_CROSS_CALL_OPTIONS.map((option) => (
                    <button
                        key={`file-${option.value}`}
                        type="button"
                        className={`production-permission-option ${option.value === fileAccess ? 'is-selected' : ''} ${option.value === 'allow' ? 'is-warn' : ''}`}
                        onClick={() => {
                            if (option.value === 'allow' && fileAccess !== 'allow') {
                                const accepted = window.confirm(
                                    tUi("允许后，画布 Agent 可在已绑定工作区内读写文件。写入仍可能按文件档位询问，系统目录始终拒绝。确定开启？"),
                                );
                                if (!accepted) return;
                            }
                            saveAgentRuntimePermission({ canvasFileAccess: option.value });
                            setFileAccess(option.value);
                            setOpen(false);
                        }}
                    >
                        <span className="production-permission-option__copy">
                            <strong>{tUi(option.title)}</strong>
                            <small>{tUi(option.description)}</small>
                        </span>
                        {option.value === fileAccess ? <Check size={14} /> : null}
                    </button>
                ))}
                <p className="production-permission-panel__footnote">
                    {tUi("所有档位都会保留删除、清理和外部发布审批。调文件需要先绑定 Local Skill 工作区。")}</p>
            </FloatingPortalMenu>
        </>
    );
}
