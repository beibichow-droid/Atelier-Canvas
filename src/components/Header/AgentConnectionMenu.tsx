import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { tUi } from '../../i18n/uiLanguage';
import { repairConfiguredMcpClients } from '../../utils/canvasMcpAutoRepair';
import { useProductionApiGatewayState } from '../../stores/productionApiGatewayStore';
import './AgentConnectionDialog.css';

const AgentConnectionDialog = lazy(() => import('./AgentConnectionDialog'));

export function AgentConnectionMenu({ isDark, canvasActive }: { isDark: boolean; canvasActive: boolean }) {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const { settings } = useProductionApiGatewayState();
    const active = settings.enabled && settings.scopes.includes('read');
    useEffect(() => {
        // Wait for startup work to settle before touching Agent client configs.
        const timer = window.setTimeout(() => void repairConfiguredMcpClients(), 8000);
        return () => window.clearTimeout(timer);
    }, []);
    return <>
        <button ref={trigger} type="button" className="desktop-titlebar-btn agent-connection-trigger"
            aria-label={tUi('连接 Agent')} title={active ? tUi('连接 Agent（本机服务已开启）') : tUi('连接 Agent')} aria-haspopup="dialog" aria-expanded={open}
            onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
            onClick={event => { event.stopPropagation(); setOpen(true); }}>
            <svg
                className="agent-connection-trigger__icon"
                width={17}
                height={17}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.65}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
            >
                <path className="plug-icon-cord" d="M12 22v-5" />
                <g className="plug-icon-head">
                    <path className="plug-icon-prong is-left" d="M9 8V2" />
                    <path className="plug-icon-prong is-right" d="M15 8V2" />
                    <path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
                </g>
            </svg>
        </button>
        {open && <Suspense fallback={null}><AgentConnectionDialog isDark={isDark} canvasActive={canvasActive}
            onClose={() => { setOpen(false); trigger.current?.focus(); }} /></Suspense>}
    </>;
}
