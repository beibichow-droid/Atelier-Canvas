import type { GenerationDocumentSession } from '../../../app/generation/generationDocumentSession';
import { startExpandImageTask, type ExpandImageTask } from '../../../app/generation/expandImage/expandImagePublication';
import { captureRefreshCanvasWrites } from '../../../app/generation/generationDocumentCanvasWrites';
import type { ExpandSubmissionContext } from '../../../app/generation/expandImage/expandImageSubmission';
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type Dispatch,
    type SetStateAction,
} from 'react';
import { flushSync } from 'react-dom';
import type { ApiConfig } from '../../../config/api.types';
import type { CanvasNode, Connection, HistoryItem } from '../../../types';
import { buildExpandToolImageConfigList } from '../../../utils/paintToolModelIds';
import { cloneImageUrlToOwnedBlobUrl } from '../../../utils/image';
import { resolveGenMediaToolOriginalUrl } from './resolveGenMediaToolOriginalUrl';
import { getGenNodeOssOriginalUrl } from '../../../utils/globalOssMaterial';
import { contentStore } from '../../../utils/contentStore';
import { xianyiRemoveBackgroundHttp } from '../../../utils/xianyiRmbg';
import { patchInputImageAssetSettings } from '../../../utils/editImageHistoryLocalCache';
import { showAppToast } from '../../../utils/appToastBridge';
import { sanitizeGenerationApiErrorMessage } from '../../../utils/apiGenerationErrorMessage';

type RunExpandImage = (
    originalImageUrl: string,
    targetRatio: string,
    prompt: string,
    config: ApiConfig,
    scale?: number,
    scaleW?: number,
    scaleH?: number,
    resolution?: string,
    gptOptions?: {
        quality?: string;
        background?: string;
        outputFormat?: string;
        moderation?: string;
        sourceOffsetXRatio?: number;
        sourceOffsetYRatio?: number;
        onRemoteTaskId?: (remoteTaskId: string) => void;
        onProgress?: (progress: number) => void;
        platformGroup?: string;
        genUseAliyunOss?: boolean;
    },
) => Promise<string[] | null>;

