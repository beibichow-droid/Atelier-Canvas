import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type Dispatch,
    type SetStateAction,
} from 'react';
import type { ApiConfig } from '../../../config/api.types';
import type { CanvasNode, Connection } from '../../../types';
import type { MoveObjectDataV1 } from '../../../types/moveObject';
import type { DetectedRegion, SelectedRegion } from '../../../types/textEdit';
import { createNode } from '../../../utils/nodeFactory';
import { withIsolatedToolDispatchSettings } from '../../../utils/mediaToolDispatch';
import { requestCompactGenPromptAutoOpen } from '../../../utils/compactGenPromptAutoOpen';
import { getGenNodeOssOriginalUrl } from '../../../utils/globalOssMaterial';
import { resolveGenMediaToolOriginalUrl } from './resolveGenMediaToolOriginalUrl';
import { showAppToast } from '../../../utils/appToastBridge';

type TextEditSavedState = {
    detectedRegions: DetectedRegion[];
    selectedRegions: SelectedRegion[];
    selectedLLMModel: string;
    platformGroup?: string;
};

type UseGenMediaTextMoveToolsParams = {
    node: CanvasNode;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections?: Dispatch<SetStateAction<Connection[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    generateId: () => string;
    liveDisplayUrl: string;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    onOpenTool: (tool: 'textEdit' | 'moveObject') => void;
};

/**
 * 绘画节点：文字编辑 / 移动对象。
 * 确认后写入本节点 settings，并创建下游绘画节点（对齐标记/重打光）。
 * 面板 lazy；原图优先 OSS，避免无谓 base64。
 */
export function useGenMediaTextMoveTools({
    node,
    updateNode,
    setNodes,
    setConnections,
    setSelectedNodeId,
    generateId,
    liveDisplayUrl,
    apiConfigs,
    globalApiKey,
    onOpenTool,
}: UseGenMediaTextMoveToolsParams) {
    const [isTextEditPanelOpen, setIsTextEditPanelOpen] = useState(false);
    const [isMoveObjectPanelOpen, setIsMoveObjectPanelOpen] = useState(false);
    const [instructionSourceUrl, setInstructionSourceUrl] = useState('');
    const [instructionSourceLoading, setInstructionSourceLoading] = useState(false);
    const [instructionNaturalSize, setInstructionNaturalSize] = useState<{
        w: number;
        h: number;
    } | null>(null);
    const instructionBlobUrlRef = useRef<string | null>(null);

    const anyInstructionToolOpen = isTextEditPanelOpen || isMoveObjectPanelOpen;

    const hasSelfTextEditData = Boolean(
        typeof node.settings?.textEditData === 'string' &&
            String(node.settings.textEditData).trim(),
    );
    const hasSelfMoveObjectData = Boolean(
        typeof node.settings?.moveObjectData === 'string' &&
            String(node.settings.moveObjectData).trim(),
    );

    /** 平移时保持完整壳 */
    useEffect(() => {
        const sett = (node.settings || {}) as Record<string, unknown>;
        const textOn = Boolean(sett.textEditToolActive);
        const moveOn = Boolean(sett.moveObjectToolActive);

        if (isTextEditPanelOpen && !textOn) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    textEditToolActive: true,
                    suppressHoverUi: true,
                },
            });
        } else if (!isTextEditPanelOpen && textOn) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    textEditToolActive: undefined,
                    suppressHoverUi: isMoveObjectPanelOpen ? true : undefined,
                },
            });
        }

        if (isMoveObjectPanelOpen && !moveOn) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    moveObjectToolActive: true,
                    suppressHoverUi: true,
                },
            });
        } else if (!isMoveObjectPanelOpen && moveOn) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    moveObjectToolActive: undefined,
                    suppressHoverUi: isTextEditPanelOpen ? true : undefined,
                },
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isTextEditPanelOpen, isMoveObjectPanelOpen, node.id]);

    useEffect(() => {
        return () => {
            if (instructionBlobUrlRef.current) {
                try {
                    URL.revokeObjectURL(instructionBlobUrlRef.current);
                } catch {
                    /* ignore */
                }
                instructionBlobUrlRef.current = null;
            }
        };
    }, []);

    /** 打开任一指令工具时解析原图（OSS 优先，禁止 thumbnails/） */
    useEffect(() => {
        if (!anyInstructionToolOpen) {
            setInstructionSourceUrl('');
            setInstructionSourceLoading(false);
            setInstructionNaturalSize(null);
            if (instructionBlobUrlRef.current) {
                try {
                    URL.revokeObjectURL(instructionBlobUrlRef.current);
                } catch {
                    /* ignore */
                }
                instructionBlobUrlRef.current = null;
            }
            return;
        }

        let cancelled = false;
        setInstructionSourceLoading(true);

        void (async () => {
            try {
                const oss = getGenNodeOssOriginalUrl(node);
                let url =
                    typeof oss === 'string' && oss.trim() && !/\/thumbnails\//i.test(oss)
                        ? oss.trim()
                        : '';
                let naturalW = 0;
                let naturalH = 0;
                if (!url) {
                    const resolved = await resolveGenMediaToolOriginalUrl(node, liveDisplayUrl);
                    url = String(resolved.url || '').trim();
                    naturalW = Number(resolved.naturalWidth) || 0;
                    naturalH = Number(resolved.naturalHeight) || 0;
                    // resolve 可能返回会话 blob ObjectURL：关闭工具时需 revoke
                    if (url.startsWith('blob:')) {
                        if (
                            instructionBlobUrlRef.current &&
                            instructionBlobUrlRef.current !== url
                        ) {
                            try {
                                URL.revokeObjectURL(instructionBlobUrlRef.current);
                            } catch {
                                /* ignore */
                            }
                        }
                        instructionBlobUrlRef.current = url;
                    }
                }
                if (!url) url = String(liveDisplayUrl || '').trim();
                if (cancelled) return;
                setInstructionSourceUrl(url);
                if (naturalW > 0 && naturalH > 0) {
                    setInstructionNaturalSize({ w: naturalW, h: naturalH });
                } else if (
                    url &&
                    (url.startsWith('blob:') || url.startsWith('data:'))
                ) {
                    // 仅对本地 blob/data 探尺寸；OSS/http 交给节点已有 dims，避免整图解码尖峰
                    try {
                        const img = new Image();
                        img.decoding = 'async';
                        await new Promise<void>((resolve, reject) => {
                            img.onload = () => resolve();
                            img.onerror = () => reject(new Error('size'));
                            img.src = url;
                        });
                        if (!cancelled && img.naturalWidth > 0 && img.naturalHeight > 0) {
                            setInstructionNaturalSize({
                                w: img.naturalWidth,
                                h: img.naturalHeight,
                            });
                        }
                    } catch {
                        /* ignore */
                    }
                }
            } catch {
                if (!cancelled) {
                    setInstructionSourceUrl(String(liveDisplayUrl || '').trim());
                }
            } finally {
                if (!cancelled) setInstructionSourceLoading(false);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [anyInstructionToolOpen, node, liveDisplayUrl]);

    const createDownstreamGenImage = useCallback((settingsPatch?: Record<string, unknown>) => {
        if (!setNodes || !setConnections || !generateId) return;
        const newId = generateId();
        const connId = generateId();
        const gap = 80;
        const nx = node.x + node.width + gap;
        const ny = node.y;
        setNodes((prev) => {
            const child = createNode(newId, 'gen-image', nx, ny, undefined, undefined, prev);
            return [
                ...prev,
                {
                    ...child,
                    settings: withIsolatedToolDispatchSettings(child.settings, settingsPatch || {}),
                },
            ];
        });
        setConnections((prev) => [...prev, { id: connId, from: node.id, to: newId }]);
        requestCompactGenPromptAutoOpen(newId);
        setSelectedNodeId?.(newId);
    }, [
        node.x,
        node.y,
        node.width,
        node.id,
        setNodes,
        setConnections,
        generateId,
        setSelectedNodeId,
    ]);

    const closeAllInstructionTools = useCallback(() => {
        setIsTextEditPanelOpen(false);
        setIsMoveObjectPanelOpen(false);
    }, []);

    const toggleTextEdit = useCallback(() => {
        if (isTextEditPanelOpen) {
            // 对齐图片输入：菜单「关闭」时清掉标记与草稿
            const prevState = (node.settings?.textEditState || {}) as Record<string, unknown>;
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    textEditData: undefined,
                    textEditToolActive: undefined,
                    textEditState: {
                        ...prevState,
                        detectedRegions: [],
                        selectedRegions: [],
                    },
                    suppressHoverUi: undefined,
                },
            });
            setIsTextEditPanelOpen(false);
            return;
        }
        onOpenTool('textEdit');
        setIsMoveObjectPanelOpen(false);
        setIsTextEditPanelOpen(true);
    }, [isTextEditPanelOpen, node.id, node.settings, updateNode, onOpenTool]);

    const toggleMoveObject = useCallback(() => {
        if (isMoveObjectPanelOpen) {
            setIsMoveObjectPanelOpen(false);
            return;
        }
        onOpenTool('moveObject');
        setIsTextEditPanelOpen(false);
        setIsMoveObjectPanelOpen(true);
    }, [isMoveObjectPanelOpen, onOpenTool]);

    const handleTextEditStateChange = useCallback(
        (state: TextEditSavedState) => {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    textEditState: state,
                    ...(state.platformGroup
                        ? { textEditPlatformGroup: state.platformGroup }
                        : {}),
                },
            });
        },
        [node.id, node.settings, updateNode],
    );

    const clearTextEditSaved = useCallback(
        (options?: { keepOpen?: boolean }) => {
            const prevState = (node.settings?.textEditState || {}) as Record<string, unknown>;
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    textEditData: undefined,
                    textEditToolActive: options?.keepOpen ? true : undefined,
                    textEditState: options?.keepOpen
                        ? {
                              ...prevState,
                              detectedRegions: [],
                              selectedRegions: [],
                          }
                        : {
                              ...prevState,
                              detectedRegions: [],
                              selectedRegions: [],
                          },
                    suppressHoverUi: options?.keepOpen ? true : undefined,
                },
            });
            if (!options?.keepOpen) {
                setIsTextEditPanelOpen(false);
            }
        },
        [node.id, node.settings, updateNode],
    );

    const handleTextEditGenerated = useCallback(
        (textEditData: string) => {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    textEditData,
                    textEditToolActive: undefined,
                    suppressHoverUi: undefined,
                },
            });
            setIsTextEditPanelOpen(false);
            queueMicrotask(() => createDownstreamGenImage({ textEditData }));
        },
        [node.id, node.settings, updateNode, createDownstreamGenImage],
    );

    const handleMoveObjectConfirmed = useCallback(
        (jsonString: string, data: MoveObjectDataV1) => {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    moveObjectData: jsonString,
                    moveObjectToolActive: undefined,
                    suppressHoverUi: undefined,
                },
            });
            setIsMoveObjectPanelOpen(false);
            const sr = data.source.rect;
            const tr = data.target.rect;
            const summary = [
                `主体：${data.subject.label}`,
                `源区域(px)：x=${sr.x}, y=${sr.y}, w=${sr.w}, h=${sr.h}`,
                `目标区域(px)：x=${tr.x}, y=${tr.y}, w=${tr.w}, h=${tr.h}`,
            ].join('\n');
            window.dispatchEvent(
                new CustomEvent('moveObjectDataConfirmed', {
                    detail: { nodeId: node.id, summary, json: jsonString },
                }),
            );
            queueMicrotask(() => createDownstreamGenImage({ moveObjectData: jsonString }));
        },
        [node.id, node.settings, updateNode, createDownstreamGenImage],
    );

    const openMoveObjectOrToast = useCallback(() => {
        if (!liveDisplayUrl && !node.content) {
            showAppToast('error', '当前节点无可用图片');
            return;
        }
        toggleMoveObject();
    }, [liveDisplayUrl, node.content, toggleMoveObject]);

    return {
        isTextEditPanelOpen,
        setIsTextEditPanelOpen,
        isMoveObjectPanelOpen,
        setIsMoveObjectPanelOpen,
        anyInstructionToolOpen,
        instructionSourceUrl,
        instructionSourceLoading,
        instructionNaturalSize,
        hasSelfTextEditData,
        hasSelfMoveObjectData,
        apiConfigs,
        globalApiKey,
        closeAllInstructionTools,
        toggleTextEdit,
        toggleMoveObject: openMoveObjectOrToast,
        handleTextEditStateChange,
        clearTextEditSaved,
        handleTextEditGenerated,
        handleMoveObjectConfirmed,
    };
}
