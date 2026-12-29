import type { LightboxItem } from '../UI/Lightbox';
/**
 * 即梦官方 AI 智能超清节点
 * 基于火山引擎 visual API：CVSync2AsyncSubmitTask / CVSync2AsyncGetResult
 * 输入 1 张图 → 超清到 4K/8K，结果写回本节点；若下游已手动连接预览则同步更新（不自动新建预览）
 *
 * UI：与图片增强（Topaz）一致——紧凑媒体预览壳 + 底部浮层设置面板。
 *
 * 后端需实现代理（火山引擎需鉴权）：
 * - POST {baseUrl}/jimeng/visual/super-resolution/submit
 *   Body: { req_key, binary_data_base64 或 image_urls, resolution, scale }
 *   返回: { code: 10000, data: { task_id } }
 * - POST {baseUrl}/jimeng/visual/super-resolution/result
 *   Body: { req_key, task_id, req_json: '{"return_url":true}' }
 *   返回: { code: 10000, data: { status, image_urls } }
 * baseUrl 使用即梦智能超清独立官方接口配置。
 *
 * 【修复打包后裂图】桌面拖入画布后节点 content 可能为 content_ref，需解析后再用于 img 显示和 API 提交。
 */

import { useAgentRunRequest } from './useAgentRunRequest';
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Image as ImageIcon, Loader2, ArrowUp, ChevronDown } from 'lucide-react';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { compressImageForSuperRes } from '../../utils/image';
import {
    getMediaHostingNodeToggleLabel,
    getMediaHostingNodeToggleTitle,
    getMediaHostingProvider,
    isGlobalOssUploadEnabled,
    isMediaHostingOssConfigured,
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    type MediaHostingProvider,
} from '../../utils/mediaHostingOss';
import {
    buildHistoryItemPatchFromGlobalOss,
    isLikelyOssThumbnailPixelSize,
    resolveGenImageCompletion,
} from '../../utils/globalOssMaterial';
import { resolveInputImageAssetIdForDownstream } from '../../utils/editImageHistoryLocalCache';
import { ensureBuiltinJimengSuperResProxy, resolveJimengSuperResRequestBaseUrl, validateJimengSuperResApiKeyFormat, parseVolcengineAuthErrorMessage } from '../../utils/jimengSuperResUrl';
import {
    getManagedLocalObjectBlob,
    safeRevokeObjectURL,
} from '../../utils/localObjectUrlRegistry';
import { contentStore } from '../../utils/contentStore';
import { useFloatingPromptPanelBoundary } from '../../hooks/useFloatingPromptPanelBoundary';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS } from '../../constants/genPromptComposerLayout';
import { setGenPromptPanelOpen } from '../../utils/genPromptPanelOpenStore';
import { getLatestCanvasView, subscribeCanvasView } from '../../utils/canvasDragState';
import { selectCanvasNodeForInteraction } from '../../utils/canvasSelectionGuard';
import { applyCanvasNodeCompactMediaFitLive } from '../../utils/canvasNodeMediaFitLive';
import { getViewportMediaShellClass } from '../../utils/viewportMediaShell';
import { getOriginalDimensionsForDisplayUrl } from '../../utils/helpers';
import { parsePreviewSizeLabel } from './genImageVideo/utils/compactPreviewUtils';
import { getCanvasZoomBandOpacity } from '../../utils/canvasZoomBandOpacity';
import { CompactMediaResultToolbar } from './compactMedia/CompactMediaResultToolbar';
import { CompactMediaPreviewFailCard } from './compactMedia/CompactMediaPreviewFailCard';
import { getCompactMediaEmptyHint } from './compactMedia/compactMediaEmptyHint';
import { useCompactMediaResultActions } from './compactMedia/useCompactMediaResultActions';
import { GenerationNodeOverlay } from '../UI/GenerationNodeOverlay';
import { getCanvasImageLoadingProps } from '../../utils/canvasImageDecodePriority';
import { isTauriAssetProtocolUrl } from '../../utils/canvasStorageMode';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


async function blobToDataUrl(blob: Blob): Promise<string> {
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('本地资源转 Base64 失败'));
        reader.readAsDataURL(blob);
    });
}

async function blobUrlToDataUrl(blobUrl: string): Promise<string> {
    // 托管 URL 被误 revoke 后 fetch 会 ERR_FILE_NOT_FOUND，优先读 registry 内残留 Blob
    const managed = getManagedLocalObjectBlob(blobUrl);
    if (managed) return blobToDataUrl(managed);
    const blob = await fetch(blobUrl).then((r) => {
        if (!r.ok) throw new Error('无法读取本地 blob 资源');
        return r.blob();
    });
    return blobToDataUrl(blob);
}

function resolveJimengSuperResUpstreamAssetId(
    nodeId: string,
    connections: Connection[],
    nodes: CanvasNode[],
): string | undefined {
    const conn = connections.find((c) => c.to === nodeId && (!c.inputType || c.inputType === 'default'));
    const upstream = conn ? nodes.find((n) => n.id === conn.from) : undefined;
    if (!upstream) return undefined;
    return (
        resolveInputImageAssetIdForDownstream(upstream) ||
        upstream._contentAssetId ||
        (upstream.settings as { _contentAssetId?: string } | undefined)?._contentAssetId
    );
}

