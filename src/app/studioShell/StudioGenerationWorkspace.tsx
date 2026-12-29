import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import type { Dispatch, SetStateAction } from 'react';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { useDeferredGeneration } from '../useDeferredGeneration';
import { useCanvasNodeQueryServices } from '../nodeServices/useCanvasNodeQueryServices';
import { attachCanvasStorageModeReconcileListener } from '../../utils/canvasStorageModeReconcile';
import { mergeGenerationRunningNode } from '../generation/generationNodePatch';
import { useGlobalGeneratingVersion } from '../../stores/taskRuntimeStore';
import { loadStudioGenerationWorkspace, saveStudioGenerationWorkspace, STUDIO_GENERATION_WORKSPACE_ID, STUDIO_GENERATION_STORAGE_KEY } from './studioGenerationStorage';
import { studioGenerationHasLiveWork } from './studioGenerationTask';
import StudioGenerationPage from './StudioGenerationPage';
import { createNode } from '../../utils/nodeFactory';
import { buildStudioGenerationReference } from './studioGeneration';
import { mergeStudioImageToolHistory, type StudioImageToolOpen, type StudioImageToolRequest } from './studioImageTools';
import { getCompactGenResultEntries } from '../../utils/compactGenVersions';
import { registerLibraryGenerationImporter, LIBRARY_GENERATION_OPEN } from './contentLibraryGenerationBridge';
import { cloneGenerationContent } from './contentLibraryGeneration';
import { saveStudioGenerationDraft, studioGenerationMeta } from './studioGeneration';
import { touchLibrarySource } from './contentLibrarySource';
import { hydrateLibraryGenerationNodes } from './contentLibraryMedia';
const ImageTools = lazy(() => import('./StudioGenerationImageTools'));

export type StudioGenerationWorkspaceProps = {
    workspaceId?: string;
    host: HTMLElement | null;
    models: ApiConfig[];
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    history: HistoryItem[];
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    onSendToCanvas?: (items: HistoryItem[]) => Promise<boolean>;
};

