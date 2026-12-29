import { useCallback, useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { MaterialLibraryAsset } from '../config/materialLibrary';
import type { useAiRoleLibrary } from '../hooks/useAiRoleLibrary';
import type { useMaterialLibrary } from '../hooks/useMaterialLibrary';
import { CANVAS_CONFIG } from '../config/canvas';
import type { AiRoleLibraryItem, CanvasNode, Connection, ViewState } from '../types';
import { canvasViewCenteredOnWorld } from '../utils/canvasRenderScale';
import { clearAllMaterialPreviewCache } from '../utils/aiRoleMaterialPreviewCache';
import { refreshMaterialLibraries } from './materialLibrary/refreshMaterialLibraries';
import {
    collectMaterialSaveRequestsFromNodes,
    type MaterialSaveRequest,
} from '../utils/collectMaterialSaveRequestsFromNodes';
import {
    getMaterialSaveExtension,
    sanitizeMaterialFileBaseName,
} from './appPureHelpers';

type MaterialLibraryApi = ReturnType<typeof useMaterialLibrary>;
type AiRoleLibraryApi = ReturnType<typeof useAiRoleLibrary>;

export type UseMaterialLibraryCanvasBridgeParams = {
    materialLibrary: MaterialLibraryApi;
    aiRoleLibrary: AiRoleLibraryApi;
    view: ViewState;
    viewportSize: { width: number; height: number };
    commitCanvasViewImmediate: (nextView: ViewState) => void;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setMaterialLibraryOpen: Dispatch<SetStateAction<boolean>>;
    setAiRoleLibraryOpen: Dispatch<SetStateAction<boolean>>;
    setSaveToMaterialLibraryOpen: Dispatch<SetStateAction<boolean>>;
    generateId: () => string;
    toastSuccess: (message: string, duration?: number) => void;
    toastError: (message: string, duration?: number) => void;
};

async function fetchMaterialSaveBlob(request: MaterialSaveRequest): Promise<Blob | null> {
    let blob: Blob | null = null;
    const remoteOriginal = request.originalUrl?.trim() || '';

    const fetchCandidates = [remoteOriginal, request.url].filter(
        (u, i, arr) => u && arr.indexOf(u) === i,
    ) as string[];
    for (const fetchUrl of fetchCandidates) {
        if (blob) break;
        try {
            const res = await fetch(fetchUrl);
            if (!res.ok) continue;
            const b = await res.blob();
            if (b.size > 0) blob = b;
        } catch {
            /* try next */
        }
    }

    if (!blob && request.assetId) {
        try {
            const { assetStore } = await import('../utils/assetStore');
            blob = await assetStore.getAssetBlob(request.assetId);
        } catch {
            blob = null;
        }
    }
    if (!blob) {
        try {
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            const cached = await localCacheManager.readAsset(request.assetId || '');
            if (cached?.blob) blob = cached.blob;
        } catch {
            /* ignore */
        }
    }
    return blob;
}

const APPLY_NODE_WIDTH = 320;
const APPLY_NODE_HEIGHT = 280;
const APPLY_NODE_SPACING = 340;

export function useMaterialLibraryCanvasBridge({
    materialLibrary,
    aiRoleLibrary,
    view,
    viewportSize,
    commitCanvasViewImmediate,
    setNodes,
    setSelectedNodeId,
    setMaterialLibraryOpen,
    setAiRoleLibraryOpen,
    setSaveToMaterialLibraryOpen,
    generateId,
    toastSuccess,
    toastError,
}: UseMaterialLibraryCanvasBridgeParams) {
    const [materialSaveQueue, setMaterialSaveQueue] = useState<MaterialSaveRequest[]>([]);

    const closeSaveToMaterialLibraryModal = useCallback(() => {
        setSaveToMaterialLibraryOpen(false);
        setMaterialSaveQueue([]);
    }, [setSaveToMaterialLibraryOpen]);

    /** 重扫素材库 + 清预览缓存 + 将磁盘文件名同步到资源库角色名 */
    const refreshMaterialLibraryAndSyncRoles = useCallback(() => refreshMaterialLibraries({
        clearRolePreviews: clearAllMaterialPreviewCache,
        clearPreviews: materialLibrary.clearAllPreviews,
        scan: materialLibrary.refresh,
        isCurrent: materialLibrary.isCurrentScanResult,
        syncRoles: aiRoleLibrary.syncFromMaterialLibrary,
    }), [aiRoleLibrary.syncFromMaterialLibrary, materialLibrary.clearAllPreviews,
        materialLibrary.refresh, materialLibrary.isCurrentScanResult]);

    const openSaveToMaterialLibrary = useCallback(
        (request: MaterialSaveRequest) => {
            setMaterialSaveQueue([request]);
            setSaveToMaterialLibraryOpen(true);
        },
        [setSaveToMaterialLibraryOpen],
    );

    const openSaveSelectedNodesToMaterialLibrary = useCallback(
        async (selectedNodeIds: Set<string>, nodes: CanvasNode[], connections: Connection[]) => {
            const requests = await collectMaterialSaveRequestsFromNodes(
                selectedNodeIds,
                nodes,
                connections,
            );
            if (requests.length === 0) {
                toastError('选中的节点中没有可保存到素材库的图片、视频或音频');
                return;
            }
            setMaterialSaveQueue(requests);
            setSaveToMaterialLibraryOpen(true);
        },
        [setSaveToMaterialLibraryOpen, toastError],
    );

    useEffect(() => {
        const onOpen = (evt: Event) => {
            const detail = (evt as CustomEvent).detail as {
                url?: string;
                name?: string;
                type?: 'image' | 'video' | 'audio' | 'file';
                assetId?: string;
            };
            if (!detail?.url || !detail?.name) return;
            openSaveToMaterialLibrary({
                url: detail.url,
                name: detail.name,
                type: detail.type,
                assetId: detail.assetId,
            });
        };
        window.addEventListener('open-save-to-material-library', onOpen as EventListener);
        return () => window.removeEventListener('open-save-to-material-library', onOpen as EventListener);
    }, [openSaveToMaterialLibrary]);

    const handleInsertMaterialAssetsToCanvas = useCallback(
        async (assets: MaterialLibraryAsset[]) => {
            const insertable = assets.filter(
                (asset) => asset.kind === 'image' || asset.kind === 'video' || asset.kind === 'audio'
            );
            if (insertable.length === 0) {
                toastError('该文件类型无法插入画布');
                return;
            }
            const { resolveMaterialLibraryAssetForCanvas } = await import(
                '../utils/materialLibraryCanvasResolve'
            );
            const leftMarginPx = 320;
            const startX = (leftMarginPx - view.x) / view.zoom;
            const startY = (-view.y) / view.zoom + 100;
            const cols = 4;
            const gap = 80;
            const nodes: CanvasNode[] = [];
            let lastId = '';

            for (let index = 0; index < insertable.length; index += 1) {
                const asset = insertable[index];
                const resolved = await resolveMaterialLibraryAssetForCanvas(asset);
                if (!resolved) continue;
                const id = generateId();
                lastId = id;
                const col = index % cols;
                const row = Math.floor(index / cols);
                const x = startX + col * (APPLY_NODE_WIDTH + gap);
                const y = startY + row * (APPLY_NODE_HEIGHT + gap);
                const baseTitle = asset.name.replace(/\.[^/.]+$/, '');
                nodes.push(
                    asset.kind === 'audio'
                        ? {
                              id,
                              type: 'input-image',
                              x,
                              y,
                              width: APPLY_NODE_WIDTH,
                              height: 200,
                              content: resolved.content,
                              prompt: asset.name,
                              settings: {
                                  mediaType: 'audio',
                                  musicTitle: baseTitle,
                                  ...resolved.settingsExtras,
                              },
                          }
                        : {
                              id,
                              type: 'input-image',
                              x,
                              y,
                              width: APPLY_NODE_WIDTH,
                              height: APPLY_NODE_HEIGHT,
                              content: resolved.content,
                              prompt: '',
                              settings: resolved.settingsExtras,
                          }
                );
            }

            if (nodes.length === 0) {
                toastError('无法读取该素材（本地与云端均不可用）');
                return;
            }
            setNodes((prev) => [...prev, ...nodes]);
            if (lastId) setSelectedNodeId(lastId);
            toastSuccess(
                nodes.length === 1
                    ? `已将「${insertable[0].name}」插入到画布`
                    : `已将 ${nodes.length} 个素材插入到画布`
            );
        },
        [generateId, setNodes, setSelectedNodeId, toastError, toastSuccess, view.x, view.y, view.zoom],
    );

    const handleInsertMaterialAssetToCanvas = useCallback(
        async (asset: MaterialLibraryAsset) => {
            await handleInsertMaterialAssetsToCanvas([asset]);
        },
        [handleInsertMaterialAssetsToCanvas],
    );

    const resolveMaterialLibraryDrop = useCallback(
        async (assetPath: string, parentPath: string) => {
            const folder = materialLibrary.allFolders.find((f) => f.path === parentPath);
            const asset = folder?.assets.find((a) => a.path === assetPath);
            if (!asset) return null;
            const { resolveMaterialLibraryAssetForCanvas } = await import(
                '../utils/materialLibraryCanvasResolve'
            );
            return resolveMaterialLibraryAssetForCanvas(asset);
        },
        [materialLibrary.allFolders],
    );

    const handleApplyAiRoleToCanvas = useCallback(
        async (role: AiRoleLibraryItem) => {
            const imgs = role.assets.filter((a) => a.kind === 'image' && a.path);
            if (!imgs.length) {
                toastError('没有可应用的图片');
                return;
            }
            const pairs: {
                ref: (typeof imgs)[0];
                url: string;
                settings: Record<string, unknown>;
            }[] = [];
            const { resolveMaterialLibraryAssetForCanvas } = await import(
                '../utils/materialLibraryCanvasResolve'
            );
            for (const ref of imgs) {
                const asset = materialLibrary.allFolders
                    .flatMap((f) => f.assets)
                    .find((a) => a.path === ref.path);
                if (!asset) continue;
                const resolved = await resolveMaterialLibraryAssetForCanvas(asset);
                if (resolved) pairs.push({ ref, url: resolved.content, settings: resolved.settingsExtras });
            }
            if (!pairs.length) {
                toastError('无法解析素材路径为预览 URL');
                return;
            }
            const roleDisplayName = role.name.trim() || '未命名资源';
            const count = pairs.length;
            const totalSpan =
                count <= 1 ? APPLY_NODE_WIDTH : (count - 1) * APPLY_NODE_SPACING + APPLY_NODE_WIDTH;
            const startX = -totalSpan / 2;
            const startY = -APPLY_NODE_HEIGHT / 2;
            const added: CanvasNode[] = pairs.map(({ ref, url, settings }, i) => ({
                id: generateId(),
                type: 'input-image',
                nodeName: roleDisplayName,
                x: startX + i * APPLY_NODE_SPACING,
                y: startY,
                width: APPLY_NODE_WIDTH,
                height: APPLY_NODE_HEIGHT,
                content: url,
                prompt: '',
                settings: {
                    mediaType: 'image',
                    aiRoleId: role.id,
                    aiRoleName: roleDisplayName,
                    aiRoleAssetType: ref.roleAssetType,
                    ...settings,
                },
            }));
            const last = added[added.length - 1];
            setNodes((prev) => [...prev, ...added]);
            if (last) setSelectedNodeId(last.id);
            setAiRoleLibraryOpen(false);
            setMaterialLibraryOpen(false);
            commitCanvasViewImmediate(
                canvasViewCenteredOnWorld(
                    0,
                    0,
                    CANVAS_CONFIG.APPLY_AI_ROLE_TO_CANVAS_ZOOM,
                    viewportSize,
                ),
            );
            toastSuccess(`已将「${roleDisplayName}」应用到画布`);
        },
        [
            commitCanvasViewImmediate,
            generateId,
            materialLibrary.allFolders,
            setAiRoleLibraryOpen,
            setMaterialLibraryOpen,
            setNodes,
            setSelectedNodeId,
            toastError,
            toastSuccess,
            viewportSize,
        ],
    );

    const handleConfirmSaveToMaterialLibrary = useCallback(
        async (folderPath: string) => {
            if (materialSaveQueue.length === 0) return;

            let successCount = 0;
            let failCount = 0;

            for (const request of materialSaveQueue) {
                const blob = await fetchMaterialSaveBlob(request);
                if (!blob) {
                    failCount += 1;
                    continue;
                }

                const remoteOriginal = request.originalUrl?.trim() || '';
                let remoteThumb = request.thumbnailUrl?.trim() || '';
                if (!remoteThumb && remoteOriginal) {
                    remoteThumb = remoteOriginal.replace(/\/images\//i, '/thumbnails/');
                }
                const baseName = sanitizeMaterialFileBaseName(request.name);
                const ext = getMaterialSaveExtension(blob, request);

                try {
                    const savedPath = await materialLibrary.writeBlobToFolder(
                        folderPath,
                        `${baseName}-${Date.now()}.${ext}`,
                        blob,
                    );
                    if (remoteOriginal) {
                        try {
                            const { saveMaterialBackupOssIndexEntry } = await import(
                                '../utils/materialLibraryBackupOssIndex'
                            );
                            saveMaterialBackupOssIndexEntry(
                                savedPath,
                                remoteOriginal,
                                remoteThumb || undefined,
                            );
                        } catch {
                            /* ignore */
                        }
                    }
                    successCount += 1;
                } catch {
                    failCount += 1;
                }
            }

            closeSaveToMaterialLibraryModal();
            await refreshMaterialLibraryAndSyncRoles();

            if (successCount === 0) {
                toastError('保存失败，请检查网络或 OSS 配置');
                return;
            }
            if (failCount > 0) {
                toastSuccess(`已保存 ${successCount} 个，${failCount} 个失败`, 5000);
                return;
            }
            toastSuccess(
                materialSaveQueue.length > 1
                    ? `已将 ${successCount} 个文件保存到素材库`
                    : '已保存到素材库',
            );
        },
        [
            closeSaveToMaterialLibraryModal,
            materialLibrary,
            materialSaveQueue,
            refreshMaterialLibraryAndSyncRoles,
            toastError,
            toastSuccess,
        ],
    );

    return {
        materialSaveQueue,
        refreshMaterialLibraryAndSyncRoles,
        openSaveToMaterialLibrary,
        openSaveSelectedNodesToMaterialLibrary,
        closeSaveToMaterialLibraryModal,
        handleInsertMaterialAssetToCanvas,
        handleInsertMaterialAssetsToCanvas,
        resolveMaterialLibraryDrop,
        handleApplyAiRoleToCanvas,
        handleConfirmSaveToMaterialLibrary,
    };
}

export type { MaterialSaveRequest };