function formatJimengSizeLabel(w: number, h: number): string {
    return `${Math.round(w)}×${Math.round(h)}`;
}

const REQ_KEY = 'jimeng_i2i_seed3_tilesr_cvtob';
const JIMENG_SETTINGS_PANEL_WIDTH_PX = 400;

const RESOLUTION_CHOICES = [
    { value: '4k', label: '4K' },
    { value: '8k', label: '8K' },
] as const;

interface JimengSuperResNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    getConnectedInputImages: (nodeId: string) => string[];
    /** 即梦智能超清独立官方接口 URL（来自「模型接口配置」- 工具 栏） */
    jimengSuperResUrl?: string;
    /** 即梦智能超清独立官方接口 API Key（来自「模型接口配置」- 工具 栏） */
    jimengSuperResApiKey?: string;
    /** 全局 API Key（工具未单独配置时回退，须为火山访问控制 AK:SK） */
    globalApiKey?: string;
    generateId: () => string;
    setHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
    selectedNodeId?: string | null;
    setSelectedNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    setSelectedNodeIds?: React.Dispatch<React.SetStateAction<Set<string>>>;
    onGenPromptPanelUiChange?: (nodeId: string, active: boolean) => void;
    enableGenerationNodeAnimation?: boolean;
    setLightboxItem?: (item: LightboxItem) => void;
    setLightboxOpen?: React.Dispatch<React.SetStateAction<boolean>>;
    onDownloadSelected?: (nodeIds?: string[] | Set<string>) => void | Promise<void>;
}