/** Own graph and document lifetime; only provider settings and history are shared with App. */
export default function StudioGenerationWorkspace({ host, models, apiConfigs, globalApiKey, history, setHistory, onSendToCanvas, workspaceId = STUDIO_GENERATION_WORKSPACE_ID }: StudioGenerationWorkspaceProps) {
    const storageKey = workspaceId === STUDIO_GENERATION_WORKSPACE_ID ? STUDIO_GENERATION_STORAGE_KEY : workspaceId;
    const [nodes, setNodes] = useState<CanvasNode[]>([]);
    const [connections, setConnections] = useState<Connection[]>([]);
    const [loading, setLoading] = useState(true);
    const [storageError, setStorageError] = useState('');
    const [document] = useState(createGenerationDocumentSession);
    const [tools, setTools] = useState<StudioImageToolRequest[]>([]);
    const latestTools = useRef(tools); latestTools.current = tools;
    const openedTools = useRef(new Set<string>());
    const submittedTools = useRef(new Set<string>());
    const ownedToolUrls = useRef(new Set<string>());
    useEffect(() => () => { for (const url of ownedToolUrls.current) URL.revokeObjectURL(url); ownedToolUrls.current.clear(); }, []);
    const latest = useRef({ nodes, connections }); latest.current = { nodes, connections };
    const writes = useRef(Promise.resolve());
    const hydrated = useRef(false);
    const librarySessions = useRef<Map<string, CanvasNode[]>>(new Map());
    const flush = useCallback(() => {
        if (!hydrated.current) return Promise.resolve();
        const snapshot = latest.current;
        const write = writes.current.catch(() => {}).then(() => saveStudioGenerationWorkspace(snapshot.nodes, snapshot.connections, storageKey));
        writes.current = write;
        void write.then(() => setStorageError(''), error => setStorageError(`创作记录保存失败：${error instanceof Error ? error.message : String(error)}`));
        return write;
    }, [storageKey]);
    useEffect(() => registerCacheDirectorySaver(flush), [flush]);
    useEffect(() => {
        let active = true;
        document.activate();
        void loadStudioGenerationWorkspace(storageKey, workspaceId).then(data => {
            if (!active) return;
            latest.current = { nodes: data.nodes, connections: data.connections };
            setNodes(data.nodes); setConnections(data.connections);
            hydrated.current = true; document.commit(workspaceId, false); setLoading(false);
        }).catch(error => { if (active) setStorageError(`创作记录读取失败：${error instanceof Error ? error.message : String(error)}`); });
        const onExit = () => { void flush().catch(() => {}); };
        window.addEventListener('pagehide', onExit);
        return () => { active = false; document.dispose(); onExit(); window.removeEventListener('pagehide', onExit); };
    }, [document, flush, storageKey, workspaceId]);
    useEffect(() => {
        if (loading) return;
        const sessions = new Map<string, CanvasNode[]>();
        for (const node of nodes) {
            const id = studioGenerationMeta(node)?.sessionId;
            if (id) sessions.set(id, [...(sessions.get(id) || []), node]);
        }
        for (const [id, current] of sessions) {
            const previous = librarySessions.current.get(id);
            if (previous && (previous.length !== current.length || current.some((node, index) => node !== previous[index]))) touchLibrarySource('generation', `${workspaceId}:${id}`);
        }
        for (const id of librarySessions.current.keys()) if (!sessions.has(id)) touchLibrarySource('generation', `${workspaceId}:${id}`);
        librarySessions.current = sessions;
        const timer = window.setTimeout(() => { void flush().catch(() => {}); }, 500);
        return () => window.clearTimeout(timer);
    }, [nodes, connections, loading, flush]);
    useEffect(() => {
        if (loading || workspaceId !== STUDIO_GENERATION_WORKSPACE_ID) return;
        return registerLibraryGenerationImporter(async (content, name) => {
            const restored = cloneGenerationContent(content, workspaceId);
            restored.nodes = await hydrateLibraryGenerationNodes(restored.nodes);
            const combined = { nodes: [...latest.current.nodes, ...restored.nodes], connections: [...latest.current.connections, ...restored.connections] };
            latest.current = combined;
            setNodes(combined.nodes); setConnections(combined.connections);
            await flush();
            saveStudioGenerationDraft(workspaceId, restored.sessionId, restored.draft);
            const key = `qiaodoumayi_generation_sessions:${workspaceId}`;
            const sessions = JSON.parse(localStorage.getItem(key) || '[]');
            localStorage.setItem(key, JSON.stringify([...sessions.filter((item: { id: string }) => item.id !== restored.sessionId), { id: restored.sessionId, title: name, time: Date.now() }]));
            localStorage.setItem(`qiaodoumayi_generation_session:${workspaceId}`, restored.sessionId);
            setHistory(previous => [...restored.history, ...previous]);
            window.dispatchEvent(new CustomEvent(LIBRARY_GENERATION_OPEN, { detail: restored.sessionId }));
        });
    }, [loading, workspaceId, flush, setHistory]);
    useEffect(() => {
        let snapshot: CanvasNode[] = [];
        return attachCanvasStorageModeReconcileListener({
            deferIfBusy: true,
            getNodes: () => (snapshot = latest.current.nodes),
            setNodes: action => {
                const migrated = typeof action === 'function' ? action(snapshot) : action;
                const before = new Map(snapshot.map(node => [node.id, node]));
                const after = new Map(migrated.map(node => [node.id, node]));
                // An upload or generation may finish while storage migration is running.
                setNodes(current => current.map(node => node === before.get(node.id) ? after.get(node.id) || node : node));
            },
            toast: { error: message => setStorageError(message) },
        });
    }, []);
    useGlobalGeneratingVersion();
    const visible = Boolean(host);
    const liveTask = studioGenerationHasLiveWork(nodes, history);
    const nodesMap = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
    const queries = useCanvasNodeQueryServices({ connections, nodesMap, dataVersion: 0 });
    const updateNode = useCallback((id: string, patch: Partial<CanvasNode>) => setNodes(previous => previous.map(node => node.id === id ? mergeGenerationRunningNode(node, patch, false) : node)), []);
    const { generate, generationRunner, runEditImage, runExpandImage } = useDeferredGeneration({
        apiConfigs, globalApiKey, nodes, nodesMap, connections, setNodes, setHistory, updateNode,
        getConnectedInputImages: queries.connections.getConnectedInputImages,
        getConnectedInputItems: queries.connections.getConnectedInputItems,
        getConnectedImageForInput: queries.connections.getConnectedImageForInput,
        generateId: () => crypto.randomUUID(), canvasBackground: false,
    }, document);
    useEffect(() => setNodes(previous => mergeStudioImageToolHistory(previous, history)), [history]);
    const openTool = useCallback(({ tool, node, entry, original, size, ownedUrl, sessionId, onAngleConfirm }: StudioImageToolOpen) => {
        const lease = document.lease(); lease.assertCurrent();
        const id = crypto.randomUUID();
        const source = buildStudioGenerationReference({ source: node, entry, id: crypto.randomUUID(), existingNodes: latest.current.nodes });
        const ratio = size.w / size.h;
        const width = Math.min(620, 390 * ratio);
        Object.assign(source, { content: original, x: 0, y: 0, width, height: width / ratio });
        source.settings = { ...source.settings, model: node.settings?.model, ratio: node.settings?.ratio || `${size.w}:${size.h}`,
            imageSize: `${size.w}×${size.h}`, _originalWidth: size.w, _originalHeight: size.h, studioImageToolSource: id };
        const enhancer = tool === 'upscale' ? createNode(crypto.randomUUID(), 'topaz-upscale', 0, 0, '图片增强', undefined, latest.current.nodes) : null;
        if (enhancer) enhancer.settings = { ...enhancer.settings, superResMode: 'image',
            ...(String(node.settings?.model || '').startsWith('jimeng-cli-') ? { imageEnhanceProvider: 'jimeng-cli' } : {}) };
        const request: StudioImageToolRequest = { id, tool, sourceId: source.id, toolNodeId: enhancer?.id || source.id, sessionId, createdAt: Date.now(), ownedUrl, onAngleConfirm };
        if (ownedUrl) ownedToolUrls.current.add(ownedUrl);
        openedTools.current.add(id);
        setNodes(previous => lease.isCurrent() ? [...previous, source, ...(enhancer ? [enhancer] : [])] : previous);
        if (enhancer) setConnections(previous => lease.isCurrent() ? [...previous, { id: crypto.randomUUID(), from: source.id, to: enhancer.id }] : previous);
        setTools(previous => [...previous.map(item => ({ ...item, closed: true })), request]);
    }, [document]);
    const closeTool = useCallback((id: string, started: boolean) => {
        const request = latestTools.current.find(item => item.id === id);
        if (!started && request) {
            const ids = new Set([request.sourceId, request.toolNodeId]);
            setNodes(previous => previous.filter(node => !ids.has(node.id)));
            setConnections(previous => previous.filter(edge => !ids.has(edge.from) && !ids.has(edge.to)));
            openedTools.current.delete(id);
            if (request.ownedUrl) { URL.revokeObjectURL(request.ownedUrl); ownedToolUrls.current.delete(request.ownedUrl); }
        }
        setTools(previous => previous.flatMap(item => item.id !== id ? [item]
            : started && item.tool !== 'smart' && item.tool !== 'angle' ? [{ ...item, closed: true }] : []));
    }, []);
    const finishTool = useCallback((id: string) => setTools(previous => previous.filter(item => item.id !== id)), []);
    useEffect(() => {
        if (visible) return;
        for (const request of latestTools.current) {
            if (request.closed) continue;
            const started = history.some(item => item.studioImageTool?.requestId === request.id) ||
                latest.current.nodes.some(node => node.settings?.studioImageToolRequestId === request.id || node.id === request.toolNodeId && node.isGenerating);
            closeTool(request.id, started);
        }
    }, [visible, closeTool, history]);
    // Submission belongs to this document, so closing an editor cannot cancel or duplicate it.
    useEffect(() => {
        for (const node of nodes) {
            const requestId = String(node.settings?.studioImageToolRequestId || '');
            if (!openedTools.current.has(requestId) || submittedTools.current.has(node.id)) continue;
            if (node.isGenerating || getCompactGenResultEntries(node).length || node.errorMsg) continue;
            submittedTools.current.add(node.id);
            const lease = document.lease();
            void flush().then(() => { lease.assertCurrent(); return generate(node); }).catch(error => {
                if (lease.isCurrent()) updateNode(node.id, { isGenerating: false, errorMsg: error instanceof Error ? error.message : '编辑任务未能启动' });
            });
        }
    }, [nodes, connections, document, flush, generate, updateNode]);
    return <>{(visible || liveTask || tools.length > 0) ? generationRunner : null}
        <Suspense fallback={null}>{tools.map(request => <ImageTools key={request.id}
            request={visible ? request : { ...request, closed: true }} nodes={nodes} connections={connections} history={history}
            document={document} setNodes={setNodes} setConnections={setConnections} setHistory={setHistory}
            models={models.filter(model => model.type === 'Image' && model.enabled !== false)} apiConfigs={apiConfigs} globalApiKey={globalApiKey}
            generate={generate} runEditImage={runEditImage} runExpandImage={runExpandImage}
            getConnectedInputImages={queries.connections.getConnectedInputImages} onClose={closeTool} onFinished={finishTool}
        />)}</Suspense>{host && createPortal(<StudioGenerationPage
        nodes={nodes} connections={connections} history={history} models={models}
        workspaceId={workspaceId}
        loading={loading} storageError={storageError} document={document}
        setNodes={setNodes} setConnections={setConnections} generate={generate} beforeGenerate={flush}
        apiConfigs={apiConfigs} globalApiKey={globalApiKey} setHistory={setHistory}
        onSendToCanvas={onSendToCanvas}
        onImageTool={openTool}
    />, host)}</>;
}
