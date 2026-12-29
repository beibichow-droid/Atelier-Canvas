import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { HistoryItem } from '../../types';
import type { CanvasChatAgentBridge } from '../../services/canvasChatAgent.service';
import type { CanvasBridgeBindings } from './canvasBridgeBindings';
import { createCanvasBridgeRuntime } from './createCanvasBridgeRuntime';
import { createCanvasBridgeRequestRegistry } from './canvasBridgeRequestRegistry';
import { executeCanvasBridgeRequest } from './canvasBridgeExecution';
import { resolveCanvasBridgeVisionAssets } from './canvasBridgeVisionAssets';
import { createCanvasExternalRuntime, type ExternalRequest } from './canvasExternalRuntime';
import { generateCanvasGameImage } from './canvasGameTools';
import { registerCanvasMcpHost } from './canvasMcpHost';
import { readCanvasExternalImage } from './canvasExternalImage';
import { componentRunOutput, isComponentRunNode, readComponentRunOutcome } from './canvasAgentComponentRun';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { hasCanvasGenerationOutput } from '../../utils/resolveNodeReferenceUrl';
import { invoke } from '@tauri-apps/api/core';
import { getProductionQueueJobs } from '../../stores/productionJobQueueStore';
import { waitForCanvasAgentProjectOpen } from './canvasAgentProjectActivity';
import type { BackgroundGeneration, BackgroundSnapshotInput } from './canvasAgentBackgroundDocument';
import { readStudioCanvasBackgroundTask } from '../generation/canvasGenerationBackground';
import { getProductionApiGatewayState } from '../../stores/productionApiGatewayStore';
import { matchesCanvasDocumentSession, stableDocumentSessionId } from './canvasAgentDocumentSession';
import type { HistoryUpdater } from '../history/historyWritePlan';
import { isCanvasViewInteracting, subscribeCanvasViewInteracting } from '../../utils/canvasDragState';

function waitBriefCanvasIdle(maxWaitMs = 300): Promise<void> {
    if (!isCanvasViewInteracting()) return Promise.resolve();
    return new Promise((resolve) => {
        let settled = false;
        let timer: number | null = null;
        let unsub: (() => void) | null = null;
        const done = () => {
            if (settled) return;
            settled = true;
            if (timer != null) window.clearTimeout(timer);
            unsub?.();
            resolve();
        };
        timer = window.setTimeout(done, maxWaitMs);
        unsub = subscribeCanvasViewInteracting((active) => {
            if (!active) done();
        });
    });
}