type UseGenMediaExpandToolsParams = {
    documentSession?: GenerationDocumentSession;
    node: CanvasNode;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections?: Dispatch<SetStateAction<Connection[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds?: Dispatch<SetStateAction<Set<string>>>;
    nodes?: CanvasNode[];
    generateId: () => string;
    apiConfigs: ApiConfig[];
    liveDisplayUrl: string;
    runExpandImage?: RunExpandImage;
    setHistory?: Dispatch<SetStateAction<HistoryItem[]>>;
    setCroppingNodeId?: Dispatch<SetStateAction<string | null>>;
    setActiveDropdown?: Dispatch<SetStateAction<{ nodeId: string; type: string } | null>>;
    onOpenExpand: () => void;
};

function getNodeDomElement(nodeId: string): HTMLElement | null {
    const all = document.querySelectorAll<HTMLElement>('.node-wrapper[data-node-id]');
    for (const el of Array.from(all)) {
        if (el.dataset.nodeId === nodeId) return el;
    }
    return null;
}

/**
 * 绘画节点：智能扩图 + 鲜艺抠图。
 * ExpandModal lazy；扩图结果落到 preview；抠图新建 input-image。
 */
export function useGenMediaExpandTools({
    documentSession,
    node,
    updateNode,
    setNodes,
    setConnections,
    setSelectedNodeId,
    setSelectedNodeIds,
    nodes,
    generateId,
    apiConfigs,
    liveDisplayUrl,
    runExpandImage,
    setHistory,
    setCroppingNodeId,
    setActiveDropdown,
    onOpenExpand,
}: UseGenMediaExpandToolsParams) {
    const [expandModalOpen, setExpandModalOpen] = useState(false);
    const [expandModalImageUrl, setExpandModalImageUrl] = useState('');
    const [expandGenerating, setExpandGenerating] = useState(false);
    const [isXianyiRembgProcessing, setIsXianyiRembgProcessing] = useState(false);
    const pendingExpandRef = useRef<ExpandImageTask | null>(null);

    const expandImageConfigs = useMemo(
        () =>
            buildExpandToolImageConfigList(apiConfigs, {
                includeJimengNative: true,
            }),
        [apiConfigs],
    );

    const canOpenExpand = Boolean(runExpandImage && expandImageConfigs.length > 0);

    useEffect(() => {
        const sett = (node.settings || {}) as Record<string, unknown>;
        const isOn = Boolean(sett.expandToolActive);
        if (expandModalOpen && !isOn) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    expandToolActive: true,
                    suppressHoverUi: true,
                },
            });
        } else if (!expandModalOpen && isOn) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    expandToolActive: undefined,
                    suppressHoverUi: undefined,
                },
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [expandModalOpen, node.id]);

    const hideExpandSourceDom = useCallback((nodeId: string) => {
        const el = getNodeDomElement(nodeId);
        if (!el) return;
        el.style.opacity = '0';
        el.style.visibility = 'hidden';
        el.style.pointerEvents = 'none';
    }, []);

    const restoreExpandSourceNode = useCallback(() => {
        const lease = documentSession?.lease();
        if (lease && !lease.isCurrent()) return;
        const el = getNodeDomElement(node.id);
        if (el) {
            el.style.removeProperty('opacity');
            el.style.removeProperty('visibility');
            el.style.removeProperty('pointer-events');
        }
        setNodes?.(previous => lease && !lease.isCurrent() ? previous : previous.map(current => current.id === node.id
            ? { ...current, settings: { ...current.settings, _expandSourceHidden: undefined } } : current));
    }, [documentSession, node.id, setNodes]);

    const releaseExpandModalImageUrl = useCallback((url: string) => {
        const u = String(url || '').trim();
        if (!u.startsWith('blob:')) return;
        try {
            URL.revokeObjectURL(u);
        } catch {
            /* ignore */
        }
    }, []);

    const finishExpandEditor = useCallback(
        (options?: { generating?: boolean }) => {
            const lease = documentSession?.lease();
            if (lease && !lease.isCurrent()) return;
            const el = getNodeDomElement(node.id);
            if (el) {
                el.style.removeProperty('opacity');
                el.style.removeProperty('visibility');
                el.style.removeProperty('pointer-events');
            }
            if (setNodes) {
                setNodes((prev) =>
                    lease && !lease.isCurrent() ? prev : prev.map((n) =>
                        n.id === node.id
                            ? {
                                  ...n,
                                  settings: {
                                      ...(n.settings || {}),
                                      _expandSourceHidden: undefined,
                                      _expandSuppressPlus: true,
                                      expandToolActive: undefined,
                                      suppressHoverUi: undefined,
                                  },
                              }
                            : n,
                    ),
                );
            }
            setExpandModalOpen(false);
            setExpandModalImageUrl((prev) => {
                releaseExpandModalImageUrl(prev);
                return '';
            });
            setActiveDropdown?.((prev) => (prev?.nodeId === node.id ? null : prev));
            setSelectedNodeId?.(null);
            setSelectedNodeIds?.(new Set());
            if (options?.generating) {
                setExpandGenerating(true);
            } else {
                setExpandGenerating(false);
                pendingExpandRef.current = null;
            }
        },
        [
            documentSession,
            node.id,
            setNodes,
            setActiveDropdown,
            setSelectedNodeId,
            setSelectedNodeIds,
            releaseExpandModalImageUrl,
        ],
    );

    const resolveExpandSourceUrl = useCallback(async (): Promise<string> => {
        const oss = getGenNodeOssOriginalUrl(node);
        if (typeof oss === 'string' && oss.trim() && !/\/thumbnails\//i.test(oss)) {
            return oss.trim();
        }
        try {
            const resolved = await resolveGenMediaToolOriginalUrl(node, liveDisplayUrl);
            const url = String(resolved.url || '').trim();
            if (url) return url;
        } catch {
            /* fall through */
        }
        return String(liveDisplayUrl || '').trim();
    }, [node, liveDisplayUrl]);

    const openExpand = useCallback(async () => {
        if (!canOpenExpand) {
            showAppToast('error', '当前无可用扩图模型配置');
            return;
        }
        const lease = documentSession?.lease();
        const valid = () => !lease || lease.isCurrent();
        if (!valid()) return;
        onOpenExpand();
        const content = await resolveExpandSourceUrl();
        if (!valid()) return;
        if (!content) {
            showAppToast('error', '无法解析图片地址');
            return;
        }
        let snapshotUrl = content;
        if (content.startsWith('blob:') || content.startsWith('data:')) {
            try {
                snapshotUrl = await cloneImageUrlToOwnedBlobUrl(content);
            } catch {
                showAppToast('error', '无法读取本地缓存原图');
                return;
            }
        }
        if (!valid()) {
            if (snapshotUrl !== content && snapshotUrl.startsWith('blob:')) URL.revokeObjectURL(snapshotUrl);
            return;
        }
        hideExpandSourceDom(node.id);
        setNodes?.(previous => valid() ? previous.map(current => current.id === node.id
            ? { ...current, settings: { ...current.settings, _expandSourceHidden: true } } : current) : previous);
        setExpandModalImageUrl(snapshotUrl);
        setExpandModalOpen(true);
    }, [
        documentSession,
        setNodes,
        canOpenExpand,
        onOpenExpand,
        resolveExpandSourceUrl,
        hideExpandSourceDom,
        node,
        updateNode,
    ]);

    const closeExpand = useCallback(() => {
        if (pendingExpandRef.current?.isCurrent()) return;
        // 互斥关闭时：未打开则勿跑 finish（会清空画布选中）
        if (!expandModalOpen && !expandModalImageUrl) return;
        finishExpandEditor();
        restoreExpandSourceNode();
    }, [expandModalOpen, expandModalImageUrl, finishExpandEditor, restoreExpandSourceNode]);

    const handleExpandStartGenerate = useCallback(
        (modelId?: string, modelName?: string, context?: ExpandSubmissionContext) => {
            if (!expandModalOpen || !setNodes) return null;
            const task = startExpandImageTask({ documentSession, ...context, sourceNode: node,
                existingNodes: nodes ?? [], modelId, modelName, generateId, setNodes, setConnections, setHistory,
                onSettled: (finished, error) => {
                    if (pendingExpandRef.current !== finished) return;
                    pendingExpandRef.current = null;
                    setExpandGenerating(false);
                    if (error) showAppToast('error', sanitizeGenerationApiErrorMessage(error.message || '扩图失败'));
                },
            });
            if (!task) {
                showAppToast('error', '本节点已有扩图任务，或当前项目尚未就绪');
                return null;
            }
            pendingExpandRef.current = task;
            finishExpandEditor({ generating: true });
            return task;
        },
        [documentSession, expandModalOpen, setNodes, finishExpandEditor, node, nodes, generateId, setConnections, setHistory],
    );

    const runXianyiRembg = useCallback(async () => {
        if (!setNodes) return;
        const writes = captureRefreshCanvasWrites(setNodes, documentSession);
        if (!writes.isCurrent()) return;
        if (setCroppingNodeId) {
            flushSync(() => setCroppingNodeId(node.id));
        }
        setIsXianyiRembgProcessing(true);
        try {
            let imageUrl = await resolveExpandSourceUrl();
            if (!imageUrl) throw new Error('无法解析图片内容');
            if (contentStore.isContentRef(imageUrl)) {
                await contentStore.init();
                const contentId = contentStore.extractId(imageUrl);
                const resolved = await contentStore.get(contentId);
                if (!resolved) throw new Error('无法解析图片内容');
                imageUrl = resolved;
            }
            const inputBlob = await fetch(imageUrl).then((r) => r.blob());
            const outBlob = await xianyiRemoveBackgroundHttp(inputBlob, { crop: false });
            const assetId = `cutout_xianyi_${node.id}_${Date.now()}`;
            const { assetStore } = await import('../../../utils/assetStore');
            await assetStore.init();
            await assetStore.saveBlobAsset(assetId, outBlob, 'file://xianyi-rmbg-local');
            const cutoutUrl = await assetStore.getAssetUrl(assetId);
            if (!cutoutUrl) throw new Error('保存抠图到资源缓存失败');
            let baseName = node.nodeName?.trim();
            if (!baseName || baseName === '未命名节点') {
                const prompt = node.prompt && typeof node.prompt === 'string' ? node.prompt : '';
                baseName = prompt.replace(/\.[^/.]+$/, '').trim();
            }
            baseName = baseName || '绘画';
            const newNode: CanvasNode = {
                id: generateId(),
                type: 'input-image',
                nodeName: `${baseName}_抠图(鲜艺)`,
                x: node.x + node.width + 24,
                y: node.y,
                width: node.width,
                height: node.height,
                content: cutoutUrl,
                prompt: '',
                settings: patchInputImageAssetSettings({}, assetId, cutoutUrl),
            };
            if (!writes.isCurrent()) return;
            writes.setNodes((prev) => [...prev, newNode]);
            showAppToast('success', '鲜艺抠图完成');
        } catch (e) {
            console.error('[GenMediaExpand] 智能抠图（鲜艺）失败:', e);
            const msg = e instanceof Error ? e.message : String(e);
            const isConnRefused = /localhost:30092|ECONNREFUSED|Failed to fetch|网络|连接/i.test(msg);
            showAppToast(
                'error',
                isConnRefused
                    ? '无法连接鲜艺本地接口（http://localhost:30092/rmbg）。请先打开鲜艺 AI 抠图桌面端后重试。'
                    : msg || '智能抠图（鲜艺）失败',
            );
        } finally {
            setIsXianyiRembgProcessing(false);
            setCroppingNodeId?.(null);
        }
    }, [
        setNodes,
        documentSession,
        setCroppingNodeId,
        node,
        resolveExpandSourceUrl,
        generateId,
    ]);

    /** 卸载时清掉扩图隐藏标记，避免节点永久不可见 */
    useEffect(() => {
        const lease = documentSession?.lease();
        return () => {
            if (!setNodes || (lease && !lease.isCurrent())) return;
            setNodes((prev) => {
                if (lease && !lease.isCurrent()) return prev;
                const current = prev.find((n) => n.id === node.id);
                if (!current) return prev;
                if (!(current.settings as Record<string, unknown> | undefined)?._expandSourceHidden) {
                    return prev;
                }
                return prev.map((n) =>
                    n.id === node.id
                        ? {
                              ...n,
                              settings: {
                                  ...(n.settings || {}),
                                  _expandSourceHidden: undefined,
                                  expandToolActive: undefined,
                              },
                          }
                        : n,
                );
            });
        };
    }, [documentSession, node.id, setNodes]);

    return {
        expandModalOpen,
        expandModalImageUrl,
        expandGenerating,
        expandImageConfigs,
        canOpenExpand,
        isXianyiRembgProcessing,
        openExpand,
        closeExpand,
        runXianyiRembg,
        handleExpandStartGenerate,
        runExpandImage,
    };
}
