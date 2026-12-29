import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { TOPAZ_UPSCALE_IMAGE_MODEL_ID, SEEDVR2_IMAGE_UPSCALE_MODEL_ID, NANO_BANANA_3_UPSAMPLE_MODEL_ID } from '../../config/api.constants';
import type { CanvasNode, Connection, HistoryItem, MultiAngleConfig } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { EditImageRunner } from '../generation/editImage/editImageExecution';
import InputImageNode from '../../components/nodes/InputImageNode';
import { MultiAngleController } from '../../components/nodes/MultiAngleController';
import { JIMENG_DEFAULT_POSE } from '../../utils/qwenMultiangleCamera';
import { TopazUpscaleNodeInline } from '../../components/nodes/TopazUpscaleNodeInline';
import { ExpandModal } from '../../components/modals/ExpandModal';
import { startExpandImageTask } from '../generation/expandImage/expandImagePublication';
import { SmartEditEditor } from '../../features/smartEdit/SmartEditEditor';
import { getCompactGenResultEntries } from '../../utils/compactGenVersions';
import { markStudioImageToolNodes, tagStudioImageToolHistory, STUDIO_IMAGE_TOOLS, type StudioImageToolRequest } from './studioImageTools';
import './studioGenerationImageTools.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type Props = {
    request: StudioImageToolRequest;
    nodes: CanvasNode[];
    connections: Connection[];
    history: HistoryItem[];
    document: GenerationDocumentSession;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    models: ApiConfig[];
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    generate: (node: CanvasNode) => unknown;
    runEditImage: EditImageRunner;
    runExpandImage: NonNullable<React.ComponentProps<typeof ExpandModal>['runExpandImage']>;
    getConnectedInputImages: (id: string) => string[];
    onClose: (id: string, started: boolean) => void;
    onFinished: (id: string) => void;
};

