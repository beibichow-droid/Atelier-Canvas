import { RoundedSelect } from '../UI/RoundedSelect';
import { resolveModelConfigApiKey } from '../../utils/savedApiKeys';
/**
 * 分镜图表节点
 * 参考分镜生成：用户自定义行和列、多宫格表格
 * 内置AI绘画接口，支持比例/分辨率选择、图片输入连接、@引用格式
 * 生成后发送到预览窗口并拼接显示
 */

import React, { useState, useCallback, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import {
    Minus,
    Plus,
    Play,
    ChevronDown,
    FileText,
    Loader2,
    Code,
    Copy,
    X,
    Palette,
    Maximize2,
    Minimize2,
} from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import type { ApiConfig } from './types';
import type { CustomStyleTag } from '../../hooks/useScriptWriter';
import {
    getRatiosForModel,
    getResolutionsForModel,
} from '../../config/api.constants';
import { GenRatioResolutionPopover, GenRatioShapeTriggerIcon } from '../UI/GenRatioResolutionPopover';
import {
    clampStoryboardChartImageSettings,
} from '../../utils/storyboardChartImageSettings';
import { getModelSettings, saveModelSettings, applyImageModelMemoryToNodeSettings } from '../../utils/modelSettingsMemory';
import {
    isGptImage2OfficialSizeUiModel,
    isGptImage2ApiModel,
    getGptImageFamilyQualityOptions,
    getGptImageFamilyQualityLabels,
    resolveGptImageFamilyApiQuality,
} from '../../utils/gptImage2OfficialSize';
import { isGptImage2FalModel, isGptImage25FalModel, GPT_IMAGE_2_FAL_QUALITY_LABELS } from '../../utils/gptImage2Fal';
import { GptImage2SizeControls } from './GptImage2SizeControls';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { ChatModelDropdown } from '../UI/ChatModelDropdown';
import type { ChatModelDropdownActive } from '../UI/ChatModelDropdown';
import { apiConfigManager } from '../../config/api.manager';
import { buildApiRequestFailureMessage, formatGenerationFailureAlert } from '../../utils/apiGenerationErrorMessage';
import { shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import {
    buildStoryboardChartCellsUpdate,
    tryParseStoryboardChartInput,
} from '../../utils/storyboardChartPromptParse';
import { useConnectedReferenceStripRows } from '../../hooks/useConnectedReferenceStripRows';
import { ConnectedReferenceStripMediaThumb } from './ConnectedReferenceStripMediaThumb';
import type { ConnectedInputItem } from './genImageVideo/types/genImageVideoNodeTypes';
import {
    buildReferenceImageSourceMap,
    resolveReferenceImageSourceNodeId,
    resolveReferenceStripSyncDisplayUrl,
} from '../../utils/connectedReferenceStripUtils';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CellData {
    id: string;
    prompt: string;
    /** 兼容旧数据：引用图片序号，若存在则与 prompt 中的 @N 一起参与生成 */
    refs?: number[];
    /** 单宫格绑定文本/Agent节点 */
    linkNodeId?: string;
}

interface StoryboardChartNodeInlineProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    connections?: Connection[];
    nodes?: CanvasNode[];
    apiConfigs?: ApiConfig[];
    globalApiKey?: string;
    getConnectedInputImages?: (nodeId: string) => string[];
    getConnectedInputItems?: (nodeId: string) => ConnectedInputItem[];
    generateFromScriptForChart?: (nodeId: string, scriptText: string, rows: number, cols: number, modelId?: string, totalShots?: number) => Promise<unknown>;
    generateChartBatch?: (params: {
        nodeId: string;
        cells: CellData[];
        model: string;
        ratio: string;
        resolution: string;
        refImages: string[];
        connections: Connection[];
        nodes: CanvasNode[];
        updateNode: (id: string, updates: Partial<CanvasNode>) => void;
        setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
        setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
        generateId?: () => string;
        gridRows?: number;
        gridCols?: number;
        targetPreviewId?: string;
        cellIndices?: number[];
    }) => Promise<void>;
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
    generateId?: () => string;
    /** 绘图风格列表（与剧本创作概念图风格一致） */
    chartArtStyles?: CustomStyleTag[];
    /** 【帧率优化】渲染质量，用于缩略图懒加载与占位 */
    renderQuality?: 'low' | 'medium' | 'high';
}

export const StoryboardChartNodeInline: React.FC<StoryboardChartNodeInlineProps> = ({
    node,
    isDark,
    updateNode,
    connections = [],
    nodes = [],
    apiConfigs = [],
    globalApiKey = '',
    getConnectedInputImages,
    getConnectedInputItems,
    generateFromScriptForChart,
    generateChartBatch,
    setNodes,
    setConnections,
    generateId,
    chartArtStyles = [],
    renderQuality = 'high',
}) => {
    useUiLanguage();
    const MAX_GRID = 12;
    const MAX_TOTAL_GRID = 64;
    /** 宫格排列：只按宫格数量，每行 3 个；行列：按 rows×cols */
    const gridMode = (node.settings?.gridMode as 'grid' | 'rows-cols') ?? 'grid';
    const rows = Math.max(1, Math.min(MAX_GRID, (node.settings?.rows as number) ?? 3));
    const cols = Math.max(1, Math.min(MAX_GRID, (node.settings?.cols as number) ?? 3));
    const totalGrids = Math.max(1, Math.min(MAX_TOTAL_GRID, (node.settings?.totalGrids as number) ?? 9));
    const totalCells = gridMode === 'grid' ? totalGrids : rows * cols;
    const gridCols = gridMode === 'grid' ? 3 : cols;
    const cellRowHeight = Math.max(56, Math.min(200, (node.settings?.cellRowHeight as number) ?? 96));
    const cells = useMemo((): CellData[] => {
        const raw = (node.settings?.cells as CellData[] | undefined) || [];
        const result: CellData[] = [];
        for (let i = 0; i < totalCells; i++) {
            const prev = raw[i] || { id: `c-${i}`, prompt: '' };
            result.push({
                id: prev.id || `c-${i}`,
                prompt: prev.prompt ?? '',
                refs: prev.refs,
                linkNodeId: prev.linkNodeId,
            });
        }
        return result;
    }, [node.settings?.cells, totalCells]);

    const currentModel = (node.settings?.model as string) || 'qwen-image-edit';
    const ratioOptions = getRatiosForModel(currentModel);
    const resolutionOptions = getResolutionsForModel(currentModel);
    const isGptImage2Official = isGptImage2OfficialSizeUiModel(currentModel);
    const isGptImage2Api = isGptImage2ApiModel(currentModel);
    const isGptImage2Fal = isGptImage2FalModel(currentModel);
    const isGptImage25Fal = isGptImage25FalModel(currentModel);
    const isGptImageLegacy =
        (currentModel.includes('gpt-image') || currentModel.includes('gpt-4o-image')) &&
        !currentModel.includes('gpt-image-2');
    const chartRatio = (node.settings?.ratio as string) || 'Auto';
    const chartResolution = (node.settings?.resolution as string) || '2K';
    const handleSelectChartModel = useCallback(
        (modelId: string) => {
            const newSettings: Record<string, unknown> = { ...(node.settings || {}), model: modelId };
            const modelMemory = getModelSettings(modelId);
            applyImageModelMemoryToNodeSettings(modelId, modelMemory, newSettings, {
                preserveRatio: true,
            });
            const clamped = clampStoryboardChartImageSettings(modelId, newSettings);
            updateNode(node.id, { settings: clamped });
            setChatModelDropdown(null);
        },
        [node.id, node.settings, updateNode],
    );

    const chartSettingsClampRef = useRef<string>('');
    useEffect(() => {
        const key = `${currentModel}:${chartRatio}:${chartResolution}`;
        if (chartSettingsClampRef.current === key) return;
        const clamped = clampStoryboardChartImageSettings(
            currentModel,
            node.settings as Record<string, unknown> | undefined,
        );
        const prev = (node.settings || {}) as Record<string, unknown>;
        const needsUpdate =
            clamped.ratio !== prev.ratio ||
            clamped.resolution !== prev.resolution ||
            clamped.gptImage2AspectRatio !== prev.gptImage2AspectRatio ||
            clamped.gptImage2Resolution !== prev.gptImage2Resolution;
        if (needsUpdate) {
            chartSettingsClampRef.current = `${currentModel}:${String(clamped.ratio)}:${String(clamped.resolution)}`;
            updateNode(node.id, { settings: { ...prev, ...clamped, model: currentModel } });
        } else {
            chartSettingsClampRef.current = key;
        }
    }, [currentModel, chartRatio, chartResolution, node.id, node.settings, updateNode]);

    const availableModels = useMemo(() => {
        return apiConfigs.filter(c => c.type === 'Image');
    }, [apiConfigs]);

    const currentModelConfig = availableModels.find(m => m.id === currentModel);
    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    useOpenRouterSendPlatform();
    const showThirdPartyPlatformUi =
        !!currentModelConfig &&
        shouldShowGatewayKeyPicker(currentModelConfig, globalBaseUrl);
    const chartPlatformGroup = String((node.settings as Record<string, unknown> | undefined)?.platformGroup || '').trim();

    const connectedImages = useMemo(() => {
        return getConnectedInputImages ? getConnectedInputImages(node.id) : [];
    }, [getConnectedInputImages, node.id, connections, nodes]);

    const connectedImageItems = useMemo((): ConnectedInputItem[] => {
        if (!getConnectedInputItems) return [];
        return getConnectedInputItems(node.id).filter(
            (x) => x?.type === 'image' || x?.type === 'video' || x?.type === 'audio',
        );
    }, [getConnectedInputItems, node.id, connections, nodes]);

    const {
        activeReferenceStripRows,
        genReferenceStripThumbs,
    } = useConnectedReferenceStripRows({
        nodeId: node.id,
        connectedImages,
        connectedImageItems,
        connections,
        nodes,
    });

    // 检测连接的文本节点（text-node, custom-agent, novel-input）
    const connectedTextNode = useMemo(() => {
        if (!connections?.length || !nodes?.length) return null;
        const conn = connections.find(c => {
            if (c.to !== node.id) return false;
            const sourceNode = nodes.find(n => n.id === c.from);
            return sourceNode && (
                sourceNode.type === 'text-node' ||
                sourceNode.type === 'custom-agent' ||
                sourceNode.type === 'novel-input'
            );
        });
        return conn ? nodes.find(n => n.id === conn.from) || null : null;
    }, [connections, nodes, node.id]);
    const linkableNodes = useMemo(() => {
        if (!connections?.length || !nodes?.length) return [] as CanvasNode[];
        const incoming = connections.filter(c => c.to === node.id);
        const list: CanvasNode[] = [];
        const seen = new Set<string>();
        incoming.forEach((conn) => {
            const sourceNode = nodes.find(n => n.id === conn.from);
            if (!sourceNode) return;
            const isTextOrAgent = sourceNode.type === 'text-node' || sourceNode.type === 'custom-agent' || sourceNode.type === 'novel-input';
            if (!isTextOrAgent || seen.has(sourceNode.id)) return;
            seen.add(sourceNode.id);
            list.push(sourceNode);
        });
        return list;
    }, [connections, nodes, node.id]);

    /** 图片 URL -> 来源节点 ID，用于点击 X 断开连接（与绘画节点同源，含 local-asset://） */
    const imageSourceMap = useMemo(
        () => buildReferenceImageSourceMap(connections, nodes, node.id),
        [connections, nodes, node.id],
    );

    const handleRemoveImage = useCallback((imgSrc: string, e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const sourceNodeId = resolveReferenceImageSourceNodeId(imgSrc, {
            scopeNodeId: node.id,
            connections,
            nodes,
            imageSourceMap,
        });
        if (sourceNodeId && setConnections) {
            setConnections(prev => prev.filter(conn =>
                !(conn.from === sourceNodeId && conn.to === node.id)
            ));
        }
    }, [imageSourceMap, node.id, setConnections, connections, nodes]);

    const handleReorderImages = useCallback((fromIdx: number, toIdx: number) => {
        if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= connectedImages.length || toIdx >= connectedImages.length) return;
        const arr = [...connectedImages];
        const [removed] = arr.splice(fromIdx, 1);
        arr.splice(toIdx, 0, removed);
        updateNode(node.id, { settings: { ...node.settings, inputImageOrder: arr } });
    }, [connectedImages, node.id, node.settings, updateNode]);

    const chatModels = useMemo(() => apiConfigs.filter(c => c.type === 'Chat'), [apiConfigs]);
    const resolveChatModelId = useCallback(
        (modelId: string | undefined) => {
            const saved = String(modelId || '').trim();
            if (!saved) return chatModels[0]?.id || '';
            if (chatModels.some(c => c.id === saved)) return saved;
            const byLegacy = chatModels.find(
                c => c.modelName === saved || (c.modelName || c.id) === saved,
            );
            return byLegacy?.id || chatModels[0]?.id || saved;
        },
        [chatModels],
    );
    const [selectedChatModel, setSelectedChatModel] = useState<string>(() =>
        resolveChatModelId(node.settings?.selectedChatModel as string | undefined),
    );
    const [chatModelDropdown, setChatModelDropdown] = useState<ChatModelDropdownActive>(null);
    const handleSelectChatModel = useCallback(
        (modelId: string) => {
            setSelectedChatModel(modelId);
            updateNode(node.id, {
                settings: { ...node.settings, selectedChatModel: modelId },
            });
        },
        [node.id, node.settings, updateNode],
    );
    useEffect(() => {
        const saved = resolveChatModelId(node.settings?.selectedChatModel as string | undefined);
        if (saved && saved !== selectedChatModel) setSelectedChatModel(saved);
    }, [node.settings?.selectedChatModel, resolveChatModelId, selectedChatModel]);
    const [isGeneratingFromText, setIsGeneratingFromText] = useState(false);
    const [isReplacing, setIsReplacing] = useState(false);
    const [showJsonCode, setShowJsonCode] = useState(false);
    const [jsonData, setJsonData] = useState<string>('');
    useEffect(() => {
        const saved = (node.settings?.jsonData as string) || '';
        if (saved) setJsonData(saved);
    }, [node.settings?.jsonData]);

    const handleGenerateFromText = useCallback(async () => {
        if (!connectedTextNode || !generateFromScriptForChart) return;
        const nodeIdMap = new Map(nodes.map(n => [n.id, n]));
        const latestNode = nodeIdMap.get(connectedTextNode.id) || connectedTextNode;
        let scriptText = '';
        if (latestNode.type === 'custom-agent') {
            scriptText = ((latestNode.settings?.outputContent as string) || '').trim();
        } else {
            const textValue = (latestNode.settings?.text as string) || '';
            const promptValue = latestNode.prompt || '';
            const contentValue = latestNode.content || '';
            scriptText = (textValue || promptValue || contentValue).trim();
        }
        if (!scriptText) {
            alert(tUi("连接的文本节点没有内容"));
            return;
        }
        updateNode(node.id, { settings: { ...node.settings, selectedChatModel } });
        setIsGeneratingFromText(true);
        try {
            const totalShots = gridMode === 'grid' ? totalGrids : undefined;
            await generateFromScriptForChart(node.id, scriptText, rows, cols, selectedChatModel, totalShots);
        } catch (err) {
            console.error('[StoryboardChart] 从文本生成失败:', err);
            alert(tUi("从文本生成失败: {0}", err instanceof Error ? err.message : '未知错误'));
        } finally {
            setIsGeneratingFromText(false);
        }
    }, [connectedTextNode, generateFromScriptForChart, node.id, node.settings, updateNode, nodes, rows, cols, selectedChatModel, gridMode, totalGrids]);

    const handleSyncJsonToGrid = useCallback(() => {
        if (!jsonData.trim()) {
            alert(tUi("请先输入或生成 JSON 数据"));
            return;
        }
        try {
            const parsedInput = tryParseStoryboardChartInput(jsonData);
            if (!parsedInput) {
                throw new Error('未找到有效的 JSON 对象或提示词数组');
            }
            const existingCells = (node.settings?.cells as CellData[] | undefined) || [];
            const settingsUpdate: Record<string, unknown> = {
                ...node.settings,
                ...buildStoryboardChartCellsUpdate({
                    existingCells,
                    parsed: parsedInput.kind === 'json' ? parsedInput.data : undefined,
                    plainPrompts: parsedInput.kind === 'prompt_array' ? parsedInput.prompts : undefined,
                    currentRows: rows,
                    currentCols: cols,
                    totalShots: gridMode === 'grid' ? totalGrids : undefined,
                    gridMode,
                    jsonDataOverride: jsonData,
                }),
            };
            updateNode(node.id, { settings: settingsUpdate });
        } catch (err) {
            alert(tUi("同步失败: {0}", err instanceof Error ? err.message : 'JSON 解析错误'));
        }
    }, [jsonData, rows, cols, node.id, node.settings, updateNode, gridMode, totalGrids]);

    const chartArtStyle = (node.settings?.chartArtStyle as string) ?? 'auto';
    const setChartArtStyle = useCallback((id: string) => {
        updateNode(node.id, { settings: { ...node.settings, chartArtStyle: id } });
    }, [node.id, node.settings, updateNode]);
    const [chartStyleDropdownOpen, setChartStyleDropdownOpen] = useState(false);
    const [customGridInput, setCustomGridInput] = useState<string>('');
    const [atDropdownCellIdx, setAtDropdownCellIdx] = useState<number | null>(null);
    const [hoveredImageIndex, setHoveredImageIndex] = useState<number | null>(null);
    const [draggedImageIndex, setDraggedImageIndex] = useState<number | null>(null);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [expandedPortalTarget, setExpandedPortalTarget] = useState<HTMLElement | null>(null);
    const isCanvasContainedExpand =
        expandedPortalTarget !== null && expandedPortalTarget !== (typeof document !== 'undefined' ? document.body : null);
    const portalMenuZIndex = isFullscreen && !isCanvasContainedExpand ? 100100 : undefined;

    useLayoutEffect(() => {
        if (!isFullscreen) {
            setExpandedPortalTarget(null);
            return;
        }
        const host =
            nodeContainerRef.current?.closest<HTMLElement>('.app-canvas-viewport')
            ?? nodeContainerRef.current?.closest<HTMLElement>('[data-canvas-container="true"]')
            ?? document.body;
        setExpandedPortalTarget(host);
    }, [isFullscreen]);

    useEffect(() => {
        if (!isFullscreen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (chatModelDropdown || chartStyleDropdownOpen || atDropdownCellIdx !== null) return;
            setIsFullscreen(false);
            requestAnimationFrame(() => {
                const el = scrollContainerRef.current;
                if (el && savedScrollTopRef.current) {
                    el.scrollTop = savedScrollTopRef.current;
                }
            });
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isFullscreen, chatModelDropdown, chartStyleDropdownOpen, atDropdownCellIdx]);

    const chartQualityOptions = useMemo(() => {
        if (isGptImage2Api || isGptImage25Fal) {
            const labels = getGptImageFamilyQualityLabels(currentModel);
            return getGptImageFamilyQualityOptions(currentModel).map((q) => ({
                value: q,
                label: labels[q] || q,
            }));
        }
        if (isGptImage2Fal) {
            return ['auto', 'high', 'medium', 'low'].map((q) => ({
                value: q,
                label: GPT_IMAGE_2_FAL_QUALITY_LABELS[q] || q,
            }));
        }
        if (isGptImageLegacy) {
            return [
                { value: 'standard', label: 'Std' },
                { value: 'hd', label: 'HD' },
            ];
        }
        return [] as Array<{ value: string; label: string }>;
    }, [currentModel, isGptImage2Api, isGptImage25Fal, isGptImage2Fal, isGptImageLegacy]);

    const selectedChartQuality = useMemo(() => {
        if (isGptImage2Api || isGptImage25Fal) {
            return resolveGptImageFamilyApiQuality(
                currentModel,
                node.settings?.gptImageQuality as string,
                getModelSettings(currentModel)?.gptImageQuality,
            );
        }
        if (isGptImage2Fal) {
            return String((node.settings?.gptImageQuality as string) || 'high');
        }
        if (isGptImageLegacy) {
            return String((node.settings?.gptImageQuality as string) || 'standard');
        }
        return undefined;
    }, [currentModel, isGptImage2Api, isGptImage25Fal, isGptImage2Fal, isGptImageLegacy, node.settings?.gptImageQuality]);

    const handleSelectChartQuality = useCallback((q: string) => {
        updateNode(node.id, { settings: { ...(node.settings || {}), gptImageQuality: q } });
        saveModelSettings(currentModel, { gptImageQuality: q });
    }, [currentModel, node.id, node.settings, updateNode]);

    useEffect(() => {
        const activeType = chatModelDropdown?.type;
        if (!activeType || (activeType !== 'ratio' && activeType !== 'gpt2_ar' && activeType !== 'gpt2_custom')) {
            return;
        }
        const handlePointerDown = (e: PointerEvent) => {
            const target = e.target as HTMLElement | null;
            if (!target) return;
            if (target.closest('[data-gen-node-portal-dropdown="true"]')) return;
            if (target.closest('[data-gen-dropdown-type]')) return;
            setChatModelDropdown(null);
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setChatModelDropdown(null);
        };
        window.addEventListener('pointerdown', handlePointerDown, true);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('pointerdown', handlePointerDown, true);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [chatModelDropdown]);

    const hairlineClass = isDark ? 'border-white/[0.07]' : 'border-zinc-200/80';
    const dividerBgClass = isDark ? 'bg-white/10' : 'bg-zinc-200';
    const stepperBtnClass = `w-5 h-5 flex items-center justify-center rounded-md transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
        isDark ? 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100' : 'text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900'
    }`;
    const activeStyleLabel = chartArtStyle !== 'auto'
        ? tUi(chartArtStyles.find(s => s.id === chartArtStyle)?.label || chartArtStyle)
        : '';
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const chartCellAreaRef = useRef<HTMLDivElement>(null);
    const jsonCodeContainerRef = useRef<HTMLDivElement>(null);
    const jsonTextareaRef = useRef<HTMLTextAreaElement>(null);
    const savedScrollTopRef = useRef<number>(0);
    /** 按 @ 时记录的光标位置，用于在选中图N后插入 @N 并把光标移到其后 */
    const atCursorPosRef = useRef(0);
    /** 记录最后聚焦的单元格索引，用于点击缩略图时插入到对应输入框 */
    const lastFocusedCellIdxRef = useRef(0);
    const cellInputRefs = useRef<Map<number, HTMLTextAreaElement>>(new Map());

    /** JSON 数据区：拦截滚轮，避免触发画布缩放，并在 textarea 内上下滚动 */
    useEffect(() => {
        if (!showJsonCode) return;
        const container = jsonCodeContainerRef.current;
        const textarea = jsonTextareaRef.current;
        if (!container || !textarea) return;

        const handleWheel = (e: WheelEvent) => {
            e.stopPropagation();
            e.preventDefault();
            const maxScroll = textarea.scrollHeight - textarea.clientHeight;
            if (maxScroll > 0) {
                textarea.scrollTop = Math.max(0, Math.min(maxScroll, textarea.scrollTop + e.deltaY));
            }
        };

        container.addEventListener('wheel', handleWheel, { passive: false, capture: true });
        return () => container.removeEventListener('wheel', handleWheel, { capture: true });
    }, [showJsonCode, jsonData]);

    /** 宫格区：滚轮优先滚动当前单元格 textarea，到边界后再滚动外层列表 */
    useEffect(() => {
        const area = chartCellAreaRef.current;
        if (!area) return;

        const handleWheel = (e: WheelEvent) => {
            e.stopPropagation();
            e.preventDefault();

            const target = e.target as HTMLElement;
            const cell = target.closest('[data-chart-cell]');
            const textarea = cell?.querySelector('textarea') as HTMLTextAreaElement | null;

            if (textarea) {
                const maxScroll = textarea.scrollHeight - textarea.clientHeight;
                if (maxScroll > 1) {
                    const next = textarea.scrollTop + e.deltaY;
                    if (next >= 0 && next <= maxScroll) {
                        textarea.scrollTop = next;
                        return;
                    }
                    if (next < 0 && textarea.scrollTop > 0) {
                        textarea.scrollTop = 0;
                        return;
                    }
                    if (next > maxScroll && textarea.scrollTop < maxScroll) {
                        textarea.scrollTop = maxScroll;
                        return;
                    }
                }
            }

            const scrollHost = scrollContainerRef.current;
            if (scrollHost) {
                const outerMax = scrollHost.scrollHeight - scrollHost.clientHeight;
                if (outerMax > 0) {
                    scrollHost.scrollTop = Math.max(0, Math.min(outerMax, scrollHost.scrollTop + e.deltaY));
                }
            }
        };

        area.addEventListener('wheel', handleWheel, { passive: false, capture: true });
        return () => area.removeEventListener('wheel', handleWheel, { capture: true });
    }, [cellRowHeight, totalCells, cells.length]);

    const syncCellsToNode = useCallback((newCells: CellData[]) => {
        updateNode(node.id, { settings: { ...node.settings, cells: newCells } });
    }, [node.id, node.settings, updateNode]);

    const setCellPrompt = useCallback((idx: number, prompt: string) => {
        const newCells = [...cells];
        newCells[idx] = { ...newCells[idx], prompt };
        syncCellsToNode(newCells);
    }, [cells, syncCellsToNode]);
    const setCellLinkNode = useCallback((idx: number, linkNodeId?: string) => {
        const newCells = [...cells];
        newCells[idx] = { ...newCells[idx], linkNodeId: linkNodeId || undefined };
        syncCellsToNode(newCells);
    }, [cells, syncCellsToNode]);
    const getLinkedNodeText = useCallback((linkNodeId?: string): string => {
        if (!linkNodeId) return '';
        const linkedNode = nodes.find(n => n.id === linkNodeId);
        if (!linkedNode) return '';
        if (linkedNode.type === 'custom-agent') {
            return ((linkedNode.settings?.outputContent as string) || '').trim();
        }
        const textValue = (linkedNode.settings?.text as string) || '';
        const promptValue = linkedNode.prompt || '';
        const contentValue = linkedNode.content || '';
        return (textValue || promptValue || contentValue).trim();
    }, [nodes]);
    const resolveCellPrompt = useCallback((cell: CellData, idx: number) => {
        const ownPrompt = (cell.prompt || '').trim();
        if (ownPrompt) return ownPrompt;
        const linkedPrompt = getLinkedNodeText(cell.linkNodeId);
        if (linkedPrompt) return linkedPrompt;
        return `分镜 ${idx + 1} 描述`;
    }, [getLinkedNodeText]);

    /** 对当前宫格内容执行分发替换，通过 Chat 大模型按用户指令批量替换后贴回宫格 */
    const handleApplyReplacement = useCallback(async () => {
        const instruction = (node.settings?.customDistributionRules as string) || '';
        if (!instruction.trim()) {
            alert(tUi("请先填写分发替换指令"));
            return;
        }
        const modelConfig = apiConfigs.find(c =>
            c.type === 'Chat' && (c.id === selectedChatModel || c.modelName === selectedChatModel)
        ) || apiConfigs.find(c => c.type === 'Chat');
        if (!modelConfig) {
            alert(tUi("请先配置 Chat API"));
            return;
        }
        const apiKey = resolveModelConfigApiKey(modelConfig, globalApiKey);
        if (!apiKey) {
            alert(tUi("请先配置 API Key"));
            return;
        }
        const baseUrl = (modelConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
        const cellsWithContent = cells.filter((c) => (c.prompt || '').trim());
        if (cellsWithContent.length === 0) {
            alert(tUi("宫格中没有可替换的内容"));
            return;
        }
        updateNode(node.id, { settings: { ...node.settings, selectedChatModel } });
        setIsReplacing(true);
        try {
            const cellPrompts = cells.map((c) => c.prompt || '');
            const systemPrompt = `你是一个分镜文本替换助手。用户会给出替换指令和一个 JSON 数组（数组的每个元素是分镜宫格一格的原始内容，可能是 JSON 对象字符串或纯文本）。
请对每个元素按用户指令进行替换：若为 JSON 则修改其中的 prompt、description_zh、description_en 等文本字段；若为纯文本则直接替换。
保持结构和格式不变，只修改需替换的文本。你必须返回且仅返回一个 JSON 数组，长度与输入相同，顺序对应。每个元素为修改后的内容（保持原格式：JSON 则仍为可解析的 JSON 字符串）。`;
            const userContent = `替换指令：${instruction}\n\n待处理的宫格内容（JSON 数组，按顺序）：\n${JSON.stringify(cellPrompts, null, 0)}`;

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 90000);
            const response = await fetch(`${baseUrl}/v1/chat/completions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`,
                },
                body: JSON.stringify({
                    model: modelConfig.modelName || 'gemini-3-pro-preview',
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: userContent },
                    ],
                    max_tokens: 32000,
                    temperature: 0.3,
                    stream: false,
                }),
                signal: controller.signal,
            });
            clearTimeout(timeoutId);
            if (!response.ok) {
                const errText = await response.text();
                console.error('[StoryboardChart] API error:', response.status, errText);
                throw new Error(buildApiRequestFailureMessage(response.status));
            }
            const result = await response.json();
            let content = result.choices?.[0]?.message?.content ||
                result.data?.choices?.[0]?.message?.content ||
                result.content || '';
            content = content.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
            const arrMatch = content.match(/\[[\s\S]*\]/);
            if (!arrMatch) {
                throw new Error('模型未返回有效的 JSON 数组');
            }
            const parsed = JSON.parse(arrMatch[0]) as unknown[];
            const newCells = cells.map((c, i) => {
                const item = parsed[i];
                let newPrompt = c.prompt;
                if (item != null) {
                    if (typeof item === 'string') {
                        newPrompt = item;
                    } else if (typeof item === 'object') {
                        newPrompt = JSON.stringify(item, null, 2);
                    }
                }
                return { ...c, prompt: newPrompt };
            });
            syncCellsToNode(newCells);
        } catch (err) {
            console.error('[StoryboardChart] 执行替换失败:', err);
            alert(tUi("执行替换失败: {0}", err instanceof Error ? err.message : '未知错误'));
        } finally {
            setIsReplacing(false);
        }
    }, [node.id, node.settings, node.settings?.customDistributionRules, cells, syncCellsToNode, apiConfigs, selectedChatModel, globalApiKey, updateNode]);

    const hasGridContent = cells.some((c) => (c.prompt || '').trim());

    const setRows = useCallback((r: number) => {
        const nr = Math.max(1, Math.min(MAX_GRID, r));
        updateNode(node.id, { settings: { ...node.settings, rows: nr } });
    }, [node.id, node.settings, updateNode]);

    const setCols = useCallback((c: number) => {
        const nc = Math.max(1, Math.min(MAX_GRID, c));
        updateNode(node.id, { settings: { ...node.settings, cols: nc } });
    }, [node.id, node.settings, updateNode]);

    /** 宫格排列模式：直接设置 totalGrids；行列模式：按每排 3 个推导 rows/cols */
    const setGridByTotal = useCallback((total: number) => {
        const n = Math.max(1, Math.min(MAX_TOTAL_GRID, total));
        if (gridMode === 'grid') {
            updateNode(node.id, { settings: { ...node.settings, totalGrids: n } });
        } else {
            const c = Math.min(3, n, MAX_GRID);
            const r = Math.min(MAX_GRID, Math.ceil(n / c));
            updateNode(node.id, { settings: { ...node.settings, rows: Math.max(1, r), cols: Math.max(1, c) } });
        }
    }, [node.id, node.settings, updateNode, gridMode]);

    const setGridMode = useCallback((mode: 'grid' | 'rows-cols') => {
        const updates: Record<string, unknown> = { gridMode: mode };
        if (mode === 'grid' && node.settings?.totalGrids == null) {
            updates.totalGrids = rows * cols; // 从行列切换过来时保留格数
        }
        updateNode(node.id, { settings: { ...node.settings, ...updates } });
    }, [node.id, node.settings, updateNode, rows, cols]);

    const handleCellKeyDown = useCallback((idx: number, e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === '@') {
            e.preventDefault();
            atCursorPosRef.current = e.currentTarget.selectionStart ?? 0;
            setAtDropdownCellIdx(idx);
        }
    }, []);

    const handleInsertAtRef = useCallback((idx: number, refNum: number, cursorPos?: number) => {
        const prompt = cells[idx]?.prompt || '';
        const insertPos = cursorPos ?? atCursorPosRef.current;
        const before = prompt.slice(0, insertPos);
        const after = prompt.slice(insertPos);
        const insertText = `@${refNum}`;
        const newPrompt = before + insertText + after;
        setCellPrompt(idx, newPrompt);
        setAtDropdownCellIdx(null);
        // 插入后把光标移到 @N 后面，方便用户继续输入
        const newPos = insertPos + insertText.length;
        setTimeout(() => {
            const el = cellInputRefs.current.get(idx);
            if (el) {
                el.focus();
                el.setSelectionRange(newPos, newPos);
            }
        }, 0);
    }, [cells, setCellPrompt]);

    /** 点击缩略图时，在最后聚焦的输入框光标位置插入 @N */
    const handleThumbnailClick = useCallback((refNum: number) => {
        const idx = lastFocusedCellIdxRef.current;
        const textarea = cellInputRefs.current.get(idx);
        const cursorPos = textarea != null ? (textarea.selectionStart ?? textarea.value.length) : 0;
        handleInsertAtRef(idx, refNum, cursorPos);
    }, [handleInsertAtRef]);

    const [isGenerating, setIsGenerating] = useState(false);
    const [singleGeneratingIdx, setSingleGeneratingIdx] = useState<number | null>(null);
    const handleGenerate = useCallback(async () => {
        const hasAnyContent = cells.some(c => (c.prompt || '').trim() || (c.refs && c.refs.length > 0) || !!getLinkedNodeText(c.linkNodeId));
        if (!hasAnyContent) {
            alert(tUi("请至少填写一个分镜描述、引用图片，或绑定一个文本/Agent节点"));
            return;
        }
        if (!generateChartBatch) {
            alert(tUi("生成功能暂不可用，请确保已正确配置"));
            return;
        }
        const config = apiConfigs.find(c => c.id === currentModel);
        if (!config?.key && !globalApiKey) {
            alert(tUi("请先配置 API Key"));
            return;
        }
        setIsGenerating(true);
        try {
        const stylePrefix = chartArtStyle !== 'auto'
            ? (chartArtStyles.find(s => s.id === chartArtStyle)?.prompt || '')
            : '';
        const cellsToGen = cells.map((c, i) => {
            let raw = resolveCellPrompt(c, i);
            let prompt = raw;
            try {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed.prompt === 'string') prompt = parsed.prompt.trim();
            } catch { /* 非 JSON 格式，直接使用原始内容 */ }
            if (c.refs && c.refs.length > 0) prompt = (prompt + ' ' + c.refs.map(r => `@${r}`).join(' ')).trim();
            let basePrompt = prompt || resolveCellPrompt(c, i);
            // 切换风格时替换而非追加：移除已有风格前缀，再添加当前风格
            if (chartArtStyles.length > 0) {
                const sorted = [...chartArtStyles].sort((a, b) => (b.prompt?.length || 0) - (a.prompt?.length || 0));
                for (const s of sorted) {
                    const p = (s.prompt || '').trim();
                    if (!p) continue;
                    if (basePrompt === p) { basePrompt = ''; break; }
                    if (basePrompt.startsWith(p + ', ')) { basePrompt = basePrompt.slice(p.length + 2).trim(); break; }
                    if (basePrompt.startsWith(p + ',')) { basePrompt = basePrompt.slice(p.length + 1).trim(); break; }
                    if (basePrompt.startsWith(p)) { basePrompt = basePrompt.slice(p.length).trim(); break; }
                }
                if (!basePrompt.trim()) basePrompt = prompt || resolveCellPrompt(c, i);
            }
            const withStyle = stylePrefix ? `${stylePrefix}, ${basePrompt}` : basePrompt;
            return { id: c.id, prompt: withStyle };
        });
            await generateChartBatch({
                nodeId: node.id,
                cells: cellsToGen,
                model: currentModel,
                ratio: chartRatio,
                resolution: chartResolution,
                refImages: connectedImages,
                connections,
                nodes,
                updateNode,
                setNodes,
                setConnections,
                generateId,
                gridRows: gridMode === 'grid' ? Math.ceil(totalCells / 3) : rows,
                gridCols: gridCols,
            });
        } catch (err) {
            console.error('[StoryboardChart] 生成失败:', err);
            alert(tUi(formatGenerationFailureAlert(err instanceof Error ? err.message : '未知错误')));
        } finally {
            setIsGenerating(false);
        }
    }, [cells, generateChartBatch, apiConfigs, currentModel, globalApiKey, node.id, node.settings, connectedImages, connections, nodes, updateNode, setNodes, setConnections, generateId, chartArtStyle, chartArtStyles, getLinkedNodeText, resolveCellPrompt, chartRatio, chartResolution, gridMode, totalCells, rows, gridCols]);

    const nodeContainerRef = useRef<HTMLDivElement>(null);
    const chartStyleDropdownRef = useRef<HTMLDivElement>(null);
    const [atDropdownRect, setAtDropdownRect] = useState<{ top: number; left: number; width: number } | null>(null);

    useEffect(() => {
        if (atDropdownCellIdx === null || !connectedImages.length) {
            setAtDropdownRect(null);
            return;
        }
        const textarea = cellInputRefs.current.get(atDropdownCellIdx);
        if (!textarea) return;
        const rect = textarea.getBoundingClientRect();
        setAtDropdownRect({ top: rect.top, left: rect.left, width: rect.width });
    }, [atDropdownCellIdx, connectedImages.length]);


    useEffect(() => {
        if (!chartStyleDropdownOpen) return;
        const handleClickOutside = (e: MouseEvent) => {
            if (chartStyleDropdownRef.current && !chartStyleDropdownRef.current.contains(e.target as Node)) {
                setChartStyleDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [chartStyleDropdownOpen]);

    const chartContent = (
        <div ref={nodeContainerRef} data-storyboard-chart-ui className="flex flex-col h-full overflow-hidden pointer-events-auto">
            {/* 顶栏：布局切换 + 数量/行高 + 风格 / JSON / 全屏（空白区可拖动节点） */}
            <div
                data-chart-row-col
                role="toolbar"
                aria-label={tUi("行数列数")}
                className={`relative z-20 flex flex-wrap items-center gap-x-1.5 gap-y-1.5 px-2.5 py-2 border-b shrink-0 cursor-default select-none pointer-events-auto ${hairlineClass}`}
            >
                <div className={`flex items-center p-0.5 rounded-lg ${isDark ? 'bg-white/[0.05]' : 'bg-zinc-100'}`}>
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setGridMode('grid'); }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`px-1.5 py-0.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                            gridMode === 'grid'
                                ? isDark ? 'bg-white/[0.14] text-zinc-100' : 'bg-white text-zinc-900 shadow-sm'
                                : isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800'
                        }`}
                    >
                        {tUi("宫格")}
                    </button>
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setGridMode('rows-cols'); }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`px-1.5 py-0.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                            gridMode === 'rows-cols'
                                ? isDark ? 'bg-white/[0.14] text-zinc-100' : 'bg-white text-zinc-900 shadow-sm'
                                : isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800'
                        }`}
                    >
                        {tUi("行列")}
                    </button>
                </div>

                <div className={`h-3.5 w-px shrink-0 ${dividerBgClass}`} aria-hidden />

                {gridMode === 'grid' ? (
                    <div className="flex items-center gap-0.5" title={tUi("宫格数量")}>
                        <button
                            type="button"
                            aria-label={tUi("减少宫格")}
                            onClick={(e) => { e.stopPropagation(); if (totalCells > 1) setGridByTotal(totalCells - 1); }}
                            onMouseDown={(e) => e.stopPropagation()}
                            disabled={totalCells <= 1}
                            className={stepperBtnClass}
                        >
                            <Minus size={11} />
                        </button>
                        <input
                            type="text"
                            inputMode="numeric"
                            value={customGridInput !== '' ? customGridInput : totalCells}
                            onChange={(e) => setCustomGridInput(e.target.value.replace(/\D/g, '').slice(0, 3))}
                            onBlur={() => {
                                const n = parseInt(customGridInput, 10);
                                if (!isNaN(n) && n >= 1 && n <= 64) setGridByTotal(n);
                                setCustomGridInput('');
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    const n = parseInt(customGridInput, 10);
                                    if (!isNaN(n) && n >= 1 && n <= 64) setGridByTotal(n);
                                    setCustomGridInput('');
                                    (e.target as HTMLInputElement).blur();
                                }
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`w-7 px-0.5 py-0.5 rounded text-[12px] leading-none font-medium text-center tabular-nums outline-none border-0 bg-transparent cursor-text select-text ${
                                isDark ? 'text-zinc-200 focus:bg-white/[0.08]' : 'text-zinc-800 focus:bg-zinc-100'
                            }`}
                        />
                        <button
                            type="button"
                            aria-label={tUi("增加宫格")}
                            onClick={(e) => { e.stopPropagation(); if (totalCells < 64) setGridByTotal(totalCells + 1); }}
                            onMouseDown={(e) => e.stopPropagation()}
                            disabled={totalCells >= 64}
                            className={stepperBtnClass}
                        >
                            <Plus size={11} />
                        </button>
                    </div>
                ) : (
                    <div className="flex items-center gap-1.5">
                        <div className="flex items-center">
                            <span className={`text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("行")}</span>
                            <button
                                type="button"
                                aria-label={tUi("减少行")}
                                onClick={(e) => { e.stopPropagation(); if (rows > 1) setRows(rows - 1); }}
                                onMouseDown={(e) => e.stopPropagation()}
                                onPointerDown={(e) => e.stopPropagation()}
                                disabled={rows <= 1}
                                className={stepperBtnClass}
                            >
                                <Minus size={11} />
                            </button>
                            <span className={`text-[12px] font-medium w-4 text-center tabular-nums ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{rows}</span>
                            <button
                                type="button"
                                aria-label={tUi("增加行")}
                                onClick={(e) => { e.stopPropagation(); if (rows < MAX_GRID) setRows(rows + 1); }}
                                onMouseDown={(e) => e.stopPropagation()}
                                onPointerDown={(e) => e.stopPropagation()}
                                disabled={rows >= MAX_GRID}
                                className={stepperBtnClass}
                            >
                                <Plus size={11} />
                            </button>
                        </div>
                        <div className="flex items-center">
                            <span className={`text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("列")}</span>
                            <button
                                type="button"
                                aria-label={tUi("减少列")}
                                onClick={(e) => { e.stopPropagation(); if (cols > 1) setCols(cols - 1); }}
                                onMouseDown={(e) => e.stopPropagation()}
                                onPointerDown={(e) => e.stopPropagation()}
                                disabled={cols <= 1}
                                className={stepperBtnClass}
                            >
                                <Minus size={11} />
                            </button>
                            <span className={`text-[12px] font-medium w-4 text-center tabular-nums ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{cols}</span>
                            <button
                                type="button"
                                aria-label={tUi("增加列")}
                                onClick={(e) => { e.stopPropagation(); if (cols < MAX_GRID) setCols(cols + 1); }}
                                onMouseDown={(e) => e.stopPropagation()}
                                onPointerDown={(e) => e.stopPropagation()}
                                disabled={cols >= MAX_GRID}
                                className={stepperBtnClass}
                            >
                                <Plus size={11} />
                            </button>
                        </div>
                    </div>
                )}

                <div className={`h-3.5 w-px shrink-0 ${dividerBgClass}`} aria-hidden />

                <div className="flex items-center" title={tUi("行高")}>
                    <span className={`text-[11px] whitespace-nowrap ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("高")}</span>
                    <button
                        type="button"
                        aria-label={tUi("减少行高")}
                        onClick={(e) => {
                            e.stopPropagation();
                            const h = Math.max(56, cellRowHeight - 24);
                            updateNode(node.id, { settings: { ...node.settings, cellRowHeight: h } });
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        disabled={cellRowHeight <= 56}
                        className={stepperBtnClass}
                    >
                        <Minus size={11} />
                    </button>
                    <span className={`text-[11px] font-medium w-8 text-center tabular-nums ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>{cellRowHeight}</span>
                    <button
                        type="button"
                        aria-label={tUi("增加行高")}
                        onClick={(e) => {
                            e.stopPropagation();
                            const h = Math.min(200, cellRowHeight + 24);
                            updateNode(node.id, { settings: { ...node.settings, cellRowHeight: h } });
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        disabled={cellRowHeight >= 200}
                        className={stepperBtnClass}
                    >
                        <Plus size={11} />
                    </button>
                </div>

                <div className="ml-auto flex items-center gap-0.5 shrink-0">
                    {chartArtStyles.length > 0 && (
                        <div className="relative" ref={chartStyleDropdownRef}>
                            <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); setChartStyleDropdownOpen(v => !v); }}
                                onMouseDown={(e) => e.stopPropagation()}
                                title={chartArtStyle === 'auto' ? tUi("绘图风格：不添加风格前缀 (默认)") : `${tUi("绘图风格")}: ${activeStyleLabel}`}
                                className={`flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] transition-colors whitespace-nowrap ${
                                    chartArtStyle !== 'auto' || chartStyleDropdownOpen
                                        ? isDark ? 'bg-white/[0.12] text-zinc-100' : 'bg-zinc-200/80 text-zinc-900'
                                        : isDark ? 'text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200' : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800'
                                }`}
                            >
                                <Palette size={12} className="shrink-0 opacity-80" />
                                <span className="max-w-[64px] truncate">
                                    {chartArtStyle === 'auto' ? tUi("风格") : activeStyleLabel}
                                </span>
                            </button>
                            {chartStyleDropdownOpen && (
                                <div
                                    data-chart-style-dropdown
                                    className={`absolute right-0 mt-1.5 z-50 w-56 rounded-xl border p-1 shadow-xl max-h-56 overflow-y-auto minimal-scrollbar ${
                                        isDark ? 'bg-[#222225] border-white/[0.1]' : 'bg-white border-zinc-200'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    <div className={`px-2 py-1 text-[10px] font-medium ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                        {tUi("绘图风格")}
                                    </div>
                                    <div
                                        onClick={() => { setChartArtStyle('auto'); setChartStyleDropdownOpen(false); }}
                                        className={`px-2 py-1.5 rounded-lg text-[11px] cursor-pointer transition-colors ${
                                            chartArtStyle === 'auto'
                                                ? isDark ? 'bg-white/[0.1] text-white' : 'bg-zinc-100 text-zinc-900'
                                                : isDark ? 'text-zinc-300 hover:bg-white/[0.06]' : 'text-zinc-700 hover:bg-zinc-50'
                                        }`}
                                    >
                                        {tUi("不添加风格前缀 (默认)")}
                                    </div>
                                    {chartArtStyles.filter(s => (s.category === 'cinematic' || s.category === 'stylized' || s.category === 'custom')).map(s => (
                                        <div
                                            key={s.id}
                                            onClick={() => { setChartArtStyle(s.id); setChartStyleDropdownOpen(false); }}
                                            className={`px-2 py-1.5 rounded-lg text-[11px] cursor-pointer transition-colors ${
                                                chartArtStyle === s.id
                                                    ? isDark ? 'bg-white/[0.1] text-white' : 'bg-zinc-100 text-zinc-900'
                                                    : isDark ? 'text-zinc-300 hover:bg-white/[0.06]' : 'text-zinc-700 hover:bg-zinc-50'
                                            }`}
                                        >
                                            {tUi(s.label)}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setShowJsonCode(!showJsonCode); }}
                        onMouseDown={(e) => e.stopPropagation()}
                        title={showJsonCode ? tUi("收起 JSON Code") : tUi("展开 JSON Code")}
                        className={`relative flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] transition-colors whitespace-nowrap ${
                            showJsonCode
                                ? isDark ? 'bg-white/[0.12] text-zinc-100' : 'bg-zinc-200/80 text-zinc-900'
                                : isDark ? 'text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-200' : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800'
                        }`}
                    >
                        <Code size={12} className="shrink-0 opacity-80" />
                        <span>JSON</span>
                        {!showJsonCode && jsonData.trim() ? (
                            <span className={`w-1.5 h-1.5 rounded-full ${isDark ? 'bg-zinc-300' : 'bg-zinc-700'}`} />
                        ) : null}
                    </button>

                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            if (isFullscreen) {
                                setIsFullscreen(false);
                                requestAnimationFrame(() => {
                                    const el = scrollContainerRef.current;
                                    if (el && savedScrollTopRef.current) {
                                        el.scrollTop = savedScrollTopRef.current;
                                    }
                                });
                            } else {
                                const el = scrollContainerRef.current;
                                if (el) savedScrollTopRef.current = el.scrollTop;
                                setIsFullscreen(true);
                            }
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`p-1.5 rounded-md transition-colors ${isDark ? 'text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100' : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800'}`}
                        title={isFullscreen ? tUi("收起至节点") : tUi("在画布内放大")}
                    >
                        {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                    </button>
                </div>
            </div>

            {/* 次级紧凑栏：模型 + 比例/分辨率/画质弹层 + 渠道分组 */}
            <div className={`flex items-center gap-1.5 px-3 py-1.5 border-b shrink-0 min-h-[36px] ${hairlineClass}`}>
                <ChatModelDropdown
                    scopeId={node.id}
                    dropdownType="chart-image-model"
                    value={currentModel}
                    models={availableModels}
                    isDark={isDark}
                    activeDropdown={chatModelDropdown}
                    setActiveDropdown={setChatModelDropdown}
                    onSelect={handleSelectChartModel}
                    buttonVariant="bare"
                    logoKind="image"
                    showChannelBar
                    channelKind="gen"
                    menuZIndex={portalMenuZIndex}
                    className="min-w-0 max-w-[210px] shrink"
                />

                <div className={`h-3 w-px shrink-0 ${dividerBgClass}`} aria-hidden />

                {isGptImage2Official ? (
                    <GptImage2SizeControls
                        variant="dropdown"
                        nodeId={node.id}
                        isDark={isDark}
                        currentModel={currentModel}
                        settings={(node.settings || {}) as Record<string, unknown>}
                        activeDropdown={chatModelDropdown}
                        setActiveDropdown={setChatModelDropdown}
                        popoverButtonVariant="bare"
                        popoverZIndex={portalMenuZIndex}
                        qualityOptions={chartQualityOptions.length > 0 ? chartQualityOptions : undefined}
                        selectedQuality={selectedChartQuality}
                        onSelectQuality={chartQualityOptions.length > 0 ? handleSelectChartQuality : undefined}
                        onApply={(patch) => {
                            updateNode(node.id, {
                                settings: { ...(node.settings || {}), ...patch },
                            });
                        }}
                        onSaveModelMemory={(patch) => saveModelSettings(currentModel, patch)}
                    />
                ) : (
                    <div
                        className={`flex items-center rounded-md pl-1.5 transition-colors min-w-0 ${
                            isDark ? 'text-zinc-300 hover:bg-white/[0.06]' : 'text-zinc-700 hover:bg-zinc-100'
                        }`}
                    >
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                setChatModelDropdown((cur) =>
                                    cur?.nodeId === node.id && cur?.type === 'ratio'
                                        ? null
                                        : { nodeId: node.id, type: 'ratio' },
                                );
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            data-gen-dropdown-type="ratio"
                            className="flex items-center justify-center opacity-75 cursor-pointer"
                            aria-label={tUi("比例 / 分辨率 / 画质")}
                        >
                            <GenRatioShapeTriggerIcon ratio={chartRatio} isDark={isDark} />
                        </button>
                        <GenRatioResolutionPopover
                            nodeId={node.id}
                            isDark={isDark}
                            dropdownType="ratio"
                            activeDropdown={chatModelDropdown}
                            setActiveDropdown={setChatModelDropdown}
                            selectedRatio={chartRatio}
                            ratioOptions={ratioOptions}
                            onSelectRatio={(r) => {
                                updateNode(node.id, { settings: { ...(node.settings || {}), ratio: r } });
                                saveModelSettings(currentModel, { aspectRatio: r });
                            }}
                            resolutionOptions={resolutionOptions}
                            selectedResolution={chartResolution}
                            onSelectResolution={(res) => {
                                updateNode(node.id, { settings: { ...(node.settings || {}), resolution: res } });
                                saveModelSettings(currentModel, { resolution: res });
                            }}
                            qualityOptions={chartQualityOptions}
                            selectedQuality={selectedChartQuality}
                            onSelectQuality={chartQualityOptions.length > 0 ? handleSelectChartQuality : undefined}
                            buttonVariant="bare"
                            menuZIndex={portalMenuZIndex}
                            className="min-w-0"
                        />
                    </div>
                )}

                {showThirdPartyPlatformUi ? (
                    <div className="ml-auto flex items-center shrink-0">
                        <PlatformGroupPicker
                            nodeId={node.id}
                            platformGroup={chartPlatformGroup}
                            modelName={currentModelConfig?.modelName || currentModel}
                            modelId={currentModel}
                            modelConfigId={currentModel}
                            uiResolution={chartResolution}
                            isDark={isDark}
                            nodeSettings={node.settings as Record<string, unknown> | undefined}
                            updateNode={updateNode}
                            compact
                            buttonVariant="bare"
                            menuPlacement="auto"
                            className="!w-auto max-w-[120px]"
                        />
                    </div>
                ) : null}
            </div>

            {/* JSON Code 展开面板（默认收起，保持主界面简约） */}
            {showJsonCode && (
                <div
                    ref={jsonCodeContainerRef}
                    data-chart-json-code
                    className={`border-b shrink-0 px-3 py-2.5 ${hairlineClass} ${isDark ? 'bg-white/[0.02]' : 'bg-zinc-50/70'}`}
                    style={{ overscrollBehavior: 'contain' }}
                >
                    <div className="flex items-center justify-between mb-1.5">
                        <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                            {tUi("JSON数据")}
                        </span>
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                onClick={() => {
                                    try {
                                        navigator.clipboard.writeText(jsonData);
                                    } catch {}
                                }}
                                className={`p-1 rounded-md transition-colors ${
                                    isDark ? 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200' : 'text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-800'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                                title={tUi("复制")}
                            >
                                <Copy size={12} />
                            </button>
                            <button
                                type="button"
                                onClick={handleSyncJsonToGrid}
                                className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                                    isDark
                                        ? 'bg-white/[0.1] hover:bg-white/[0.16] text-zinc-100'
                                        : 'bg-zinc-900 hover:bg-black text-white'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {tUi("同步到宫格")}
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowJsonCode(false)}
                                className={`p-1 rounded-md transition-colors ${
                                    isDark ? 'text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200' : 'text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                                title={tUi("收起")}
                            >
                                <X size={12} />
                            </button>
                        </div>
                    </div>
                    <textarea
                        ref={jsonTextareaRef}
                        value={jsonData}
                        onChange={(e) => setJsonData(e.target.value)}
                        placeholder={tUi("粘贴或编辑 JSON / 提示词数组，格式如 {\"layout_specification\":\"3x3\",\"total_shots\":9,\"shots\":[{...}]} 或 [\"提示词1\",\"提示词2\"]")}
                        className={`w-full px-2.5 py-2 rounded-lg border text-[11.5px] leading-relaxed font-mono resize-none minimal-scrollbar outline-none max-h-56 overflow-y-auto ${
                            isDark
                                ? 'bg-black/20 border-white/[0.08] text-zinc-200 placeholder:text-zinc-500/80 focus:border-white/20'
                                : 'bg-white border-zinc-200 text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400'
                        }`}
                        rows={7}
                        onMouseDown={(e) => e.stopPropagation()}
                    />
                </div>
            )}

            {/* 已连接文本节点：紧凑单行条 */}
            {connectedTextNode && (
                <div className={`flex items-center gap-2 px-3 py-1.5 border-b shrink-0 ${hairlineClass} ${isDark ? 'bg-white/[0.02]' : 'bg-zinc-50/70'}`}>
                    <div className={`flex items-center gap-1.5 shrink-0 text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        <FileText size={12} className="opacity-80" />
                        <span>{tUi("已连接文本")}</span>
                    </div>
                    <ChatModelDropdown
                        scopeId={node.id}
                        dropdownType="chart-text-chat-model"
                        value={selectedChatModel}
                        models={chatModels}
                        isDark={isDark}
                        activeDropdown={chatModelDropdown}
                        setActiveDropdown={setChatModelDropdown}
                        disabled={isGeneratingFromText}
                        buttonVariant="bare"
                        menuPlacement="below"
                        menuZIndex={portalMenuZIndex}
                        className="flex-1 min-w-0 max-w-[180px]"
                        onSelect={handleSelectChatModel}
                    />
                    <button
                        type="button"
                        onClick={handleGenerateFromText}
                        disabled={isGeneratingFromText}
                        className={`ml-auto shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed ${
                            isDark
                                ? 'bg-white/[0.1] hover:bg-white/[0.16] text-zinc-100'
                                : 'bg-zinc-900 hover:bg-black text-white'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        {isGeneratingFromText && <Loader2 size={11} className="animate-spin" />}
                        {isGeneratingFromText ? tUi("生成中...") : tUi("从文本生成")}
                    </button>
                </div>
            )}

            {/* 分发替换：紧凑单行条（仅宫格有内容时出现） */}
            {hasGridContent && (
                <div className={`flex items-center gap-1.5 px-3 py-1.5 border-b shrink-0 ${hairlineClass}`}>
                    <input
                        type="text"
                        value={(node.settings?.customDistributionRules as string) || ''}
                        onChange={(e) => updateNode(node.id, { settings: { ...node.settings, customDistributionRules: e.target.value } })}
                        placeholder={tUi("分发替换：例 帮我将主角换成@1")}
                        className={`flex-1 min-w-0 px-2 py-1 rounded-md text-[12px] outline-none border bg-transparent transition-colors ${
                            isDark
                                ? 'border-white/[0.08] text-zinc-200 placeholder:text-zinc-600 focus:border-white/20'
                                : 'border-zinc-200 text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                        disabled={isReplacing}
                    />
                    <ChatModelDropdown
                        scopeId={node.id}
                        dropdownType="chart-replace-chat-model"
                        value={selectedChatModel}
                        models={chatModels}
                        isDark={isDark}
                        activeDropdown={chatModelDropdown}
                        setActiveDropdown={setChatModelDropdown}
                        disabled={isReplacing}
                        buttonVariant="bare"
                        menuPlacement="below"
                        menuZIndex={portalMenuZIndex}
                        className="max-w-[140px] shrink-0"
                        onSelect={handleSelectChatModel}
                    />
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleApplyReplacement(); }}
                        onMouseDown={(e) => e.stopPropagation()}
                        disabled={isReplacing}
                        className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition-colors ${
                            isReplacing ? 'opacity-60 cursor-wait' : ''
                        } ${isDark
                            ? 'bg-white/[0.1] hover:bg-white/[0.16] text-zinc-100'
                            : 'bg-zinc-900 hover:bg-black text-white'
                        }`}
                        title={tUi("使用所选 Chat 模型按上述指令批量替换宫格内容")}
                    >
                        {isReplacing && <Loader2 size={11} className="animate-spin shrink-0" />}
                        {isReplacing ? tUi("替换中...") : tUi("执行替换")}
                    </button>
                </div>
            )}

            {/* 主宫格区域；data-chart-scroll-area 供 CanvasNodeWrapper 判断滑竿区域，避免与右侧拉伸重叠 */}
            <div
                ref={scrollContainerRef}
                className="flex-1 overflow-y-auto minimal-scrollbar p-3 min-h-0"
                data-chart-scroll-area
                onWheel={(e) => e.stopPropagation()}
                style={{ overscrollBehavior: 'contain' }}
            >
                {/* 已连接图片缩略图：与绘画节点同一套本地缓存参考条解析（local-asset / 上游轻壳） */}
                {connectedImages.length > 0 && (
                    <div
                        className="mb-2.5 flex gap-1.5 items-center flex-wrap"
                        data-image-reorder-thumb
                        onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            e.dataTransfer.dropEffect = 'move';
                        }}
                    >
                        {activeReferenceStripRows.slice(0, renderQuality === 'low' ? 6 : 14).map((row, idx) => {
                            const {
                                imgSrc,
                                refAssetId,
                                referenceThumbSrc,
                                isResolvingLocalRef,
                                mediaType,
                                sourceNode,
                            } = row;
                            const shouldLoadThumb = renderQuality === 'high' || idx < 6;
                            return (
                            <div
                                key={`${imgSrc}-${idx}`}
                                data-image-reorder-thumb
                                className={`relative shrink-0 cursor-grab active:cursor-grabbing touch-none select-none ${draggedImageIndex === idx ? 'opacity-60 scale-95' : ''}`}
                                title={tUi("长按拖拽可调换图片顺序，点击插入 @ 引用")}
                                draggable
                                onMouseEnter={() => setHoveredImageIndex(idx)}
                                onMouseLeave={() => setHoveredImageIndex(null)}
                                onDragStart={(e) => {
                                    if ((e.target as HTMLElement).closest('button')) {
                                        e.preventDefault();
                                        return;
                                    }
                                    e.dataTransfer.setData('text/plain', String(idx));
                                    e.dataTransfer.effectAllowed = 'move';
                                    e.stopPropagation();
                                    setDraggedImageIndex(idx);
                                }}
                                onDragEnd={() => setDraggedImageIndex(null)}
                                onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; }}
                                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; }}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const from = Number(e.dataTransfer.getData('text/plain'));
                                    if (!Number.isNaN(from) && from !== idx) handleReorderImages(from, idx);
                                }}
                            >
                                <span
                                    className="absolute -top-1 -left-1 w-3.5 h-3.5 text-[8px] font-semibold rounded-full bg-zinc-700 text-white flex items-center justify-center border border-white/70 shadow-sm leading-none z-[1] pointer-events-none"
                                >
                                    {idx + 1}
                                </span>
                                <button
                                    type="button"
                                    onClick={(e) => handleRemoveImage(imgSrc, e)}
                                    className={`absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full flex items-center justify-center transition-opacity z-[2] ${
                                        hoveredImageIndex === idx ? 'opacity-100' : 'opacity-0'
                                    } ${isDark ? 'bg-red-600 hover:bg-red-500' : 'bg-red-500 hover:bg-red-600'} text-white shadow-lg`}
                                    title={tUi("取消引用")}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    <svg width="6" height="6" viewBox="0 0 8 8" fill="none" xmlns="http://www.w3.org/2000/svg">
                                        <path d="M1 1L7 7M7 1L1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                                    </svg>
                                </button>
                                <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={(e) => { e.stopPropagation(); handleThumbnailClick(idx + 1); }}
                                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleThumbnailClick(idx + 1); } }}
                                    className={`w-9 h-9 rounded-lg border overflow-hidden cursor-pointer transition-shadow ${isDark ? 'border-white/10 bg-zinc-800 hover:ring-2 hover:ring-white/25' : 'border-zinc-200 bg-zinc-100 hover:ring-2 hover:ring-zinc-400/50'}`}
                                    title={tUi("点击插入 {0} 标签", tUi("图片{0}", idx + 1))}
                                >
                                    {shouldLoadThumb ? (
                                        <ConnectedReferenceStripMediaThumb
                                            rawUrl={imgSrc}
                                            displaySrc={
                                                genReferenceStripThumbs[referenceThumbSrc] ||
                                                referenceThumbSrc ||
                                                resolveReferenceStripSyncDisplayUrl(imgSrc, sourceNode) ||
                                                imgSrc
                                            }
                                            mediaType={mediaType}
                                            sourceNode={sourceNode}
                                            className="w-full h-full object-cover"
                                            alt={tUi("图{0}", idx + 1)}
                                            isDark={isDark}
                                            isLoading={isResolvingLocalRef}
                                            useThumbnail
                                            preferConstantDisplay
                                            blobRecoveryAssetIds={refAssetId ? [refAssetId] : undefined}
                                        />
                                    ) : (
                                        <div className={`w-full h-full ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`} />
                                    )}
                                </div>
                            </div>
                            );
                        })}
                        <span className={`text-[9px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{connectedImages.length}{tUi("张引用")}</span>
                    </div>
                )}
                {/* 宫格表格 - 极简卡片式布局；data-chart-cell-area 供 useCanvasZoom 识别滚轮时滚动文本 */}
                <div
                    ref={chartCellAreaRef}
                    data-chart-cell-area
                    className="grid gap-2"
                    style={{ gridTemplateColumns: `repeat(${gridCols}, 1fr)`, overscrollBehavior: 'contain' }}
                >
                    {cells.map((cell, idx) => {
                        const cellHasContent = Boolean((cell.prompt || '').trim() || (cell.refs && cell.refs.length > 0) || cell.linkNodeId);
                        return (
                        <div
                            key={cell.id}
                            data-chart-cell
                            className={`group rounded-xl border min-h-0 flex flex-col transition-colors ${
                                isDark
                                    ? 'bg-white/[0.025] border-white/[0.07] hover:border-white/[0.13] focus-within:bg-white/[0.04] focus-within:border-white/[0.24]'
                                    : 'bg-zinc-50/80 border-zinc-200/80 hover:border-zinc-300 focus-within:bg-white focus-within:border-zinc-400'
                            }`}
                        >
                            {/* 单元格顶栏：极简序号 + 可选绑定节点 + 轻量单格生成触发 */}
                            <div className="px-2.5 pt-2 pb-0.5 flex items-center justify-between gap-1.5 min-h-[22px]">
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <span className={`text-[10px] font-medium tabular-nums select-none shrink-0 ${
                                        isDark ? 'text-zinc-500 group-hover:text-zinc-400' : 'text-zinc-400'
                                    }`}>
                                        {String(idx + 1).padStart(2, '0')}
                                    </span>
                                    {linkableNodes.length > 0 && (
                                        <RoundedSelect isDark={isDark}
                                            value={cell.linkNodeId || ''}
                                            onValueChange={(selectedValue) => setCellLinkNode(idx, selectedValue)}
                                            className={`px-1.5 py-0.5 rounded-md text-[10px] border-0 outline-none max-w-[110px] ${
                                                isDark
                                                    ? 'bg-white/[0.06] text-zinc-300'
                                                    : 'bg-zinc-200/60 text-zinc-700'
                                            }`}
                                            title={tUi("绑定文本/Agent节点（该宫格可直接使用节点文本）")}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            <option value="">{tUi("未绑定")}</option>
                                            {linkableNodes.map((linkNode) => (
                                                <option key={linkNode.id} value={linkNode.id}>
                                                    {(linkNode.nodeName || (linkNode.type === 'custom-agent' ? 'Agent节点' : '文本节点')).slice(0, 20)}
                                                </option>
                                            ))}
                                        </RoundedSelect>
                                    )}
                                </div>
                                {generateChartBatch && (
                                    <button
                                        type="button"
                                        className={`p-1 -mr-1 rounded-md flex items-center justify-center transition-all cursor-pointer ${
                                            singleGeneratingIdx === idx
                                                ? isDark ? 'text-zinc-200 opacity-100' : 'text-zinc-800 opacity-100'
                                                : cellHasContent
                                                    ? isDark ? 'text-zinc-400 opacity-75 hover:opacity-100 hover:bg-white/[0.08] hover:text-zinc-100' : 'text-zinc-500 opacity-75 hover:opacity-100 hover:bg-zinc-200/70 hover:text-zinc-900'
                                                    : isDark ? 'text-zinc-500 opacity-35 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-white/[0.08] hover:text-zinc-100' : 'text-zinc-400 opacity-40 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-zinc-200/70 hover:text-zinc-900'
                                        }`}
                                        aria-label={tUi("生成")}
                                        title={tUi("仅生成此宫格")}
                                        disabled={singleGeneratingIdx === idx}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onClick={async (e) => {
                                                e.stopPropagation();
                                                const cell = cells[idx];
                                                const raw = resolveCellPrompt(cell, idx);
                                                if (!raw && (!cell.refs || cell.refs.length === 0) && !getLinkedNodeText(cell.linkNodeId)) {
                                                    alert(tUi("当前宫格没有内容（可填写文本、引用图片，或绑定文本/Agent节点）"));
                                                    return;
                                                }
                                                try {
                                                    setSingleGeneratingIdx(idx);
                                                    const stylePrefix = chartArtStyle !== 'auto'
                                                        ? (chartArtStyles.find(s => s.id === chartArtStyle)?.prompt || '')
                                                        : '';
                                                    let prompt = raw;
                                                    try {
                                                        const parsed = JSON.parse(raw);
                                                        if (parsed && typeof parsed.prompt === 'string') prompt = parsed.prompt.trim();
                                                    } catch { /* 非 JSON 格式，直接使用原始内容 */ }
                                                    if (cell.refs && cell.refs.length > 0) {
                                                        prompt = (prompt + ' ' + cell.refs.map(r => `@${r}`).join(' ')).trim();
                                                    }
                                                    let basePrompt = prompt || resolveCellPrompt(cell, idx);
                                                    if (chartArtStyles.length > 0) {
                                                        const sorted = [...chartArtStyles].sort((a, b) => (b.prompt?.length || 0) - (a.prompt?.length || 0));
                                                        for (const s of sorted) {
                                                            const p = (s.prompt || '').trim();
                                                            if (!p) continue;
                                                            if (basePrompt === p) { basePrompt = ''; break; }
                                                            if (basePrompt.startsWith(p + ', ')) { basePrompt = basePrompt.slice(p.length + 2).trim(); break; }
                                                            if (basePrompt.startsWith(p + ',')) { basePrompt = basePrompt.slice(p.length + 1).trim(); break; }
                                                            if (basePrompt.startsWith(p)) { basePrompt = basePrompt.slice(p.length).trim(); break; }
                                                        }
                                                        if (!basePrompt.trim()) basePrompt = prompt || resolveCellPrompt(cell, idx);
                                                    }
                                                    const withStyle = stylePrefix ? `${stylePrefix}, ${basePrompt}` : basePrompt;
                                                    await generateChartBatch({
                                                        nodeId: node.id,
                                                        cells: [{ id: cell.id, prompt: withStyle }],
                                                        model: currentModel,
                                                        ratio: chartRatio,
                                                        resolution: chartResolution,
                                                        refImages: connectedImages,
                                                        connections,
                                                        nodes,
                                                        updateNode,
                                                        setNodes,
                                                        setConnections,
                                                        generateId,
                                                        gridRows: gridMode === 'grid' ? Math.ceil(totalCells / 3) : rows,
                                                        gridCols: gridCols,
                                                        cellIndices: [idx],
                                                    });
                                                } catch (err) {
                                                    console.error('[StoryboardChart] 单格生成失败:', err);
                                                    alert(tUi(formatGenerationFailureAlert(err instanceof Error ? err.message : '未知错误')));
                                                } finally {
                                                    setSingleGeneratingIdx(current => current === idx ? null : current);
                                                }
                                            }}
                                        >
                                            {singleGeneratingIdx === idx ? (
                                                <Loader2 size={11} className="animate-spin" />
                                            ) : (
                                                <Play size={10} fill="currentColor" />
                                            )}
                                        </button>
                                    )}
                            </div>
                            <textarea
                                ref={el => { if (el) cellInputRefs.current.set(idx, el); }}
                                value={cell.prompt}
                                onChange={e => setCellPrompt(idx, e.target.value)}
                                onKeyDown={e => handleCellKeyDown(idx, e)}
                                onFocus={() => { lastFocusedCellIdxRef.current = idx; }}
                                placeholder={tUi("描述画面，@ 引用图片")}
                                rows={3}
                                className={`w-full flex-1 min-h-0 px-2.5 pb-2 pt-0.5 text-[12px] leading-[1.55] resize-none outline-none bg-transparent border-0 rounded-b-xl minimal-scrollbar overflow-y-auto ${
                                    isDark
                                        ? 'text-zinc-200 placeholder:text-zinc-500/80'
                                        : 'text-zinc-800 placeholder:text-zinc-400'
                                }`}
                                style={{ height: cellRowHeight, maxHeight: cellRowHeight }}
                                onMouseDown={e => e.stopPropagation()}
                            />
                        </div>
                    );})}
                </div>
            </div>

            {/* @ 引用下拉 - 使用 Portal 渲染到 body，固定在输入框上方，避免被祖父容器 overflow 裁剪 */}
            {atDropdownRect && atDropdownCellIdx !== null && connectedImages.length > 0 && createPortal(
                <div
                    className={`fixed ${isFullscreen && !isCanvasContainedExpand ? 'z-[100100]' : 'z-[9999]'} rounded-xl border shadow-xl overflow-hidden max-h-48 overflow-y-auto minimal-scrollbar ${isDark ? 'border-white/[0.12] bg-[#222225]' : 'border-zinc-200 bg-white'}`}
                    style={{
                        left: atDropdownRect.left,
                        bottom: typeof window !== 'undefined' ? window.innerHeight - atDropdownRect.top + 8 : undefined,
                        width: Math.max(atDropdownRect.width, 200),
                    }}
                    onMouseDown={e => e.preventDefault()}
                >
                    <div className="p-1">
                        {activeReferenceStripRows.map((row, i) => (
                            <button
                                key={`${row.imgSrc}-${i}`}
                                type="button"
                                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                                    isDark ? 'hover:bg-white/[0.08] text-zinc-200' : 'hover:bg-zinc-100 text-zinc-800'
                                }`}
                                onClick={() => handleInsertAtRef(atDropdownCellIdx!, i + 1)}
                            >
                                <div className="w-9 h-9 rounded-md overflow-hidden shrink-0">
                                    <ConnectedReferenceStripMediaThumb
                                        rawUrl={row.imgSrc}
                                        displaySrc={
                                            genReferenceStripThumbs[row.referenceThumbSrc] ||
                                            row.referenceThumbSrc ||
                                            resolveReferenceStripSyncDisplayUrl(row.imgSrc, row.sourceNode) ||
                                            row.imgSrc
                                        }
                                        mediaType={row.mediaType}
                                        sourceNode={row.sourceNode}
                                        className="w-full h-full object-cover"
                                        alt={tUi("图{0}", i + 1)}
                                        isDark={isDark}
                                        isLoading={row.isResolvingLocalRef}
                                        useThumbnail
                                        preferConstantDisplay
                                        blobRecoveryAssetIds={row.refAssetId ? [row.refAssetId] : undefined}
                                    />
                                </div>
                                <span>{tUi("图")}{i + 1}</span>
                            </button>
                        ))}
                    </div>
                </div>,
                document.body
            )}

            {/* 底栏：极简汇总 + 主生成按钮 */}
            <div className={`flex items-center justify-between px-3 py-2 border-t shrink-0 ${hairlineClass}`}>
                <span className={`text-[11px] tabular-nums select-none ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                    {gridMode === 'grid' ? `${totalCells} ${tUi("格")}` : `${rows}×${cols} · ${totalCells} ${tUi("格")}`}
                </span>
                <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={isGenerating}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors ${
                        isGenerating
                            ? isDark ? 'bg-white/10 text-zinc-500 cursor-not-allowed' : 'bg-zinc-200 text-zinc-500 cursor-not-allowed'
                            : isDark
                                ? 'bg-zinc-100 hover:bg-white text-zinc-900'
                                : 'bg-zinc-900 hover:bg-black text-white'
                    }`}
                >
                    {isGenerating ? (
                        <>
                            <Loader2 size={12} className="animate-spin" />
                            {tUi("生成中...")}
                        </>
                    ) : (
                        <>
                            <Play size={11} fill="currentColor" />
                            {tUi("生成")}
                        </>
                    )}
                </button>
            </div>
        </div>
    );

    if (isFullscreen && expandedPortalTarget) {
        const collapseFromOverlay = () => {
            setIsFullscreen(false);
            requestAnimationFrame(() => {
                const el = scrollContainerRef.current;
                if (el && savedScrollTopRef.current) {
                    el.scrollTop = savedScrollTopRef.current;
                }
            });
        };
        return createPortal(
            <div
                data-storyboard-chart-expanded
                className={`${isCanvasContainedExpand ? 'absolute z-[1200]' : 'fixed z-[99999]'} inset-0 flex flex-col p-3 ${
                    isDark ? 'bg-black/45' : 'bg-zinc-900/20'
                }`}
                onMouseDown={(e) => {
                    e.stopPropagation();
                    if (e.target === e.currentTarget) collapseFromOverlay();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onWheel={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onContextMenu={(e) => e.stopPropagation()}
            >
                <div
                    className={`flex-1 min-h-0 flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${
                        isDark ? 'bg-[#1f1f1f] border-white/[0.14]' : 'bg-white border-zinc-200'
                    }`}
                >
                    {chartContent}
                </div>
            </div>,
            expandedPortalTarget
        );
    }
    return chartContent;
};

export default StoryboardChartNodeInline;