/** One stable bridge; committed document sessions isolate queued work and duplicate receipts. */
export function useCanvasAgentBridge(bindings: CanvasBridgeBindings & {
    readBackgroundSnapshot: (input: BackgroundSnapshotInput) => ReturnType<CanvasBridgeBindings['getState']>;
    historyRef: { current: HistoryItem[] };
    setHistory: (update: HistoryUpdater) => void;
    runEditImage: import('../generation/editImage/editImageExecution').EditImageRunner;
    runLocalImageUpscale?: (payload: Record<string, unknown>, readCanvasImage: (nodeId: string) => Promise<{ data: string; mimeType: string }>, check: () => void) => Promise<Record<string, unknown>>;
    renameProject?: (
        projectId: string | null,
        name: string,
        opts: { onlyIfUntitled?: boolean },
        check: () => void,
    ) => Promise<{ ok: boolean; projectId: string | null; previousName: string; projectName: string; renamed: boolean }>;
}) {
    const latest = useRef(bindings), session = useRef<object>({}), mounted = useRef(false);
    const [initialSessionId] = useState(() => stableDocumentSessionId(bindings.projectId));
    const documentSessionId = useRef(initialSessionId);
    const loading = useRef<{ done: Promise<void>; finish: () => void } | null>(null);
    const [backgroundRuns, setBackgroundRuns] = useState<BackgroundGeneration[]>([]);
    const finishBackgroundRun = (run: BackgroundGeneration) => setBackgroundRuns(current => current.filter(item => item !== run));
    const gatewayAllowsWrite = () => {
        const { enabled, scopes } = getProductionApiGatewayState().settings;
        return mounted.current && enabled && scopes.includes('read') && scopes.includes('run') && scopes.includes('control');
    };
    useLayoutEffect(() => { latest.current = bindings; });
    // In-flight work is still isolated per load via session.current; only a different project changes the external ID.
    useLayoutEffect(() => {
        session.current = {};
        documentSessionId.current = stableDocumentSessionId(bindings.projectId);
        if (!bindings.projectLoading) {
            loading.current?.finish();
            loading.current = null;
        } else if (!loading.current) {
            let finish!: () => void;
            const done = new Promise<void>(resolve => { finish = resolve; });
            loading.current = { done, finish };
        }
    }, [bindings.projectId, bindings.projectLoading]);
    const [external] = useState(() => createCanvasExternalRuntime({
        context: () => ({ projectId: latest.current.projectIdRef.current, documentSessionId: documentSessionId.current,
            ready: mounted.current && !latest.current.projectLoading }),
        state: () => latest.current.getState(),
        backgroundScope: request => mounted.current && matchesCanvasDocumentSession(request.projectId, request.documentSessionId),
        resolveDocumentSession: async projectId => {
            const { listProjects } = await import('../../utils/projectStore');
            if (!(await listProjects()).some(project => project.id === projectId)) throw new Error('project_not_found: 找不到目标画布');
            return stableDocumentSessionId(projectId);
        },
        waitForProject: id => waitForCanvasAgentProjectOpen(id) ??
            (latest.current.projectIdRef.current === id ? loading.current?.done : undefined),
        backgroundDocument: async projectId => {
            const { openCanvasAgentBackgroundDocument } = await import('./canvasAgentBackgroundDocument');
            return openCanvasAgentBackgroundDocument(projectId, {
                snapshot: latest.current.readBackgroundSnapshot,
                historyRef: latest.current.historyRef,
                platformGroups: latest.current.capabilitiesRef.current.platformGroups,
                assertWritable: () => { if (!gatewayAllowsWrite()) throw new Error('permission_denied: 当前连接未获生成与编辑权限'); },
                start: run => setBackgroundRuns(current => [...current, run]),
            });
        },
        readPsd: async (owner,payload) => (await import('../../features/psdWorkbench/psdWorkbench')).readPsdForMcp(owner,payload),
        renameProject: async (projectId, name, opts, checkScope) => {
            const check = () => {
                checkScope();
                if (!gatewayAllowsWrite()) throw new Error('permission_denied: 当前连接未获修改画布名称权限');
            };
            check();
            if (!latest.current.renameProject) throw new Error('画布重命名桥接未就绪');
            return latest.current.renameProject(projectId, name, opts, check);
        },
        runLocalImageUpscale: async (payload, document, checkScope) => {
            const check = () => {
                checkScope();
                if (payload.mode !== 'status' && !gatewayAllowsWrite()) {
                    throw new Error('permission_denied: 当前连接未获本地图像放大执行权限');
                }
            };
            check();
            if (!latest.current.runLocalImageUpscale) throw new Error('本地图像放大桥接未就绪');
            return latest.current.runLocalImageUpscale(payload, (nodeId) => document.image(nodeId, 0), check);
        },
        generateGameImage: async (payload, state, image, checkScope) => {
            const { isStorageTransactionActive } = await import('../../utils/cacheStorageGuard');
            const check = () => {
                checkScope();
                if (!gatewayAllowsWrite()) throw new Error('当前连接未获生成与编辑权限');
                if (isStorageTransactionActive()) throw new Error('存储位置正在切换，请稍后再试');
            };
            check();
            return generateCanvasGameImage(payload, state, image, latest.current.runEditImage, check);
        },
        editPsd: async (owner,payload,requestId,document,checkScope) => {
            const { editPsd } = await import('../../features/psdWorkbench/psdWorkbench');
            const check = () => { checkScope(); if (!gatewayAllowsWrite()) throw new Error('当前连接未获生成与编辑权限'); };
            const readImage = async () => {
                const id = String(payload.nodeId || '');
                if (!document.state().nodes.some(n => n.id === id)) throw new Error('请选择当前画布的图片节点');
                const image = await document.image(id,0);
                return (await fetch(`data:${image.mimeType};base64,${image.data}`)).blob();
            };
            const receipt = await editPsd(owner, payload as import('../../features/psdWorkbench/psdWorkbench').PsdEdit,
                requestId, latest.current.runEditImage, {
                    check, image: payload.nodeId ? readImage : undefined,
                    setHistory: latest.current.setHistory, projectId: document.state().projectId,
                });
            return { ok: true, results: [receipt] };
        },
        capabilities: () => {
            const { nodes, actions, connectionRules, workflows, platformGroups, actionEnvelope } = latest.current.capabilitiesRef.current;
            return { nodes, actions, connectionRules, workflows, platformGroups, actionEnvelope, protocol: 'canvas/v1', psdWorkbench: { read: 'canvas_psd_read', edit: 'canvas_psd_edit', receipt: 'canvas_get_task',
                batchGenerate:'同一目标图层的一组方案用一次 kind=generate 和有序 rows:[{label,prompt}] 提交，共用 model 和渠道设置，整批用一个任务回执。' },
                instructions: '先用目标 projectId 读取 state；已有 documentSessionId 时一起传入核对。目标无需在前台打开，使用返回的 projectId/documentSessionId 读图、编辑和生成，前台切换不影响后台任务。action 返回 taskId 后查 task，只有 completed=true 才是完成。' +
                    '模型按 state.visibleModels 的 channel/channelLabel 和 endpointId 核对渠道，provider 是显示名称；payload.model 传匹配渠道的唯一 id，payload.channel 传 channel 或 endpointId（soonstudio=Soon）。同名 modelName 不代表同一渠道，OpenAI 的 -official 模型不能用 Soon/API 或 Fal 配置代替。批量操作在每个子操作填写 channel；没有匹配项时告知用户，不得自行换渠道。' };
        },
        execute: async (message, options) => {
            const token = session.current, b = latest.current;
            const runtime = createCanvasBridgeRuntime(b, () => {
                try { options.assertCurrent?.(); return gatewayAllowsWrite() && session.current === token; } catch { return false; }
            }, token, true);
            // External calls need the real dispatcher acknowledgement, never the legacy HTTP/CLI receipt.
            runtime.cliEnabled = () => false;
            // This protocol deduplicates by explicit request ID, not by a previous Recipe action's identical payload.
            runtime.lookupReceipt = () => null;
            return (await executeCanvasBridgeRequest({ ...message, requestId: `mcp:${message.requestId}` }, runtime, runtime.getActiveRun())).result;
        },
        task: taskRuntimeStore.getNodeSnapshot,
        backgroundTask: readStudioCanvasBackgroundTask,
        hasOutput: id => hasCanvasGenerationOutput(latest.current.nodesRef.current.find(node => node.id === id)),
        executionError: (id, startedAt) => {
            const node = latest.current.nodesRef.current.find(node => node.id === id);
            if (!node) return 'node_removed: 生成节点已移除，无法核验结果';
            const failed = getProductionQueueJobs().find(job => job.nodeId === id && job.projectId === latest.current.projectIdRef.current && job.createdAt >= startedAt &&
                (job.status === 'failed' || job.status === 'cancelled'));
            if (failed?.status === 'cancelled') return 'generation_cancelled: 生成已被取消，不会自动重发';
            return failed ? failed.lastError || 'generation_failed: 上游生成失败' : node.errorMsg || undefined;
        },
        image: (id, maxEdge) => readCanvasExternalImage(id, latest.current.nodesRef.current, maxEdge),
        componentOutput: id => {
            const node = latest.current.nodesRef.current.find(item => item.id === id);
            return isComponentRunNode(node) ? componentRunOutput(node) : null;
        },
        componentOutcome: (id, before) => readComponentRunOutcome(latest.current.nodesRef.current.find(item => item.id === id), before),
    }));
    useEffect(() => {
        let disposed = false;
        let unlisten: (() => void) | undefined;
        let pollTimer: number | null = null;
        const stopPolling = () => {
            if (pollTimer != null) {
                window.clearInterval(pollTimer);
                pollTimer = null;
            }
        };
        const ensurePolling = () => {
            if (disposed || pollTimer != null || !external.hasRunningTasks()) return;
            pollTimer = window.setInterval(() => {
                if (disposed) { stopPolling(); return; }
                // Avoid running task polling work in the middle of a pan/zoom gesture.
                if (isCanvasViewInteracting()) return;
                external.poll();
                if (!external.hasRunningTasks()) stopPolling();
            }, 500);
        };
        const receive = (payload: { rpcId: string; request: ExternalRequest }) => {
            if (disposed) return;
            const run = async () => {
                if (payload.request.operation === 'image' || payload.request.operation === 'state') {
                    await waitBriefCanvasIdle(300);
                }
                if (disposed) return { ok: false, error: 'canvas_unmounted' };
                const result = await external(payload.request);
                ensurePolling();
                return result;
            };
            void run().catch(error => ({ ok: false, error: error instanceof Error ? error.message : String(error) }))
                .then(result => invoke('canvas_external_reply', { rpcId: payload.rpcId, result }))
                .catch(error => console.warn('[CanvasMCP] reply failed', error));
        };
        const listener = (event: Event) => receive((event as CustomEvent).detail);
        window.addEventListener('canvas-external-request', listener);
        if ('__TAURI_INTERNALS__' in window || '__TAURI__' in window) {
            void import('@tauri-apps/api/event').then(({ listen }) => listen<{ rpcId: string; request: ExternalRequest }>(
                'canvas-external-request', event => receive(event.payload),
            )).then(stop => { if (disposed) stop(); else unlisten = stop; }).catch(error => console.warn('[CanvasMCP] listener failed', error));
        }
        return () => { disposed = true; stopPolling(); unlisten?.(); window.removeEventListener('canvas-external-request', listener); };
    }, [external]);
    const [registry] = useState(createCanvasBridgeRequestRegistry);
    const [bridge] = useState<CanvasChatAgentBridge>(() => ({
        getState: () => latest.current.getState(),
        executeAction: (message) => {
            const b = latest.current, token = session.current, projectId = b.projectId;
            const isCurrent = () => mounted.current && !latest.current.projectLoading &&
                session.current === token && latest.current.projectIdRef.current === projectId;
            if (!isCurrent()) return Promise.resolve({ ok: false, error: '画布项目尚未就绪，请稍后重试。' });
            const runtime = createCanvasBridgeRuntime(b, isCurrent, token);
            const run = runtime.getActiveRun(), requestId = String(message.requestId || '').trim();
            const key = requestId ? JSON.stringify([run?.id ?? null, requestId]) : '';
            return registry(token, projectId, key, isCurrent, () => executeCanvasBridgeRequest(message, runtime, run));
        },
        getCapabilities: () => latest.current.capabilitiesRef.current,
        resolveVisionAssets: async (nodeIds) => resolveCanvasBridgeVisionAssets(nodeIds, latest.current.nodesRef.current),
        setRedesignDirectionGate: (active) => { latest.current.redesignGateRef.current = active; },
        isRedesignDirectionGateActive: () => latest.current.redesignGateRef.current,
    }));
    useLayoutEffect(() => {
        mounted.current = true;
        const bridgeRef = latest.current.bridgeRef;
        bridgeRef.current = bridge;
        const stop = registerCanvasMcpHost({
            call: external,
            context: () => ({
                projectId: latest.current.projectIdRef.current,
                documentSessionId: documentSessionId.current,
                ready: mounted.current && !latest.current.projectLoading,
            }),
            projectName: () => {
                try { return latest.current.getState().projectName; } catch { return '未命名画布'; }
            },
        });
        return () => {
            mounted.current = false;
            loading.current?.finish();
            loading.current = null;
            stop();
            session.current = {};
            if (bridgeRef.current === bridge) bridgeRef.current = null;
        };
    }, [bridge, external]);
    return { backgroundRuns, finishBackgroundRun };
}
