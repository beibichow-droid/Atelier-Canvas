import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import type { Dispatch, SetStateAction } from 'react';
import { useDeferredGeneration } from '../useDeferredGeneration';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { useCanvasNodeQueryServices } from '../nodeServices/useCanvasNodeQueryServices';
import { mergeGenerationRunningNode } from '../generation/generationNodePatch';
import { hasLiveGenerationPoll } from '../../hooks/useGeneration/generationTaskLifecycle';
import { useTaskRefresh } from '../../hooks/useTaskRefresh';
import { subscribeHistorySqliteWrites } from '../../utils/historySqlite';
import { GEMINI_WEB_MUSIC_MODEL } from '../../config/geminiWebMusic';
import { createNode } from '../../utils/nodeFactory';
import { HARNESS_WORKSPACE_SAVE, harnessWorkspaceFromScope, hasHarnessArtifacts, saveHarnessImageArtifacts } from '../../utils/harnessWorkspaceArtifacts';
import type { StudioGenerationWorkspaceProps } from './StudioGenerationWorkspace';
import { HARNESS_IMAGE_DELETED, canRetrieveFlowResult, needsFlowImageOriginal, getHarnessImages, observeHarnessImageHistory, refreshHarnessImage, registerHarnessImageRunner, updateHarnessWorkspaceSave, useHarnessImages } from './studioHarnessImages';