export const JimengSuperResNodeInline: React.FC<JimengSuperResNodeInlineProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    setNodes,
    getConnectedInputImages,
    jimengSuperResUrl = '',
    jimengSuperResApiKey = '',
    globalApiKey = '',
    generateId,
    setHistory,
    setConnections: _setConnections,
    selectedNodeId = null,
    setSelectedNodeId,
    setSelectedNodeIds,
    onGenPromptPanelUiChange,
    enableGenerationNodeAnimation = true,
    setLightboxItem,
    setLightboxOpen,
    onDownloadSelected,
}) => {
    useUiLanguage();
    const [isGenerating, setIsGenerating] = useState(() => Boolean(node.isGenerating));
    const [progressFadeOut, setProgressFadeOut] = useState(false);
    const progressFillRef = useRef<HTMLDivElement | null>(null);
    const progressThinBarRef = useRef<HTMLDivElement | null>(null);
    const wasGeneratingRef = useRef(Boolean(node.isGenerating));
    const showGeneratingOverlay =
        isGenerating || Boolean(node.isGenerating) || progressFadeOut;

    useEffect(() => {
        const nowGenerating = isGenerating || Boolean(node.isGenerating);
        if (wasGeneratingRef.current && !nowGenerating) {
            setProgressFadeOut(true);
        }
        wasGeneratingRef.current = nowGenerating;
    }, [isGenerating, node.isGenerating]);

    const [error, setError] = useState<string | null>(null);
    /** 用于 img 显示的 URL（content_ref 解析后的 data URL，避免打包后裂图） */
    const [displayInputUrl, setDisplayInputUrl] = useState<string | null>(null);
    const [resultDisplayUrl, setResultDisplayUrl] = useState<string | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [canvasZoom, setCanvasZoom] = useState(() => getLatestCanvasView().zoom || 1);
    /** 本地缓存模式下：勾选后结果回传图床（与图片增强 / 动作迁移 genUseAliyunOss 一致） */
    const [genUseAliyunOss, setGenUseAliyunOss] = useState(
        () => Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss),
    );
    const [globalOssUploadEnabled, setGlobalOssUploadEnabled] = useState(() => isGlobalOssUploadEnabled());
    const [ossConfigured, setOssConfigured] = useState(() => isMediaHostingOssConfigured());
    const [mediaHostingProvider, setMediaHostingProvider] = useState<MediaHostingProvider>(() =>
        getMediaHostingProvider(),
    );
    const nodeSettingsRef = useRef(node.settings);
    useEffect(() => {
        nodeSettingsRef.current = node.settings;
    }, [node.settings]);

    const rootRef = useRef<HTMLDivElement | null>(null);
    const settingsHostRef = useRef<HTMLDivElement | null>(null);
    const settingsCardRef = useRef<HTMLDivElement | null>(null);
    const settingsOpenRef = useRef(false);
    settingsOpenRef.current = settingsOpen;

    const resolution = (node.settings?.resolution as string) || '4k';
    const scale = (node.settings?.scale as number) ?? 50;

    useEffect(() => {
        setGenUseAliyunOss(Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss));
    }, [node.id, node.settings?.genUseAliyunOss]);

    useEffect(() => {
        const sync = () => {
            setGlobalOssUploadEnabled(isGlobalOssUploadEnabled());
            setOssConfigured(isMediaHostingOssConfigured());
            setMediaHostingProvider(getMediaHostingProvider());
        };
        sync();
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);

    useEffect(() => {
        if (ossConfigured || globalOssUploadEnabled) return;
        if (!genUseAliyunOss) return;
        setGenUseAliyunOss(false);
        const latest = { ...(nodeSettingsRef.current as Record<string, unknown>) };
        if (latest.genUseAliyunOss) {
            updateNode(node.id, {
                settings: { ...latest, genUseAliyunOss: false },
            });
        }
    }, [ossConfigured, globalOssUploadEnabled, genUseAliyunOss, node.id, updateNode]);
    const inputImages = getConnectedInputImages(node.id);
    const inputUrl = inputImages[0] || null;
    const connectedUpstreamAssetId = useMemo(
        () => resolveJimengSuperResUpstreamAssetId(node.id, connections, nodes),
        [node.id, connections, nodes],
    );
    const isSelected = selectedNodeId === node.id;
    const resultContentRaw = typeof node.content === 'string' ? node.content.trim() : '';

    // 输入预览：展示 URL 常为缩略图（批量绘画右侧 output 节点等），解析为原图再显示
    useEffect(() => {
        if (!inputUrl) {
            setDisplayInputUrl(null);
            return;
        }
        let cancelled = false;
        let revokeUrl: string | null = null;
        void (async () => {
            try {
                const { resolveConnectedInputOriginalUrlAsync } = await import('../../utils/globalOssMaterial');
                const resolved = await resolveConnectedInputOriginalUrlAsync(
                    node.id,
                    inputUrl,
                    connections,
                    nodes,
                    { assetId: connectedUpstreamAssetId, mediaType: 'image' },
                );
                if (cancelled) {
                    if (resolved.startsWith('blob:') && resolved !== inputUrl) {
                        safeRevokeObjectURL(resolved);
                    }
                    return;
                }
                if (resolved.startsWith('blob:') && resolved !== inputUrl) {
                    revokeUrl = resolved;
                }
                setDisplayInputUrl(resolved || null);
            } catch (e) {
                console.error('[JimengSuperRes] 输入原图解析失败:', e);
                if (!cancelled) setDisplayInputUrl(inputUrl);
            }
        })();
        return () => {
            cancelled = true;
            safeRevokeObjectURL(revokeUrl);
        };
    }, [inputUrl, node.id, connections, nodes, connectedUpstreamAssetId]);

    // 结果预览：解析 content_ref
    useEffect(() => {
        if (!resultContentRaw) {
            setResultDisplayUrl(null);
            return;
        }
        let cancelled = false;
        void (async () => {
            let url = resultContentRaw;
            try {
                if (url.startsWith('content_ref:')) {
                    await contentStore.init();
                    const resolved = await contentStore.get(contentStore.extractId(url));
                    if (resolved) url = resolved;
                }
            } catch {
                /* keep raw */
            }
            if (!cancelled) setResultDisplayUrl(url);
        })();
        return () => {
            cancelled = true;
        };
    }, [resultContentRaw]);

    const openSettingsPanel = useCallback(() => {
        selectCanvasNodeForInteraction(node.id, setSelectedNodeId, setSelectedNodeIds, 500, {
            forceSingle: true,
        });
        setGenPromptPanelOpen(node.id, true);
        onGenPromptPanelUiChange?.(node.id, true);
        setSettingsOpen(true);
    }, [node.id, onGenPromptPanelUiChange, setSelectedNodeId, setSelectedNodeIds]);

    const closeSettingsPanel = useCallback(() => {
        setSettingsOpen(false);
        setGenPromptPanelOpen(node.id, false);
        onGenPromptPanelUiChange?.(node.id, false);
    }, [node.id, onGenPromptPanelUiChange]);

    const wasSelectedRef = useRef(false);
    useEffect(() => {
        if (isSelected && !wasSelectedRef.current) {
            openSettingsPanel();
        } else if (!isSelected && settingsOpenRef.current) {
            closeSettingsPanel();
        }
        wasSelectedRef.current = isSelected;
        // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional edge trigger
    }, [isSelected]);

    useEffect(() => {
        return () => {
            setGenPromptPanelOpen(node.id, false);
            onGenPromptPanelUiChange?.(node.id, false);
        };
    }, [node.id, onGenPromptPanelUiChange]);

    useEffect(() => {
        setCanvasZoom(getLatestCanvasView().zoom || 1);
        return subscribeCanvasView((view) => {
            setCanvasZoom(view.zoom || 1);
        });
    }, []);

    useEffect(() => {
        if (!settingsOpen) return;
        const onDown = (e: MouseEvent) => {
            const t = e.target as Node | null;
            if (!t) return;
            if (rootRef.current?.contains(t)) return;
            if (settingsHostRef.current?.contains(t)) return;
            closeSettingsPanel();
        };
        window.addEventListener('mousedown', onDown, true);
        return () => window.removeEventListener('mousedown', onDown, true);
    }, [settingsOpen, closeSettingsPanel]);

    const settingsBoundary = useFloatingPromptPanelBoundary({
        hostRef: settingsHostRef,
        open: settingsOpen,
        zoom: canvasZoom,
        remeasureKey: `${settingsOpen}`,
        stabilizeNodeId: node.id,
    });
    useApplyCanvasLockedUiScale(settingsCardRef, '50% 0%', settingsOpen);

    const applyResultMediaFit = useCallback(
        (mw: number, mh: number) => {
            if (!(mw > 0) || !(mh > 0)) return;
            applyCanvasNodeCompactMediaFitLive({
                nodeId: node.id,
                mw,
                mh,
                setNodes,
                currentWidth: node.width,
                currentHeight: node.height,
                hasCustomSize: false,
                actualSizeLabel: { w: mw, h: mh },
            });
        },
        [node.height, node.id, node.width, setNodes],
    );

    const canvasZoomMediaOpacity = getCanvasZoomBandOpacity(canvasZoom);
    const {
        previewFailed,
        previewNonce,
        markPreviewFailed,
        retryPreview,
        handleDownload,
        handleFullscreen,
    } = useCompactMediaResultActions({
        node,
        resultUrl: resultDisplayUrl,
        mediaType: 'image',
        onDownloadSelected,
        setLightboxItem,
        setLightboxOpen,
    });

    const baseUrl = resolveJimengSuperResRequestBaseUrl(jimengSuperResUrl || '');
    const apiKey = (jimengSuperResApiKey || globalApiKey || '').trim();

    const formatSubmitError = (status: number, data: Record<string, unknown>, statusText: string): string => {
        const volcMsg = parseVolcengineAuthErrorMessage(data, status);
        if (volcMsg) return volcMsg;
        const upstreamMsg =
            (typeof data.message === 'string' && data.message) ||
            (typeof data.error === 'string' && data.error) ||
            '';
        if (status === 400 && upstreamMsg) return upstreamMsg;
        return upstreamMsg || statusText || '提交失败';
    };

    const handleGenerate = useCallback(async () => {
        if (!baseUrl) {
            setError('请在「模型接口配置」- 工具 中填写即梦智能超清的 BASE URL');
            return;
        }
        if (!apiKey) {
            setError('请在「模型接口配置」→ 工具 → 即梦智能超清（或全局 API Key）填写火山访问控制的 AK:SK，格式 AccessKeyId:SecretAccessKey');
            return;
        }
        const keyFormatError = validateJimengSuperResApiKeyFormat(apiKey);
        if (keyFormatError) {
            setError(keyFormatError);
            return;
        }
        if (!inputUrl) {
            setError('请先连接一张图片（图片输入或预览节点）');
            return;
        }
        setError(null);
        setProgressFadeOut(false);
        setIsGenerating(true);
        updateNode(node.id, { isGenerating: true, errorMsg: '' });
        const startedAt = Date.now();
        const historyId = setHistory ? generateId() : '';
        if (setHistory) {
            const pendingItem: HistoryItem = {
                id: historyId,
                url: '',
                type: 'image',
                prompt: `即梦智能超清 ${resolution}`,
                time: new Date().toLocaleTimeString(),
                status: 'generating',
                progress: 5,
                modelName: '即梦智能超清',
                sourceNodeId: node.id,
                startTime: startedAt,
            };
            const useOssBackup =
                Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss) ||
                isGlobalOssUploadEnabled();
            setHistory((prev) => [pendingItem, ...(useOssBackup ? prev : prev.slice(0, 99))]);
        }

        let revokeAfter: string | null = null;
        try {
            if (!(await ensureBuiltinJimengSuperResProxy())) {
                throw new Error('内置即梦智能超清代理启动失败');
            }
            const { resolveConnectedInputOriginalUrlAsync } = await import('../../utils/globalOssMaterial');
            const useOssBackup =
                Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss) ||
                isGlobalOssUploadEnabled();
            // 火山接口走 base64，本地仍需读盘；节点级 OSS 勾选只影响结果备份，不改变提交形态
            const isLocalMode = !isGlobalOssUploadEnabled();
            const conn = connections.find((c) => c.to === node.id && (!c.inputType || c.inputType === 'default'));
            const upstream = conn ? nodes.find((n) => n.id === conn.from) : undefined;
            const assetId = connectedUpstreamAssetId;
            const hint =
                typeof upstream?.settings?._localOriginalUrlHint === 'string'
                    ? String(upstream.settings._localOriginalUrlHint).trim()
                    : undefined;

            let loadableUrl = await resolveConnectedInputOriginalUrlAsync(
                node.id,
                inputUrl,
                connections,
                nodes,
                { assetId, mediaType: 'image' },
            );
            if (!loadableUrl) throw new Error('无法解析输入原图');

            let compressSource = loadableUrl;
            if (isLocalMode) {
                // 本地缓存：优先按 assetId 直读 Blob→data URL，避免 fetch(blob:) /
                // 误 revoke 托管 object URL、或 asset.localhost 无法进压缩链
                let localDataUrl: string | null = null;
                if (assetId) {
                    try {
                        const { readLocalOriginalAssetBlob } = await import('../../utils/historyLocalAssetResolve');
                        // 生成 API：禁止 preview_ 缩略图兜底，避免把 512 WebP 当原图发出
                        const originalBlob = await readLocalOriginalAssetBlob(assetId, hint, {
                            allowPreviewFallback: false,
                        });
                        if (originalBlob && originalBlob.size > 0) {
                            localDataUrl = await blobToDataUrl(originalBlob);
                        }
                    } catch (e) {
                        console.warn('[JimengSuperRes] assetId 直读原图失败，回退 URL 链:', e);
                    }
                }

                if (!localDataUrl && (loadableUrl.startsWith('blob:') || isTauriAssetProtocolUrl(loadableUrl))) {
                    try {
                        localDataUrl = await blobUrlToDataUrl(loadableUrl);
                    } catch {
                        const { recoverDeadBlobUrl } = await import('../../utils/helpers');
                        const recovered = await recoverDeadBlobUrl(loadableUrl, [assetId]);
                        if (!recovered) {
                            throw new Error('无法读取本地原图，请重新连接图片来源');
                        }
                        // recover 可能返回托管 URL；仅对非托管临时 URL 登记回收
                        const recoveredManaged = getManagedLocalObjectBlob(recovered);
                        if (recoveredManaged) {
                            localDataUrl = await blobToDataUrl(recoveredManaged);
                        } else {
                            localDataUrl = await blobUrlToDataUrl(recovered);
                            if (recovered.startsWith('blob:') && recovered !== inputUrl) {
                                revokeAfter = recovered;
                            }
                        }
                    }
                }

                if (!localDataUrl && loadableUrl.startsWith('data:')) {
                    localDataUrl = loadableUrl;
                }

                if (!localDataUrl) {
                    throw new Error('无法读取本地原图，请重新连接图片来源');
                }
                compressSource = localDataUrl;
            }

            // 使用压缩函数处理图片，确保符合 API 限制（最大 4.7MB，4096x4096）
            const base64OrUrl = await compressImageForSuperRes(
                compressSource,
                4.5 * 1024 * 1024, // 4.5MB
                4096, // 最大边长
                (msg) => console.log(`[智能超清] ${msg}`)
            );

            const submitUrl = `${baseUrl}/jimeng/visual/super-resolution/submit`;
            const submitBody = {
                req_key: REQ_KEY,
                binary_data_base64: [base64OrUrl],
                resolution: resolution === '8k' ? '8k' : '4k',
                scale: Math.max(0, Math.min(100, scale)),
            };

            const submitRes = await fetch(submitUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
                },
                body: JSON.stringify(submitBody),
            });

            const submitData = (await submitRes.json().catch(() => ({}))) as Record<string, unknown> & {
                code?: number;
                data?: { task_id?: string };
            };
            if (submitData.code !== 10000 || !submitData.data?.task_id) {
                const msg = formatSubmitError(submitRes.status, submitData, submitRes.statusText);
                setError(msg);
                setIsGenerating(false);
                updateNode(node.id, { isGenerating: false, errorMsg: msg });
                return;
            }

            const taskId = submitData.data.task_id;
            const resultUrlPath = `${baseUrl}/jimeng/visual/super-resolution/result`;
            const pollBody = {
                req_key: REQ_KEY,
                task_id: taskId,
                req_json: JSON.stringify({ return_url: true }),
            };

            const poll = async (attempt: number): Promise<string> => {
                const res = await fetch(resultUrlPath, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
                    },
                    body: JSON.stringify(pollBody),
                });
                const data = await res.json();
                if (data.code !== 10000) {
                    throw new Error(data.message || '查询失败');
                }
                const status = (data.data?.status || '').toLowerCase();
                if (status === 'done') {
                    const urls = data.data?.image_urls;
                    if (urls && urls.length > 0) return urls[0];
                    const b64 = data.data?.binary_data_base64;
                    if (b64 && b64.length > 0) return `data:image/jpeg;base64,${b64[0]}`;
                    throw new Error('结果中无图片');
                }
                if (status === 'not_found' || status === 'expired') {
                    throw new Error(status === 'expired' ? '任务已过期' : '任务未找到');
                }
                await new Promise(r => setTimeout(r, 2000));
                return poll(attempt + 1);
            };

            const resultImageUrl = await poll(0);
            const taskRefId = historyId || `jimeng_sr_${generateId()}`;
            const resolved = await resolveGenImageCompletion([resultImageUrl], taskRefId, {
                nodeId: node.id,
                model: 'jimeng-super-resolution',
            });
            let displayUrl = resolved.primaryDisplayUrl;
            const historyCloudPatch = resolved.usedOss && resolved.ossPack
                ? buildHistoryItemPatchFromGlobalOss(resolved.ossPack, { type: 'image' })
                : {};

            let localPreviewThumbAssetId: string | undefined;
            if (!resolved.usedOss && resolved.contentAssetId) {
                try {
                    const { persistGenResultPreviewThumbnail } = await import('../../utils/globalOssMaterial');
                    const remote0 = String(resolved.remoteUrls[0] || resultImageUrl || '').trim();
                    const thumbUrl = await persistGenResultPreviewThumbnail(
                        remote0 || displayUrl,
                        `preview_${resolved.contentAssetId}`,
                        resolved.contentAssetId,
                    );
                    if (thumbUrl) displayUrl = thumbUrl;
                    localPreviewThumbAssetId = `preview_${resolved.contentAssetId}`;
                } catch {
                    /* 缩略图非致命 */
                }
            }

            updateNode(node.id, {
                content: displayUrl,
                _contentAssetId: resolved.contentAssetId,
                isGenerating: false,
                errorMsg: '',
                settings: {
                    ...(node.settings || {}),
                    ...(resolved.ossPack?.ossSettings || {}),
                    generatedImages: resolved.generatedImages,
                    ...(!resolved.usedOss && resolved.contentAssetId
                        ? {
                              _contentAssetId: resolved.contentAssetId,
                              _localCacheAssetId: resolved.contentAssetId,
                              ...(localPreviewThumbAssetId ? { _thumbnailAssetId: localPreviewThumbAssetId } : {}),
                          }
                        : {}),
                },
            });
            const applyPreviewPatch = (previewNode: CanvasNode): CanvasNode => {
                const next: CanvasNode = {
                    ...previewNode,
                    content: displayUrl,
                    previewType: 'image',
                    _contentAssetId: resolved.usedOss ? undefined : resolved.contentAssetId,
                };
                if (resolved.usedOss && resolved.ossPack) {
                    next.settings = {
                        ...(previewNode.settings || {}),
                        ...(resolved.ossPack.ossSettings || {}),
                        previewOssRemoteUrl: resolved.remoteUrls[0],
                        generatedImages: resolved.generatedImages,
                        disableThumbnailCreationOnImport: true,
                    };
                } else {
                    const remote0 = String(resolved.remoteUrls[0] || resultImageUrl || '').trim();
                    next.settings = {
                        ...(previewNode.settings || {}),
                        ...(resolved.contentAssetId ? { _contentAssetId: resolved.contentAssetId } : {}),
                        ...(resolved.contentAssetId ? { _localCacheAssetId: resolved.contentAssetId } : {}),
                        ...(localPreviewThumbAssetId ? { _thumbnailAssetId: localPreviewThumbAssetId } : {}),
                        ...(remote0 ? { originalResultUrl: remote0 } : {}),
                        generatedImages: resolved.generatedImages,
                    };
                }
                return next;
            };

            // 仅同步已手动连接的下游预览；不再回传后自动新建/补连预览窗口
            const outgoing = connections.filter(c => c.from === node.id);
            const previewIds = outgoing
                .map(c => nodes.find(n => n.id === c.to))
                .filter((n): n is CanvasNode => n != null && n.type === 'preview')
                .map(n => n.id);
            if (previewIds.length > 0) {
                setNodes(prev => prev.map(n => (previewIds.includes(n.id) ? applyPreviewPatch(n) : n)));
            }
            if (setHistory && historyId) {
                setHistory(prev => prev.map((h) => (
                    h.id === historyId
                        ? {
                            ...h,
                            url: resolved.remoteUrls[0] || resultImageUrl,
                            status: 'completed',
                            progress: 100,
                            durationMs: Math.max(0, Date.now() - startedAt),
                            generationTime: `${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
                            errorMsg: '',
                            _assetId: resolved.contentAssetId,
                            ...historyCloudPatch,
                        }
                        : h
                )));
            }
            if (useOssBackup && !resolved.usedOss && historyId && resolved.contentAssetId) {
                void import('../../utils/historyOssBackup')
                    .then(({ scheduleHistoryOssAutoUpload }) => scheduleHistoryOssAutoUpload(historyId, [resolved.contentAssetId!]))
                    .catch(() => {});
            }
        } catch (e) {
            const msg = e instanceof Error ? e.message : '生成失败';
            setError(msg);
            updateNode(node.id, { isGenerating: false, errorMsg: msg });
            if (setHistory && historyId) {
                setHistory(prev => prev.map((h) => (
                    h.id === historyId ? { ...h, status: 'failed', progress: 0, errorMsg: msg } : h
                )));
            }
        } finally {
            safeRevokeObjectURL(revokeAfter);
            setIsGenerating(false);
        }
    }, [inputUrl, resolution, scale, baseUrl, apiKey, node.id, node.settings, connections, nodes, updateNode, setNodes, setHistory, generateId, connectedUpstreamAssetId]);

    const labelClass = `text-xs shrink-0 w-[4.5rem] ${isDark ? 'text-white/70' : 'text-zinc-500'}`;
    const segmentActive = isDark
        ? 'bg-white text-black border-white'
        : 'bg-zinc-900 text-white border-zinc-900';
    const segmentIdle = isDark
        ? 'border-white/20 text-white/90 hover:bg-white/5'
        : 'border-zinc-300 text-zinc-800 hover:bg-zinc-50';
    const canGenerate = Boolean(inputUrl) && !isGenerating;
    useAgentRunRequest(node, canGenerate, '请先连接一张图片（图片输入或预览节点）', handleGenerate, updateNode);

    const renderOssToggle = useCallback((): JSX.Element | null => {
        // 全局 OSS 已开时无需节点级勾选；未配置图床时也不展示
        if (globalOssUploadEnabled || !ossConfigured) return null;
        const ossLabel = getMediaHostingNodeToggleLabel(mediaHostingProvider);
        return (
            <label
                className={`sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
                onMouseDown={(e) => e.stopPropagation()}
                title={getMediaHostingNodeToggleTitle(mediaHostingProvider)}
            >
                <input
                    type="checkbox"
                    checked={genUseAliyunOss}
                    onChange={(e) => {
                        const next = e.target.checked;
                        setGenUseAliyunOss(next);
                        const latest = { ...(nodeSettingsRef.current as Record<string, unknown>) };
                        updateNode(node.id, {
                            settings: { ...latest, genUseAliyunOss: next },
                        });
                    }}
                    className="h-3 w-3 cursor-pointer"
                />
                <span className="whitespace-nowrap" title={tUi(ossLabel)}>
                    {tUi(ossLabel)}
                </span>
            </label>
        );
    }, [
        globalOssUploadEnabled,
        ossConfigured,
        mediaHostingProvider,
        genUseAliyunOss,
        isDark,
        node.id,
        updateNode,
    ]);

    const handlePreviewPointerDown = (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        if (e.ctrlKey || e.metaKey) return;
        const startX = e.clientX;
        const startY = e.clientY;
        let clickStillValid = true;
        const onMove = (ev: PointerEvent) => {
            if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) {
                clickStillValid = false;
            }
        };
        const onUp = (ev: PointerEvent) => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            if (!clickStillValid) return;
            if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) return;
            openSettingsPanel();
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    };

    return (
        <div ref={rootRef} className="relative w-full h-full overflow-visible">
            {isSelected && resultDisplayUrl ? (
                <CompactMediaResultToolbar
                    node={node}
                    isSelected={isSelected}
                    isDark={isDark}
                    canvasZoomMediaOpacity={canvasZoomMediaOpacity}
                    onDownload={handleDownload}
                    onFullscreen={handleFullscreen}
                />
            ) : null}
            <div
                data-jimeng-super-res-preview
                className={`relative w-full h-full rounded-2xl overflow-hidden cursor-pointer border-0 ${getViewportMediaShellClass(isDark)}`}
                onPointerDown={handlePreviewPointerDown}
            >
                {resultDisplayUrl ? (
                    <div className="flex h-full w-full min-h-0 min-w-0 items-center justify-center overflow-hidden rounded-2xl">
                        <img
                            key={`${resultDisplayUrl}:${previewNonce}`}
                            src={resultDisplayUrl}
                            alt={tUi("超清结果")}
                            className="h-full w-full min-h-0 min-w-0 object-contain"
                            draggable={false}
                            {...getCanvasImageLoadingProps(false)}
                            onError={markPreviewFailed}
                            onLoad={(e) => {
                                const img = e.currentTarget;
                                const mapped = getOriginalDimensionsForDisplayUrl(img.src);
                                const w = mapped?.width || img.naturalWidth;
                                const h = mapped?.height || img.naturalHeight;
                                if (!(w > 0 && h > 0)) return;
                                const fromThumb = !mapped && isLikelyOssThumbnailPixelSize(w, h);
                                applyResultMediaFit(w, h);
                                if (fromThumb) return;
                                const cached = parsePreviewSizeLabel(
                                    (node.settings as Record<string, unknown> | undefined)?.previewActualSize,
                                );
                                if (cached && !isLikelyOssThumbnailPixelSize(cached.w, cached.h)) {
                                    return;
                                }
                                updateNode(node.id, {
                                    settings: {
                                        ...(node.settings || {}),
                                        previewActualSize: formatJimengSizeLabel(w, h),
                                        previewSize: formatJimengSizeLabel(w, h),
                                        hasCustomSize: undefined,
                                    },
                                });
                            }}
                        />
                    </div>
                ) : (
                    <div
                        className={`absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center text-xs ${
                            isDark ? 'text-white/55' : 'text-zinc-500'
                        }`}
                    >
                        <ImageIcon size={22} className="opacity-70" />
                        <span>{getCompactMediaEmptyHint('image', Boolean(inputUrl))}</span>
                    </div>
                )}

                {showGeneratingOverlay && (
                    <div
                        data-compact-gen-progress-layer
                        className={`absolute inset-0 z-[60] overflow-hidden pointer-events-none transition-opacity duration-400 ease-out ${
                            progressFadeOut && !isGenerating && !node.isGenerating
                                ? 'opacity-0'
                                : 'opacity-100'
                        }`}
                        onTransitionEnd={(e) => {
                            if (e.propertyName !== 'opacity') return;
                            if (progressFadeOut && !isGenerating && !node.isGenerating) {
                                setProgressFadeOut(false);
                            }
                        }}
                        aria-hidden
                    >
                        <GenerationNodeOverlay
                            seed={node.id}
                            progressFillRef={progressFillRef}
                            progressThinBarRef={progressThinBarRef}
                            isDark={isDark}
                        />
                    </div>
                )}

                {previewFailed && resultDisplayUrl ? (
                    <CompactMediaPreviewFailCard isDark={isDark} onRetry={retryPreview} />
                ) : null}

                {error ? (
                    <div className="absolute bottom-2 left-2 right-2 z-20 rounded-lg bg-black/55 px-2 py-1 text-[11px] text-red-300">
                        {error}
                    </div>
                ) : null}
            </div>

            <div
                ref={settingsHostRef}
                data-gen-prompt-panel="true"
                className={settingsOpen ? GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS : 'hidden'}
                style={{
                    width: `min(${JIMENG_SETTINGS_PANEL_WIDTH_PX}px, 90vw)`,
                    maxWidth: `min(${JIMENG_SETTINGS_PANEL_WIDTH_PX}px, 90vw)`,
                    boxSizing: 'border-box',
                    ...settingsBoundary.style,
                }}
                onMouseDown={(e) => {
                    e.stopPropagation();
                    selectCanvasNodeForInteraction(node.id, setSelectedNodeId, setSelectedNodeIds, 500, {
                        forceSingle: true,
                    });
                }}
            >
                <div
                    ref={settingsCardRef}
                    className={`rounded-2xl border p-3 ${
                        isDark
                            ? 'border-white/15 bg-[#1f1f1f] text-white'
                            : 'border-zinc-200 bg-white text-zinc-900'
                    }`}
                    style={{
                        transition: 'none',
                        width: '100%',
                    }}
                >
                    <div className="mb-3 flex items-center gap-2">
                        <span
                            className={`inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium ${
                                isDark
                                    ? 'border-white/20 bg-[#121212] text-white'
                                    : 'border-zinc-300 bg-white text-zinc-900'
                            }`}
                        >
                            {tUi("智能超清")}</span>
                        <div
                            className={`h-8 w-8 shrink-0 overflow-hidden rounded-md border ${
                                isDark ? 'border-white/15 bg-black/30' : 'border-zinc-200 bg-zinc-50'
                            }`}
                        >
                            {displayInputUrl ? (
                                <img
                                    src={displayInputUrl}
                                    alt={tUi("输入")}
                                    className="h-full w-full object-cover"
                                    draggable={false}
                                />
                            ) : (
                                <div className="flex h-full w-full items-center justify-center opacity-40">
                                    <ImageIcon size={12} />
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="space-y-2.5">
                        <div className="flex items-center gap-2">
                            <span className={labelClass}>{tUi("模型选择")}</span>
                            <div
                                className={`h-9 flex-1 rounded-lg border px-3 flex items-center justify-between text-sm ${
                                    isDark ? 'border-white/20 bg-[#1f1f1f]' : 'border-zinc-300 bg-white'
                                }`}
                            >
                                <span>{tUi("即梦 AI")}</span>
                                <ChevronDown size={14} className="opacity-40" />
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            <span className={labelClass}>{tUi("输出分辨率")}</span>
                            <div className="flex flex-1 gap-2">
                                {RESOLUTION_CHOICES.map((item) => (
                                    <button
                                        key={item.value}
                                        type="button"
                                        className={`flex-1 h-8 rounded-lg text-sm border transition-colors ${
                                            resolution === item.value ? segmentActive : segmentIdle
                                        }`}
                                        onClick={() =>
                                            updateNode(node.id, {
                                                settings: { ...node.settings, resolution: item.value },
                                            })
                                        }
                                    >
                                        {tUi(item.label)}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            <span className={labelClass}>{tUi("细节增强")}</span>
                            <div
                                className={`h-9 flex-1 rounded-lg border px-3 flex items-center gap-2 ${
                                    isDark ? 'border-white/20 bg-[#1f1f1f]' : 'border-zinc-300 bg-white'
                                }`}
                            >
                                <input
                                    type="range"
                                    min={0}
                                    max={100}
                                    value={scale}
                                    onChange={(e) =>
                                        updateNode(node.id, {
                                            settings: { ...node.settings, scale: Number(e.target.value) },
                                        })
                                    }
                                    className={`flex-1 min-w-0 ${
                                        isDark
                                            ? 'h-0.5 bg-white/20 rounded-full appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2.5 [&::-webkit-slider-thumb]:h-2.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-0 [&::-moz-range-track]:bg-white/20 [&::-moz-range-track]:rounded-full [&::-moz-range-thumb]:appearance-none [&::-moz-range-thumb]:w-2.5 [&::-moz-range-thumb]:h-2.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:cursor-pointer'
                                            : 'h-1.5 accent-amber-500'
                                    }`}
                                />
                                <span
                                    className={`text-sm tabular-nums w-8 text-right shrink-0 ${
                                        isDark ? 'text-white/80' : 'text-zinc-600'
                                    }`}
                                >
                                    {scale}
                                </span>
                            </div>
                        </div>
                    </div>

                    {error ? <div className="mt-2 text-[11px] text-red-400">{error}</div> : null}

                    <div className="mt-3 flex items-center justify-end gap-2">
                        {renderOssToggle()}
                        <button
                            type="button"
                            disabled={!canGenerate}
                            title={tUi("开始智能超清")}
                            aria-label={tUi("开始智能超清")}
                            onClick={(e) => {
                                e.stopPropagation();
                                void handleGenerate();
                            }}
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-opacity active:scale-95 ${
                                !canGenerate
                                    ? isDark
                                        ? 'cursor-not-allowed bg-white/25 text-black/40'
                                        : 'cursor-not-allowed bg-zinc-300 text-zinc-500'
                                    : 'bg-white text-black hover:opacity-90'
                            }`}
                        >
                            {isGenerating ? (
                                <Loader2 size={16} className="animate-spin" strokeWidth={2.5} />
                            ) : (
                                <ArrowUp size={16} strokeWidth={2.5} />
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
