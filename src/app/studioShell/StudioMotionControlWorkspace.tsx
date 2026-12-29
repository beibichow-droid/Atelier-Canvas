import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { mergeGenerationRunningNode } from '../generation/generationNodePatch';
import { useDeferredGeneration } from '../useDeferredGeneration';
import { useCanvasNodeQueryServices } from '../nodeServices/useCanvasNodeQueryServices';
import { useNodeRuntimeTask } from '../../stores/taskRuntimeStore';
import { pickLatestHistoryForNode } from '../../utils/historyTaskLifecycle';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { createMotionDraft, createMotionTask, motionTaskView, type MotionDraft } from './studioMotionControl';
import StudioMotionControlPage from './StudioMotionControlPage';
import { useMotionVideoPreparation } from './useMotionVideoPreparation';

export default function StudioMotionControlWorkspace({ host, apiConfigs, globalApiKey, history, setHistory, onBack, getCanvasNodes }: {
    getCanvasNodes: () => CanvasNode[]; host: HTMLElement | null; apiConfigs: ApiConfig[]; globalApiKey: string;
    history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>; onBack: () => void;
}) {
    const [draft, setDraft] = useState(createMotionDraft);
    const videoPreparation = useMotionVideoPreparation(draft, setDraft);
    const [sentDraft, setSentDraft] = useState<ReturnType<typeof createMotionDraft>>();
    const [nodes, setNodes] = useState<CanvasNode[]>([]);
    const liveTasks = useRef({ nodes, history }); liveTasks.current = { nodes, history };
    const [connections] = useState<Connection[]>([]);
    const [submitting, setSubmitting] = useState(false);
    const submittingRef = useRef(false);
    const taskVideoUrl = useRef('');
    const [document] = useState(() => {
        const session = createGenerationDocumentSession();
        session.commit('studio-motion-control', false);
        return session;
    });
    useEffect(() => {
        document.activate();
        return () => {
            document.dispose();
            for (const item of liveTasks.current.history) {
                if (item.status === 'generating' && liveTasks.current.nodes.some(node => node.id === item.sourceNodeId)) {
                    window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: item.id } }));
                }
            }
            if (taskVideoUrl.current) URL.revokeObjectURL(taskVideoUrl.current);
        };
    }, [document]);
    const nodesMap = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
    const queries = useCanvasNodeQueryServices({ connections, nodesMap, dataVersion: 0 });
    const updateNode = useCallback((id: string, patch: Partial<CanvasNode>) => {
        setNodes(previous => previous.map(node => node.id === id ? mergeGenerationRunningNode(node, patch, false) : node));
    }, []);
    const { generate, generationRunner } = useDeferredGeneration({
        apiConfigs, globalApiKey, nodes, nodesMap, connections, setNodes, setHistory, updateNode,
        getConnectedInputImages: queries.connections.getConnectedInputImages,
        getConnectedInputItems: queries.connections.getConnectedInputItems,
        getConnectedImageForInput: queries.connections.getConnectedImageForInput,
        generateId: () => crypto.randomUUID(), canvasBackground: false,
    }, document);
    const generateRef = useRef(generate); generateRef.current = generate;
    const node = nodes[0];
    const runtime = useNodeRuntimeTask(node?.id || '');
    const currentHistory = node ? pickLatestHistoryForNode(history, node.id) : undefined;
    const task = motionTaskView(node, currentHistory, runtime);
    const busy = submitting || Boolean(task?.running);
    const dismissTask = () => {
        if (!busy && task?.error && !task.entries.length) { setNodes([]); setSentDraft(undefined); }
    };
    useEffect(() => {
        if (busy || !taskVideoUrl.current) return;
        URL.revokeObjectURL(taskVideoUrl.current); taskVideoUrl.current = '';
    }, [busy]);
    const submit = async (override?: MotionDraft) => {
        const source = override || draft;
        if (busy || submittingRef.current || (!override && !videoPreparation.ready)) return;
        submittingRef.current = true;
        setSubmitting(true);
        let id = '';
        try {
            if (!source.videoUrl && source.videoFile) taskVideoUrl.current = URL.createObjectURL(source.videoFile);
            const next = createMotionTask(source, crypto.randomUUID(), source.videoUrl || taskVideoUrl.current);
            id = next.id;
            flushSync(() => { setNodes([next]); setSentDraft({ ...source }); });
            if (isStorageTransactionActive()) throw new Error('存储位置变更进行中，请稍后再生成。');
            await generateRef.current(next);
        } catch (error) {
            if (id) updateNode(id, { isGenerating: false, errorMsg: error instanceof Error ? error.message : String(error) });
        } finally { submittingRef.current = false; setSubmitting(false); }
    };
    useEffect(() => {
        if (!sentDraft || !currentHistory) return;
        const image = sentDraft.image.length > 2_000_000 ? '' : sentDraft.image;
        const recipe = { image, videoUrl: sentDraft.videoUrl, videoPoster: sentDraft.videoPoster, model: sentDraft.model, quality: sentDraft.quality, orientation: sentDraft.orientation, keepSound: sentDraft.keepSound, watermark: sentDraft.watermark };
        setHistory(prev => {
            let changed = false;
            const next = prev.map(item => {
                if (item.id !== currentHistory.id && item.sourceNodeId !== node?.id) return item;
                const saved = item.motionRecipe;
                if (saved?.image === recipe.image && saved.videoUrl === recipe.videoUrl && saved.videoPoster === recipe.videoPoster && saved.model === recipe.model && saved.quality === recipe.quality) return item;
                changed = true;
                return { ...item, motionRecipe: recipe };
            });
            return changed ? next : prev;
        });
    }, [currentHistory?.id, node?.id, sentDraft, setHistory]);
    return <>{(host || busy) ? generationRunner : null}{host && createPortal(<StudioMotionControlPage
        getCanvasNodes={getCanvasNodes} draft={draft} sentDraft={sentDraft} videoPreparation={videoPreparation} setDraft={setDraft} onGenerate={submit} busy={busy} task={task}
        history={history} onBack={onBack} taskId={node?.id} onDismissTask={dismissTask}
    />, host)}</>;
}
