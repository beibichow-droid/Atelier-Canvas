import React from 'react';
import { ShieldAlert, X, Check, CheckCheck } from 'lucide-react';
import {
    resolveAgentRuntimeApproval,
    useAgentRuntimeApproval,
} from '../../stores/agentRuntimeApprovalStore';
import { resolveProductionDiffPreview, useProductionDiffPreview } from '../../stores/productionDiffPreviewStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import './CanvasAgentRuntimeApproval.css';


export function CanvasAgentRuntimeApproval({
    isDark,
    placement = 'overlay',
}: {
    isDark: boolean;
    placement?: 'overlay' | 'inline';
}) {
    useUiLanguage();
    const request = useAgentRuntimeApproval();
    const preview = useProductionDiffPreview();
    const approval = request || preview;
    if (!approval) return null;
    const resolveApproval = (allowed: boolean) => {
        if (request) resolveAgentRuntimeApproval(request.id, allowed ? 'allow_once' : 'deny');
        else if (preview) resolveProductionDiffPreview(preview.id, allowed);
    };
    return (
        <aside
            className={`agent-runtime-approval ${placement === 'inline' ? 'studio-harness-approval' : 'is-overlay'} ${isDark ? 'is-dark' : 'is-light'} is-risk-${request?.risk || 'medium'}`}
            data-placement={placement}
            aria-label={tUi("运行时审批")}
        >
            <div className="agent-runtime-approval__copy">
                <strong><ShieldAlert size={13} /> {approval.title}</strong>
                <div className="agent-runtime-approval__target">
                    <code>{approval.summary}</code>
                    {!request && preview ? preview.operations.map(operation => (
                        <code key={operation.id}>{operation.label}</code>
                    )) : null}
                </div>
            </div>
            <div className="agent-runtime-approval__actions">
                <button type="button" className="is-reject" onClick={() => resolveApproval(false)}>
                    <X size={13} />{tUi(" 拒绝")}</button>
                {request?.persistentGrant ? (
                    <button type="button" className="is-ghost" onClick={() => resolveAgentRuntimeApproval(request.id, 'allow_skill')}>
                        {request.persistentGrant.label || tUi("始终允许此 Skill 访问画布")}
                    </button>
                ) : null}
                {request?.sessionKey ? (
                    <button type="button" className="is-ghost" title={tUi('这个对话之后的授权都自动允许，重启应用后恢复逐次询问')}
                        onClick={() => resolveAgentRuntimeApproval(request.id, 'allow_session')}>
                        <CheckCheck size={13} />{tUi(' 每次允许')}</button>
                ) : null}
                <button
                    type="button"
                    className="is-primary"
                    onClick={() => resolveApproval(true)}
                >
                    <Check size={13} />{tUi(" 允许这一次")}</button>
            </div>
        </aside>
    );
}