/** UI adapter only. The original Canvas components own editing, requests and publication. */
export default function StudioGenerationImageTools(props: Props) {
    useUiLanguage();
    const { request, document: documentSession } = props;
    const source = props.nodes.find(node => node.id === request.sourceId);
    const toolNode = props.nodes.find(node => node.id === request.toolNodeId);
    const latest = useRef(props); latest.current = props;
    const [lease] = useState(() => documentSession.lease());
    const [angleConfig, setAngleConfig] = useState<MultiAngleConfig>(() => source?.settings?.multiAngle as MultiAngleConfig || {
        rotation: JIMENG_DEFAULT_POSE.yaw, tilt: JIMENG_DEFAULT_POSE.pitch, scale: 1, isActive: false, viewMode: 'subject', angleProtocol: 'wavespeed-v1',
    });
    const started = useRef(false);
    const [dropdown, setDropdown] = useState<{ nodeId: string; type: string } | null>(null);
    const [, setContextMenu] = useState({ visible: false, x: 0, y: 0, nodeId: null as string | null });
    const close = useCallback(() => latest.current.onClose(request.id, started.current), [request.id]);
    const entry = useMemo(() => ({ tool: request.tool as 'region' | 'repair' | 'eraser' | 'angle', active: !request.closed,
        onClose: close, onSubmitted: () => { started.current = true; },
    }), [request.tool, request.closed, close]);
    const setNodes = useCallback<Dispatch<SetStateAction<CanvasNode[]>>>(action => {
        if (!lease.isCurrent()) return;
        latest.current.setNodes(previous => {
            if (!lease.isCurrent()) return previous;
            return markStudioImageToolNodes(previous, typeof action === 'function' ? action(previous) : action, request);
        });
    }, [lease, request]);
    const setConnections = useCallback<Dispatch<SetStateAction<Connection[]>>>(action => {
        if (lease.isCurrent()) latest.current.setConnections(previous => lease.isCurrent() ? typeof action === 'function' ? action(previous) : action : previous);
    }, [lease]);
    const setHistory = useCallback<Dispatch<SetStateAction<HistoryItem[]>>>(action => {
        started.current = true;
        latest.current.setHistory(previous => {
            const next = typeof action === 'function' ? action(previous) : action;
            const provider = latest.current.nodes.find(node => node.id === request.toolNodeId)?.settings?.imageEnhanceProvider;
            return tagStudioImageToolHistory(previous, next, { sessionId: request.sessionId, requestId: request.id, sourceNodeId: request.sourceId,
                tool: request.tool, modelId: request.tool === 'upscale'
                    ? provider === 'jimeng-cli' ? 'jimeng-cli-upscale' : provider === 'seedvr2' ? SEEDVR2_IMAGE_UPSCALE_MODEL_ID : provider === 'nano-banana-3' ? NANO_BANANA_3_UPSAMPLE_MODEL_ID : TOPAZ_UPSCALE_IMAGE_MODEL_ID
                    : String(latest.current.nodes.find(node => node.id === request.sourceId)?.settings?.model || '') });
        });
    }, [request.id, request.sessionId, request.sourceId, request.toolNodeId, request.tool]);
    const updateNode = useCallback((id: string, patch: Partial<CanvasNode>) => setNodes(previous => previous.map(node => node.id === id
        ? { ...node, ...patch, settings: patch.settings ? { ...node.settings, ...patch.settings } : node.settings } : node)), [setNodes]);
    const smartLease = useMemo(() => ({ getNodes: () => latest.current.nodes, getConnections: () => latest.current.connections,
        setNodes, setConnections, apiConfigs: props.models, generateId: () => crypto.randomUUID(), generate: props.generate,
    }), [props.models, props.generate, setNodes, setConnections]);

    const tasks = props.history.filter(item => item.studioImageTool?.requestId === request.id);
    const generators = props.nodes.filter(node => node.settings?.studioImageToolRequestId === request.id);
    if (tasks.length || generators.length || toolNode?.isGenerating) started.current = true;
    const busy = tasks.some(item => item.status === 'generating') || generators.some(node => node.isGenerating || node.settings?.isGenerating);
    const done = !busy && (tasks.some(item => item.status !== 'generating') || generators.some(node => getCompactGenResultEntries(node).length || node.errorMsg));
    useEffect(() => {
        if (busy && !request.closed) { started.current = true; close(); }
    }, [busy, request.closed, close]);
    useEffect(() => { if (request.closed && done) props.onFinished(request.id); }, [request.closed, request.id, done, props.onFinished]);
    useEffect(() => {
        if (request.closed || request.tool === 'smart') return;
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && (!event.defaultPrevented || request.tool === 'eraser')) { event.preventDefault(); close(); } };
        window.addEventListener('keydown', escape);
        return () => window.removeEventListener('keydown', escape);
    }, [request.closed, request.tool, close]);
    if (!source || !toolNode) return null;
    // Canvas edit/erase/expand publication owns the async task after submission.
    // Remove their editor trees while waiting; enhancement retains its own mounted task guard.
    if (request.closed && request.tool !== 'upscale') return null;
    const common = { node: source, nodes: props.nodes, connections: props.connections, isDark: true,
        setNodes, setConnections, updateNode, generateId: () => crypto.randomUUID(), setHistory, globalApiKey: props.globalApiKey };
    const info = STUDIO_IMAGE_TOOLS.find(item => item.id === request.tool)!;
    const sourceRatio = source.width / Math.max(1, source.height);
    const expandPreviewWidth = Math.min(320, 210 * sourceRatio);
    return createPortal(<div className="sg-image-tool-overlay" data-studio-image-tool={request.tool} hidden={request.closed}
        onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
        <section className={`sg-image-tool-modal is-${request.tool}`} role="dialog" aria-modal="true" aria-label={tUi(info.label)}
            style={{ '--sg-tool-source-width': `${Math.max(540, source.width) + 40}px` } as React.CSSProperties}>
            <header><div><strong>{tUi(info.label)}</strong><p>{tUi(info.hint)}</p></div><button type="button" aria-label={tUi("关闭{0}", info.label)} onClick={close}><X size={18} /></button></header>
            <div className="sg-image-tool-content">
                {request.tool === 'angle' ? <div className="sg-tool-node">
                    <MultiAngleController embedded confirmToComposer isDark isVisible isOpen={!request.closed}
                        config={angleConfig} onConfigChange={setAngleConfig} previewImageUrl={source.content} onClose={close}
                        onConfirm={config => { lease.assertCurrent(); request.onAngleConfirm?.(config); }} />
                </div>
                : request.tool === 'smart' && !request.closed ? <SmartEditEditor embedded documentLease={smartLease} onClose={close} onSubmitted={() => { started.current = true; }}
                    session={{ source: { nodeId: source.id, imageUrl: source.content || '', title: source.nodeName || '言绘作品', width: source.width, height: source.height } }} />
                : request.tool === 'expand' ? <ExpandModal embedded isOpen={!request.closed} onClose={close} documentSession={documentSession}
                    imageUrl={source.content || ''} sourceNode={{ ...source, width: expandPreviewWidth, height: expandPreviewWidth / sourceRatio }} isDark
                    imageConfigs={props.models} runExpandImage={props.runExpandImage}
                    onStartGenerate={(modelId, modelName, context) => {
                        const task = startExpandImageTask({ documentSession, ...context, sourceNode: source, existingNodes: latest.current.nodes,
                            modelId, modelName, generateId: () => crypto.randomUUID(), setNodes, setConnections, setHistory });
                        if (task) started.current = true;
                        return task;
                    }} />
                : request.tool === 'upscale' ? <div className="sg-tool-node sg-upscale-tool node-wrapper" data-node-id={toolNode.id}>
                    <TopazUpscaleNodeInline {...common} node={toolNode} getConnectedInputImages={() => source.content ? [source.content] : []}
                        selectedNodeId={request.closed ? null : toolNode.id} enableGenerationNodeAnimation={false} embedded />
                </div>
                : <div className="sg-tool-node node-wrapper" data-node-id={source.id} style={{ width: source.width, height: source.height, '--sg-tool-aspect': `${source.width} / ${source.height}` } as React.CSSProperties}>
                    <InputImageNode {...common} toolEntry={entry} documentSession={documentSession} viewZoom={1}
                        selectedNodeId={source.id} focusEditActiveSourceNodeId={source.id} setInputImageContextMenu={setContextMenu}
                        visibleImageConfigs={props.models} expandImageConfigs={props.models} apiConfigs={props.apiConfigs}
                        runEditImage={props.runEditImage} activeDropdown={dropdown} setActiveDropdown={setDropdown}
                        getConnectedInputImages={props.getConnectedInputImages} />
                </div>}
            </div>
            {busy && <footer role="status">{tUi("正在生成，关闭后任务会继续，完成的作品将保存在言绘。")}</footer>}
        </section>
    </div>, window.document.body);
}