/** App lifetime, independent of the open conversation, panel, and canvas document. */
export function StudioHarnessImageHost({ apiConfigs, globalApiKey, history, setHistory }: Omit<StudioGenerationWorkspaceProps, 'host' | 'models'>) {
    const [nodes, setNodes] = useState<CanvasNode[]>([]);
    const [connections, setConnections] = useState<Connection[]>([]);
    const [toolboxActive, setToolboxActive] = useState(false);
    const [document] = useState(createGenerationDocumentSession);
    const origins = useRef(new Map<string, HistoryItem['harnessImage']>());
    const started = useRef(new Set<string>());
    const live = useRef(new Set<string>());
    const recovered = useRef(new Set<string>());
    const savingWorkspace = useRef(new Set<string>());
    const records = useHarnessImages();
    const current = useRef({ history, apiConfigs, globalApiKey }); current.current = { history, apiConfigs, globalApiKey };
    useEffect(() => { document.activate(); document.commit('harness-images', false); return () => document.dispose(); }, [document]);
    useEffect(() => subscribeHistorySqliteWrites(items => observeHarnessImageHistory(items, true)), []);
    useEffect(() => {
        const remove = (event: Event) => {
            const { id, scope } = (event as CustomEvent<{ id: string; scope: string }>).detail;
            setHistory(old => old.filter(item => item.id !== id || item.harnessImage?.scope !== scope));
            origins.current.delete(id);
        };
        window.addEventListener(HARNESS_IMAGE_DELETED, remove);
        return () => window.removeEventListener(HARNESS_IMAGE_DELETED, remove);
    }, [setHistory]);
    useEffect(() => {
        observeHarnessImageHistory(history.filter(item => origins.current.has(item.id)));
        for (const item of history) if (item.harnessImage && item.status !== 'generating') live.current.delete(item.id);
    }, [history]);
    const writeHistory: Dispatch<SetStateAction<HistoryItem[]>> = useCallback(action => setHistory(old => {
        const next = typeof action === 'function' ? action(old) : action;
        const seen = new Set<string>();
        return next.filter(item => { if (seen.has(item.id)) return false; seen.add(item.id); return true; }).map(item => {
            const origin = origins.current.get(item.id);
            return origin && !item.harnessImage ? { ...item, harnessImage: { ...origin, phase: 'running' as const } } : item;
        });
    }), [setHistory]);
    const { handleRefreshVideo } = useTaskRefresh({ apiConfigs, globalApiKey, setHistory: writeHistory, setNodes, connections, documentSession: document });
    useEffect(() => {
        const retry = (event: Event) => {
            const { id, scope } = (event as CustomEvent<{ id: string; scope: string }>).detail;
            let root: string;
            try { root = harnessWorkspaceFromScope(scope); } catch { return; }
            const record = getHarnessImages().find(row => row.item.id === id && row.item.harnessImage?.scope === scope)?.item;
            if (!record || !['image', 'video', 'audio', '3d'].includes(record.type) || !hasHarnessArtifacts(record)) return;
            origins.current.set(id, record.harnessImage);
            updateHarnessWorkspaceSave(id, scope, { workspaceRoot: root, workspaceSaveState: 'pending', workspaceSaveError: undefined });
            writeHistory(old => (old.some(item => item.id === id) ? old : [...old, record]).map(item => item.id === id && item.harnessImage?.scope === scope
                ? { ...item, harnessImage: { ...item.harnessImage, workspaceRoot: root, workspaceSaveState: 'pending', workspaceSaveError: undefined } } : item));
        };
        window.addEventListener(HARNESS_WORKSPACE_SAVE, retry);
        return () => window.removeEventListener(HARNESS_WORKSPACE_SAVE, retry);
    }, [writeHistory]);
    useEffect(() => {
        for (const item of history) {
            if (!['image', 'video', 'audio', '3d'].includes(item.type) || !hasHarnessArtifacts(item) || !item.harnessImage?.workspaceRoot || item.harnessImage.workspaceSaveState !== 'pending' || savingWorkspace.current.has(item.id)) continue;
            savingWorkspace.current.add(item.id);
            const patch = (value: Parameters<typeof updateHarnessWorkspaceSave>[2]) => {
                updateHarnessWorkspaceSave(item.id, item.harnessImage!.scope, value);
                writeHistory(old => old.map(row => row.id === item.id && row.harnessImage?.scope === item.harnessImage?.scope ? { ...row, harnessImage: { ...row.harnessImage!, ...value } } : row));
            };
            void saveHarnessImageArtifacts(item).then(files => patch({ workspaceSaveState: 'saved', workspaceFiles: files, workspaceSaveError: undefined }))
                .catch(error => patch({ workspaceSaveState: 'error', workspaceSaveError: error instanceof Error ? error.message : String(error) }))
                .finally(() => savingWorkspace.current.delete(item.id));
        }
    }, [history, writeHistory]);
    const nodesMap = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
    const queries = useCanvasNodeQueryServices({ connections, nodesMap, dataVersion: 0 });
    const updateNode = useCallback((id: string, patch: Partial<CanvasNode>) => setNodes(old => old.map(node => node.id === id ? mergeGenerationRunningNode(node, patch, false) : node)), []);
    const { generate, generationRunner, runEditImage } = useDeferredGeneration({ apiConfigs, globalApiKey, nodes, nodesMap, connections, setNodes,
        setHistory: writeHistory, updateNode, generateId: () => crypto.randomUUID(), canvasBackground: false,
        getConnectedInputImages: queries.connections.getConnectedInputImages,
        getConnectedInputItems: queries.connections.getConnectedInputItems,
        getConnectedImageForInput: queries.connections.getConnectedImageForInput,
    }, document);
    useEffect(() => registerHarnessImageRunner({
        editImage: (...args) => { setToolboxActive(true); return runEditImage(...args); },
        submit: run => {
            run.history.forEach(item => origins.current.set(item.id, item.harnessImage));
            flushSync(() => {
                setNodes(old => [...old, ...run.nodes]);
                setConnections(old => [...old, ...run.connections]);
                setHistory(old => [...run.history, ...old.filter(item => !run.history.some(next => next.id === item.id))]);
            });
        },
        refresh: async item => {
            if (live.current.has(item.id)) return;
            if (item.status === 'completed' && !needsFlowImageOriginal(item)) {
                origins.current.set(item.id, item.harnessImage);
                writeHistory(old => [ { ...item, harnessImage: item.harnessImage ? { ...item.harnessImage, workspaceSaveState: 'pending' as const, workspaceSaveError: undefined } : undefined }, ...old.filter(row=>row.id!==item.id) ]);
                return;
            }
            if (item.harnessImage && canRetrieveFlowResult(item)) {
                const meta = item.harnessImage;
                const node = createNode(item.sourceNodeId || item.id, item.type === 'video' ? 'gen-video' : 'gen-image', 0, 0, 'Flow', {
                    _agentExplicitGenPrefs: true, model: meta.modelId, ratio: meta.ratio, resolution: meta.resolution, duration: meta.duration,
                    harnessImageHistoryId: item.id, flowResultReceipt: item.flowResultReceipt,
                });
                const recovery = { ...node, flowRecoverOnly: true, prompt: item.flowResultReceipt?.prompt || item.prompt || meta.prompt };
                origins.current.set(item.id, meta);
                live.current.add(item.id);
                started.current.delete(item.id);
                writeHistory(old => [{ ...item, harnessImage: { ...meta, workspaceSaveState: undefined }, flowDownloadPending: true, status: 'generating', errorMsg: undefined }, ...old.filter(row => row.id !== item.id)]);
                setNodes(old => [...old.filter(other => other.id !== node.id), recovery]);
                return;
            }
            if ((item.type === 'video' && item.geminiVideoReceipt && item.harnessImage) || (item.harnessImage?.modelId === GEMINI_WEB_MUSIC_MODEL && item.harnessImage.geminiMusicReceipt)) {
                const node = item.type === 'video'
                    ? createNode(item.sourceNodeId || item.id, 'gen-video', 0, 0, 'Gemini 视频', { model: item.harnessImage.modelId, ratio: item.harnessImage.ratio, harnessImageHistoryId: item.id, geminiVideoReceipt: item.geminiVideoReceipt })
                    : createNode(item.sourceNodeId || item.id, 'gen-music', 0, 0, 'Gemini 音乐', { model: GEMINI_WEB_MUSIC_MODEL, harnessImageHistoryId: item.id, geminiMusicReceipt: item.harnessImage.geminiMusicReceipt });
                origins.current.set(item.id, item.harnessImage);
                writeHistory(old => [{ ...item, status: 'generating', errorMsg: undefined }, ...old.filter(row => row.id !== item.id)]);
                started.current.delete(item.id);
                setNodes(old => [...old.filter(other => other.id !== node.id), { ...node, prompt: item.prompt }]);
                return;
            }
            if (!item.remoteTaskId) throw new Error('尚未记录远程任务 ID，无法确认受理状态；不会自动重新提交');
            if (item.harnessImage?.toolbox) throw new Error('工具任务已保留原服务端编号；当前不支持重启后自动恢复该工具，请在原工具历史确认结果，不会重新提交');
            origins.current.set(item.id, item.harnessImage);
            writeHistory(old => {
                const restored = { ...item, status: 'generating' as const, errorMsg: undefined,
                    harnessImage: item.harnessImage ? { ...item.harnessImage, workspaceSaveState: 'pending' as const, workspaceSaveError: undefined } : undefined };
                return old.some(row => row.id === item.id) ? old.map(row => row.id === item.id ? restored : row) : [...old, restored];
            });
            const modelId = item.apiConfig?.modelId || item.harnessImage?.modelId || '';
            if (item.type === 'audio') {
                // Recovery must never route an audio receipt into image/video resubmission.
                throw new Error('音频生成已登记；保留原任务及服务端编号，不会自动重新提交。请在原音频历史中查询状态。');
            }
            if (modelId.startsWith('jimeng-cli-')) {
                const { refreshJimengCliHistory } = await import('../../services/jimengCliHistory');
                const lease = document.lease();
                do {
                    await refreshJimengCliHistory(item, writeHistory, setNodes, []);
                    await new Promise(resolve => window.setTimeout(resolve, 5000));
                } while (lease.isCurrent() && getHarnessImages().find(record => record.item.id === item.id)?.item.status === 'generating');
                return;
            }
            if (item.type === 'video') { await handleRefreshVideo(item); return; }
            const { resolveFalImageHistoryModelPath, refreshFalImageHistory } = await import('../../features/image/refreshFalImageHistory');
            if (!resolveFalImageHistoryModelPath(item)) throw new Error('此渠道暂不支持在对话中恢复查询，请在生成历史中查询原任务');
            const config = current.current.apiConfigs.find(config => config.id === modelId);
            const { resolveModelConfigApiKey } = await import('../../utils/savedApiKeys');
            const result = await refreshFalImageHistory(item, {
                apiKey: item.apiConfig?.apiKey || resolveModelConfigApiKey(config, current.current.globalApiKey),
                baseUrl: item.apiConfig?.baseUrl || config?.url,
            });
            const { resolveGenImageCompletion, buildHistoryItemPatchFromGlobalOss } = await import('../../utils/globalOssMaterial');
            const resolved = await resolveGenImageCompletion(result.urls, item.id, { model: modelId });
            const assetIds = result.urls.map((_, index) => index ? `${item.id}_${index}` : item.id);
            if (!resolved.usedOss) {
                const { downloadUrlToLocal } = await import('../../utils/helpers');
                for (const [index, url] of result.urls.entries()) await downloadUrlToLocal(url, assetIds[index]);
            }
            const patch = resolved.ossPack ? buildHistoryItemPatchFromGlobalOss(resolved.ossPack, { type: 'image', mjImages: resolved.remoteUrls, mjThumbnails: resolved.displayUrls })
                : { url: resolved.primaryDisplayUrl, _assetId: item.id, mjImages: resolved.displayUrls, _mjAssetIds: assetIds };
            writeHistory(old => old.map(row => row.id === item.id ? { ...row, ...patch, status: 'completed', progress: 100, errorMsg: undefined } : row));
        },
    }), [setHistory, writeHistory, document, handleRefreshVideo, runEditImage]);
    useEffect(() => {
        for (const node of nodes) {
            const id = node.settings?.harnessImageHistoryId;
            if (!id || started.current.has(id)) continue;
            started.current.add(id); live.current.add(id);
            void Promise.resolve().then(() => generate(node)).catch(error => {
                const message = error instanceof Error ? error.message : '图片生成失败';
                writeHistory(old => old.map(item => item.id === id ? { ...item, status: 'failed', errorMsg: message } : item));
            }).finally(() => {
                // Submission can resolve before the background poll finishes.
                if (!hasLiveGenerationPoll(id)) live.current.delete(id);
                setNodes(old => [...old]);
            });
        }
    }, [nodes, generate, writeHistory]);
    useEffect(() => {
        const failed = nodes.filter(node => node.settings?.harnessImageHistoryId && node.errorMsg);
        if (!failed.length) return;
        const errors = new Map(failed.map(node => [node.settings!.harnessImageHistoryId, node.errorMsg]));
        if (!history.some(item => item.status === 'generating' && errors.has(item.id))) return;
        writeHistory(old => old.map(item => item.status === 'generating' && errors.has(item.id) ? { ...item, status: 'failed', errorMsg: errors.get(item.id) } : item));
    }, [nodes, history, writeHistory]);
    useEffect(() => {
        for (const record of records) {
            if (record.item.status === 'completed' && record.item.harnessImage?.workspaceSaveState === 'pending' && !history.some(item => item.id === record.item.id)) {
                origins.current.set(record.item.id, record.item.harnessImage);
                setHistory(old => old.some(item => item.id === record.item.id) ? old : [...old, record.item]);
                continue;
            }
            if ((!record.recovered && !record.item.geminiVideoReceipt && !record.item.harnessImage?.geminiMusicReceipt && !started.current.has(record.item.id)) || record.item.status !== 'generating' || live.current.has(record.item.id) || recovered.current.has(record.item.id)) continue;
            const latest = history.find(item => item.id === record.item.id);
            if (latest && latest.status !== 'generating') continue;
            recovered.current.add(record.item.id);
            origins.current.set(record.item.id, record.item.harnessImage);
            // Hydration may happen after App's initial history page has loaded.
            setHistory(old => old.some(item => item.id === record.item.id) ? old : [...old, record.item]);
            void refreshHarnessImage(record.item.id, record.item.harnessImage!.scope);
        }
    }, [records, nodes, history, setHistory]);
    return nodes.length || toolboxActive ? generationRunner : null;
}
