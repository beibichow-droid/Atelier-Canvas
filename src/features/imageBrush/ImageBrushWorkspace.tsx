import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowLeft,
    Brush,
    Download,
    Eraser,
    ImagePlus,
    Layers,
    Loader2,
    Paintbrush,
    Redo2,
    Save,
    Scissors,
    Send,
    Sparkles,
    Trash2,
    Undo2,
    Upload,
    Wand2,
    X,
} from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { apiConfigManager } from '../../config';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import {
    flowImageResolutions,
    flowImageThinking,
    isFlowWebModel,
    type FlowImageSize,
    type FlowThinkingLevel,
} from '../../config/flowWebModels';
import type { FalToolCanvasSender } from '../../app/studioShell/StudioFalToolWorkspace';
import {
    conversationMediaModels,
    getChatAgentResolutionOptions,
} from '../../utils/chatAgentGenPrefs';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { loadHtmlImage } from '../imageExtract/imageExtractEngine';
import { probeFlowChannelConnection } from '../blueprintEditor/blueprintService';
import {
    BG_PRESETS,
    BRUSH_BLEND_OPTIONS,
    BRUSH_ORDER_OPTIONS,
    BRUSH_PRESETS,
    CANVAS_RATIO_PRESETS,
    DEFAULT_BRUSH_PARAMS,
    IMAGE_BRUSH_FLOW_RES_KEY,
    IMAGE_BRUSH_FLOW_THINKING_KEY,
    IMAGE_BRUSH_MODEL_KEY,
    STAMP_FINISH_OPTIONS,
    type BgPresetId,
    type BrushBlendMode,
    type BrushHistoryOp,
    type BrushOrderMode,
    type BrushParams,
    type BrushPresetId,
    type BrushStamp,
    type BrushToolMode,
    type CanvasBgConfig,
    type CanvasRatioPresetId,
    type CutoutToolMode,
    type StampEdgeFinish,
    type StampPlacement,
} from './imageBrushTypes';
import { createStarterStamps } from './imageBrushStarters';
import {
    applyStampEdgeFinish,
    compositeBrushCanvasToBlob,
    computeActivePlacements,
    extractBoxCutout,
    extractLassoCutout,
    findHitPlacementsAlongSegment,
    generatePlacementsAlongSegment,
    hasImageTransparency,
    renderBackgroundLayer,
    renderPaintLayer,
} from './imageBrushEngine';
import {
    generateDirectStampWithAi,
    generateStampVariantWithAi,
    saveBrushCanvasAsHistory,
    smartCutStampWithAi,
    type BrushAiChannelContext,
} from './imageBrushService';
import './imageBrush.css';

interface ImageBrushWorkspaceProps {
    host: HTMLElement | null;
    apiConfigs: ApiConfig[];
    nodes?: CanvasNode[];
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    generate?: (node: CanvasNode) => Promise<void>;
    runEditImage: EditImageRunner;
    history: HistoryItem[];
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[];
    onBack: () => void;
    onSendToCanvas?: FalToolCanvasSender;
}

function readStorage(key: string): string {
    try {
        return localStorage.getItem(key) || '';
    } catch {
        return '';
    }
}

function writeStorage(key: string, val: string): void {
    try {
        localStorage.setItem(key, val);
    } catch {
        /* ignore */
    }
}

function errorText(err: unknown): string {
    if (err instanceof Error) return err.message || '操作失败';
    return String(err || '操作失败');
}

function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片文件失败'));
        reader.readAsDataURL(file);
    });
}

export const ImageBrushWorkspace: React.FC<ImageBrushWorkspaceProps> = ({
    host,
    apiConfigs,
    nodes,
    setNodes,
    generate,
    runEditImage,
    setHistory,
    onBack,
    onSendToCanvas,
}) => {
    const { isDark, vars } = useStudioContentTheme();
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [navSlotReady, setNavSlotReady] = useState(false);

    // 模型与渠道（完全对齐 Flow / Fal / Soon / 全生图模型逻辑）
    const imageModels = useMemo(() => {
        const base = (apiConfigs || []).filter((c) => c.type === 'Image');
        return conversationMediaModels(base, 'image');
    }, [apiConfigs]);

    const [modelId, setModelId] = useState<string>(() => readStorage(IMAGE_BRUSH_MODEL_KEY));
    const activeModel = useMemo(() => {
        const found = imageModels.find((m) => m.id === modelId);
        return found || imageModels[0] || null;
    }, [imageModels, modelId]);
    const activeModelId = activeModel?.id || '';
    const isFlowActive = isFlowWebModel(activeModelId);

    const [flowResolution, setFlowResolution] = useState<FlowImageSize>(() => {
        const saved = readStorage(IMAGE_BRUSH_FLOW_RES_KEY);
        return (saved === '1K' || saved === '2K' || saved === '4K') ? saved : '1K';
    });
    const [flowThinking, setFlowThinking] = useState<FlowThinkingLevel>(() => {
        const saved = readStorage(IMAGE_BRUSH_FLOW_THINKING_KEY);
        return (saved === 'low' || saved === 'medium' || saved === 'high') ? saved : 'low';
    });
    const [imageResolution, setImageResolution] = useState<string>('1K');
    const [flowStatus, setFlowStatus] = useState<{ ready: boolean; label: string } | null>(null);

    const resolutionOptions = useMemo<NodeParamOption[]>(() => {
        const list = isFlowActive
            ? flowImageResolutions(activeModelId)
            : getChatAgentResolutionOptions(activeModelId);
        const raw = list.length > 0 ? list : ['1K', '2K'];
        return raw.map((r) => ({ value: r, label: r }));
    }, [activeModelId, isFlowActive]);

    const activeResolution = useMemo(() => {
        const cur = isFlowActive ? flowResolution : imageResolution;
        if (resolutionOptions.some((o) => o.value === cur)) return cur;
        return resolutionOptions[0]?.value || '1K';
    }, [flowResolution, imageResolution, isFlowActive, resolutionOptions]);

    const showFlowThinking = useMemo(() => flowImageThinking(activeModelId), [activeModelId]);

    const [platformGroup, setPlatformGroup] = useState<string>(PLATFORM_GROUP_AUTO);
    const showGatewayPicker = useMemo(
        () => !isFlowActive && Boolean(activeModel) && shouldShowGatewayKeyPicker(activeModel || undefined, apiConfigManager.getGlobalBaseUrl()),
        [isFlowActive, activeModel],
    );
    const activePlatformGroup = platformGroup && platformGroup !== PLATFORM_GROUP_AUTO ? platformGroup : undefined;

    // 临时纯文生图节点（用于非 Flow 渠道纯文生印章）
    const pendingTextGenRef = useRef<{
        nodeId: string;
        resolve: (url: string) => void;
        reject: (err: Error) => void;
    } | null>(null);

    useEffect(() => {
        const pending = pendingTextGenRef.current;
        if (!pending || !nodes) return;
        const node = nodes.find((n) => n.id === pending.nodeId);
        if (!node) return;
        const url = typeof node.content === 'string' && node.content ? node.content : '';
        if (!node.isGenerating && url) {
            pendingTextGenRef.current = null;
            setNodes?.((prev) => prev.filter((n) => n.id !== pending.nodeId));
            pending.resolve(url);
        } else if (!node.isGenerating && node.errorMsg) {
            pendingTextGenRef.current = null;
            setNodes?.((prev) => prev.filter((n) => n.id !== pending.nodeId));
            pending.reject(new Error(node.errorMsg));
        }
    }, [nodes, setNodes]);

    const runTextToImage = useCallback(async (
        prompt: string,
        ratio: string,
        resolution: string,
        config: ApiConfig,
        group?: string,
    ): Promise<string> => {
        if (!generate || !setNodes) {
            throw new Error('当前环境未提供文生图执行器，请切换到 Flow 渠道模型');
        }
        const nodeId = `brush-t2i-${crypto.randomUUID()}`;
        const tempNode: CanvasNode = {
            id: nodeId,
            type: 'gen-image',
            nodeName: '贴图笔刷 AI 印章',
            x: 0,
            y: 0,
            width: 320,
            height: 320,
            content: '',
            prompt,
            isGenerating: true,
            settings: {
                model: config.id,
                ratio,
                resolution: resolution || '1K',
                count: 1,
                platformGroup: group || undefined,
            },
        };
        return new Promise<string>((resolve, reject) => {
            pendingTextGenRef.current = { nodeId, resolve, reject };
            setNodes((prev) => [...prev, tempNode]);
            void generate(tempNode).catch((err) => {
                if (pendingTextGenRef.current?.nodeId === nodeId) {
                    pendingTextGenRef.current = null;
                    setNodes((prev) => prev.filter((n) => n.id !== nodeId));
                    reject(err instanceof Error ? err : new Error(String(err)));
                }
            });
        });
    }, [generate, setNodes]);

    useEffect(() => {
        setNavSlotReady(Boolean(document.getElementById('studio-tools-nav-slot')));
    }, [host]);

    useEffect(() => {
        if (!isFlowActive) return;
        try {
            setFlowStatus(probeFlowChannelConnection());
        } catch {
            setFlowStatus({ ready: false, label: '未检测' });
        }
    }, [isFlowActive]);

    // 印章库与选中状态
    const [stamps, setStamps] = useState<BrushStamp[]>(() => createStarterStamps());
    const [selectedStampIds, setSelectedStampIds] = useState<string[]>(() => ['starter-zinnia', 'starter-eucalyptus']);
    const [multiSelectMode, setMultiSelectMode] = useState<boolean>(true);
    const [showAiGenBar, setShowAiGenBar] = useState<boolean>(false);
    const [aiGenPrompt, setAiGenPrompt] = useState<string>('');

    // 画布与笔刷参数
    const [ratioId, setRatioId] = useState<CanvasRatioPresetId>('4:5');
    const ratioPreset = useMemo(
        () => CANVAS_RATIO_PRESETS.find((r) => r.id === ratioId) || CANVAS_RATIO_PRESETS[0],
        [ratioId],
    );
    const [bgConfig, setBgConfig] = useState<CanvasBgConfig>({
        preset: 'paper',
        customColor: '#f2ede3',
    });
    const [toolMode, setToolMode] = useState<BrushToolMode>('brush');
    const [activePreset, setActivePreset] = useState<BrushPresetId | null>('ribbon');
    const [params, setParams] = useState<BrushParams>(() => ({
        ...DEFAULT_BRUSH_PARAMS,
        ...BRUSH_PRESETS.ribbon.patch,
    }));

    // 历史操作栈（画笔 & 无损橡皮擦）
    const [historyOps, setHistoryOps] = useState<BrushHistoryOp[]>([]);
    const [historyCursor, setHistoryCursor] = useState<number>(0);

    // 实时绘制中的临时笔迹/擦除 ID
    const [liveStrokePlacements, setLiveStrokePlacements] = useState<StampPlacement[]>([]);
    const [liveErasedIds, setLiveErasedIds] = useState<Set<string>>(() => new Set());

    const activePlacements = useMemo(() => {
        const committed = computeActivePlacements(historyOps, historyCursor);
        const filtered = liveErasedIds.size > 0
            ? committed.filter((p) => !liveErasedIds.has(p.id))
            : committed;
        return liveStrokePlacements.length > 0 ? [...filtered, ...liveStrokePlacements] : filtered;
    }, [historyOps, historyCursor, liveStrokePlacements, liveErasedIds]);

    // 图像缓存 Map<stampId, HTMLImageElement>
    const stampImgMapRef = useRef<Map<string, HTMLImageElement>>(new Map());
    const [imgVersion, setImgVersion] = useState(0);
    const bgImgRef = useRef<HTMLImageElement | null>(null);

    useEffect(() => {
        let alive = true;
        Promise.all(
            stamps.map(async (s) => {
                const cached = stampImgMapRef.current.get(s.id);
                if (cached && cached.dataset.srcUrl === s.displayUrl) return;
                try {
                    const img = await loadHtmlImage(s.displayUrl);
                    img.dataset.srcUrl = s.displayUrl;
                    stampImgMapRef.current.set(s.id, img);
                } catch {
                    /* ignore */
                }
            }),
        ).then(() => {
            if (alive) setImgVersion((v) => v + 1);
        });
        return () => { alive = false; };
    }, [stamps]);

    useEffect(() => {
        if (bgConfig.preset === 'image' && bgConfig.imageUrl) {
            let alive = true;
            loadHtmlImage(bgConfig.imageUrl).then((img) => {
                if (!alive) return;
                bgImgRef.current = img;
                setImgVersion((v) => v + 1);
            }).catch(() => {
                bgImgRef.current = null;
            });
            return () => { alive = false; };
        }
        bgImgRef.current = null;
    }, [bgConfig.preset, bgConfig.imageUrl]);

    // 舞台尺寸自适应
    const stageRef = useRef<HTMLDivElement | null>(null);
    const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const paintCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const [displayBox, setDisplayBox] = useState<{ w: number; h: number }>({ w: 520, h: 650 });

    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const update = () => {
            const availW = Math.max(200, el.clientWidth - 128);
            const availH = Math.max(200, el.clientHeight - 72);
            const aspect = ratioPreset.width / ratioPreset.height;
            let w = availW;
            let h = w / aspect;
            if (h > availH) {
                h = availH;
                w = h * aspect;
            }
            setDisplayBox({ w: Math.round(w), h: Math.round(h) });
        };
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, [ratioPreset.width, ratioPreset.height]);

    // 渲染双层画布
    useEffect(() => {
        const bgCanvas = bgCanvasRef.current;
        if (bgCanvas) {
            const ctx = bgCanvas.getContext('2d');
            if (ctx) {
                renderBackgroundLayer(ctx, bgConfig, ratioPreset.width, ratioPreset.height, bgImgRef.current, false);
            }
        }
    }, [bgConfig, ratioPreset.width, ratioPreset.height, imgVersion]);

    useEffect(() => {
        const paintCanvas = paintCanvasRef.current;
        if (paintCanvas) {
            const ctx = paintCanvas.getContext('2d');
            if (ctx) {
                renderPaintLayer(ctx, activePlacements, stampImgMapRef.current, ratioPreset.width, ratioPreset.height);
            }
        }
    }, [activePlacements, ratioPreset.width, ratioPreset.height, imgVersion]);

    // 通知与忙状态
    const [busyText, setBusyText] = useState<string>('');
    const [notice, setNotice] = useState<string>('');
    const noticeTimerRef = useRef<number | null>(null);
    const showNotice = useCallback((msg: string) => {
        setNotice(msg);
        if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = window.setTimeout(() => setNotice(''), 3600);
    }, []);

    // 选中的有序印章列表
    const selectedStamps = useMemo(() => {
        const map = new Map(stamps.map((s) => [s.id, s]));
        const list = selectedStampIds.map((id) => map.get(id)).filter((x): x is BrushStamp => Boolean(x));
        return list.length > 0 ? list : (stamps[0] ? [stamps[0]] : []);
    }, [stamps, selectedStampIds]);

    const primaryStamp = selectedStamps[0] || null;

    // 指针绘制状态
    const [cursorPos, setCursorPos] = useState<{ x: number; y: number; inside: boolean }>({ x: 0, y: 0, inside: false });
    const strokeStateRef = useRef<{
        active: boolean;
        lastX: number;
        lastY: number;
        remainderDist: number;
        smoothAngle: number;
        hasSmoothAngle: boolean;
        cursor: number;
        lastStampIdx: number;
        placements: StampPlacement[];
        erasedIds: Set<string>;
    }>({
        active: false,
        lastX: 0,
        lastY: 0,
        remainderDist: 0,
        smoothAngle: 0,
        hasSmoothAngle: false,
        cursor: 0,
        lastStampIdx: -1,
        placements: [],
        erasedIds: new Set(),
    });

    const mapPointerToCanvas = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const cx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * ratioPreset.width;
        const cy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * ratioPreset.height;
        return { cx, cy, localX: e.clientX - rect.left, localY: e.clientY - rect.top };
    }, [ratioPreset.width, ratioPreset.height]);

    const pushHistoryOp = useCallback((op: BrushHistoryOp) => {
        setHistoryOps((prev) => {
            const sliced = prev.slice(0, historyCursor);
            const next = [...sliced, op];
            setHistoryCursor(next.length);
            return next;
        });
    }, [historyCursor]);

    const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0 || busyText) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const { cx, cy, localX, localY } = mapPointerToCanvas(e);
        setCursorPos({ x: localX, y: localY, inside: true });

        const st = strokeStateRef.current;
        st.active = true;
        st.lastX = cx;
        st.lastY = cy;
        st.remainderDist = 0;
        st.hasSmoothAngle = false;
        st.placements = [];
        st.erasedIds = new Set();

        if (toolMode === 'brush') {
            if (selectedStamps.length === 0) {
                showNotice('请先在左侧选择至少一枚印章。');
                st.active = false;
                return;
            }
            const res = generatePlacementsAlongSegment({
                x0: cx,
                y0: cy,
                x1: cx,
                y1: cy,
                isStartDot: true,
                remainderDist: 0,
                smoothAngle: st.smoothAngle,
                hasSmoothAngle: st.hasSmoothAngle,
                cursor: st.cursor,
                lastStampIdx: st.lastStampIdx,
                stamps: selectedStamps,
                params,
            });
            st.cursor = res.cursor;
            st.lastStampIdx = res.lastStampIdx;
            st.placements = [...res.placements];
            setLiveStrokePlacements([...st.placements]);
        } else {
            const committed = computeActivePlacements(historyOps, historyCursor);
            const hits = findHitPlacementsAlongSegment(cx, cy, cx, cy, params.size * 0.4, committed, st.erasedIds);
            if (hits.length > 0) {
                hits.forEach((id) => st.erasedIds.add(id));
                setLiveErasedIds(new Set(st.erasedIds));
            }
        }
    };

    const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const { cx, cy, localX, localY } = mapPointerToCanvas(e);
        setCursorPos({ x: localX, y: localY, inside: true });

        const st = strokeStateRef.current;
        if (!st.active) return;

        if (toolMode === 'brush') {
            const res = generatePlacementsAlongSegment({
                x0: st.lastX,
                y0: st.lastY,
                x1: cx,
                y1: cy,
                remainderDist: st.remainderDist,
                smoothAngle: st.smoothAngle,
                hasSmoothAngle: st.hasSmoothAngle,
                cursor: st.cursor,
                lastStampIdx: st.lastStampIdx,
                stamps: selectedStamps,
                params,
            });
            st.lastX = cx;
            st.lastY = cy;
            st.remainderDist = res.remainderDist;
            st.smoothAngle = res.smoothAngle;
            st.hasSmoothAngle = res.hasSmoothAngle;
            st.cursor = res.cursor;
            st.lastStampIdx = res.lastStampIdx;
            if (res.placements.length > 0) {
                st.placements.push(...res.placements);
                setLiveStrokePlacements([...st.placements]);
            }
        } else {
            const committed = computeActivePlacements(historyOps, historyCursor);
            const hits = findHitPlacementsAlongSegment(
                st.lastX,
                st.lastY,
                cx,
                cy,
                params.size * 0.4,
                committed,
                st.erasedIds,
            );
            st.lastX = cx;
            st.lastY = cy;
            if (hits.length > 0) {
                hits.forEach((id) => st.erasedIds.add(id));
                setLiveErasedIds(new Set(st.erasedIds));
            }
        }
    };

    const finishStroke = () => {
        const st = strokeStateRef.current;
        if (!st.active) return;
        st.active = false;
        if (toolMode === 'brush') {
            if (st.placements.length > 0) {
                pushHistoryOp({ kind: 'paint', placements: [...st.placements] });
            }
            st.placements = [];
            setLiveStrokePlacements([]);
        } else {
            if (st.erasedIds.size > 0) {
                pushHistoryOp({ kind: 'remove-stamps', removedIds: Array.from(st.erasedIds) });
            }
            st.erasedIds = new Set();
            setLiveErasedIds(new Set());
        }
    };

    // 撤销 / 重做 / 清空
    const canUndo = historyCursor > 0;
    const canRedo = historyCursor < historyOps.length;
    const handleUndo = useCallback(() => {
        setHistoryCursor((c) => Math.max(0, c - 1));
    }, []);
    const handleRedo = useCallback(() => {
        setHistoryCursor((c) => Math.min(historyOps.length, c + 1));
    }, [historyOps.length]);
    const handleClearCanvas = () => {
        const currentIds = activePlacements.map((p) => p.id);
        if (currentIds.length === 0) return;
        pushHistoryOp({ kind: 'remove-stamps', removedIds: currentIds });
        showNotice('已清空当前画布（支持 Ctrl+Z 撤销）。');
    };

    // 快捷键支持：B 画笔 / E 橡皮擦 / [ ] 缩放大小 / Ctrl+Z 撤销 / Ctrl+Shift+Z 重做
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                if (e.shiftKey) handleRedo();
                else handleUndo();
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                e.preventDefault();
                handleRedo();
                return;
            }
            if (e.key.toLowerCase() === 'b') setToolMode('brush');
            else if (e.key.toLowerCase() === 'e') setToolMode('eraser');
            else if (e.key === '[') setParams((p) => ({ ...p, size: Math.max(24, p.size - 16) }));
            else if (e.key === ']') setParams((p) => ({ ...p, size: Math.min(1000, p.size + 16) }));
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [handleUndo, handleRedo]);

    // 构造 AI 渠道上下文
    const buildAiCtx = useCallback((): BrushAiChannelContext => {
        if (!activeModel) throw new Error('请先在顶部选择一个可用的生图模型');
        return {
            imageConfig: activeModel,
            resolution: activeResolution,
            platformGroup: activePlatformGroup,
            flowResolution: (isFlowActive ? activeResolution : flowResolution) as FlowImageSize,
            flowThinking,
            runEditImage,
            runTextToImage,
            onStage: (stage) => setBusyText(stage),
        };
    }, [
        activeModel,
        activeResolution,
        activePlatformGroup,
        isFlowActive,
        flowResolution,
        flowThinking,
        runEditImage,
        runTextToImage,
    ]);

    // 新增印章并选中
    const appendNewStamp = useCallback((stamp: BrushStamp, replaceSelection = false) => {
        setStamps((prev) => [stamp, ...prev]);
        setSelectedStampIds((prev) => (replaceSelection ? [stamp.id] : [stamp.id, ...prev.slice(0, 5)]));
    }, []);

    // 切换选中印章的边缘质感（Clean / Torn / Sticker）
    const activeFinish: StampEdgeFinish = primaryStamp?.finish || 'clean';
    const handleChangeFinish = async (finish: StampEdgeFinish) => {
        if (selectedStamps.length === 0 || busyText) return;
        setBusyText(`正在生成「${STAMP_FINISH_OPTIONS.find((o) => o.value === finish)?.shortLabel}」边缘质感…`);
        try {
            const targetIds = new Set(selectedStamps.map((s) => s.id));
            const updates = new Map<string, { url: string; width: number; height: number }>();
            for (const st of selectedStamps) {
                const res = await applyStampEdgeFinish(st.baseUrl, finish);
                updates.set(st.id, res);
            }
            setStamps((prev) => prev.map((s) => {
                if (!targetIds.has(s.id)) return s;
                const u = updates.get(s.id);
                if (!u) return s;
                return { ...s, finish, displayUrl: u.url, width: u.width, height: u.height };
            }));
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // AI 生成同风格变体
    const handleGenerateVariant = async (targetStamp: BrushStamp) => {
        if (busyText) return;
        setBusyText(`正在生成「${targetStamp.name}」同风格变体…`);
        try {
            const ctx = buildAiCtx();
            const raw = await generateStampVariantWithAi({
                stampBaseUrl: targetStamp.baseUrl,
                stampName: targetStamp.name,
                ctx,
            });
            const styled = await applyStampEdgeFinish(raw.url, targetStamp.finish);
            const next: BrushStamp = {
                id: `stamp-${crypto.randomUUID()}`,
                name: `${targetStamp.name}·变体`,
                baseUrl: raw.url,
                displayUrl: styled.url,
                finish: targetStamp.finish,
                width: styled.width,
                height: styled.height,
                source: 'ai-variant',
                createdAt: Date.now(),
            };
            appendNewStamp(next, false);
            showNotice(`已添加「${next.name}」，可直接参与多印章轮换绘制。`);
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // AI 文生印章
    const handleDirectAiGen = async () => {
        const desc = aiGenPrompt.trim();
        if (!desc || busyText) return;
        setBusyText('正在 AI 生成透明底贴纸印章…');
        try {
            const ctx = buildAiCtx();
            const raw = await generateDirectStampWithAi({ description: desc, ctx });
            const next: BrushStamp = {
                id: `stamp-${crypto.randomUUID()}`,
                name: desc.slice(0, 10),
                baseUrl: raw.url,
                displayUrl: raw.url,
                finish: 'clean',
                width: raw.width,
                height: raw.height,
                source: 'ai-gen',
                prompt: desc,
                createdAt: Date.now(),
            };
            appendNewStamp(next, true);
            setAiGenPrompt('');
            setShowAiGenBar(false);
            showNotice(`透明印章「${next.name}」已加入印章库。`);
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // 智能抠图弹窗状态
    const [cutoutOpen, setCutoutOpen] = useState(false);
    const [cutoutSourceUrl, setCutoutSourceUrl] = useState<string>('');
    const [cutoutSourceName, setCutoutSourceName] = useState<string>('抠图印章');
    const [cutoutTool, setCutoutTool] = useState<CutoutToolMode>('smart-whole');
    const [cutoutBrushSize, setCutoutBrushSize] = useState<number>(36);
    const [cutoutExtracted, setCutoutExtracted] = useState<BrushStamp[]>([]);
    const cutoutCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const cutoutImgRef = useRef<HTMLImageElement | null>(null);
    const cutoutMaskHasStrokeRef = useRef(false);
    const cutoutDrawRef = useRef<{
        active: boolean;
        points: Array<{ x: number; y: number }>;
        boxStart?: { x: number; y: number };
        boxEnd?: { x: number; y: number };
    }>({ active: false, points: [] });

    const clearCutoutOverlay = useCallback(() => {
        const c = cutoutCanvasRef.current;
        if (c) {
            const ctx = c.getContext('2d');
            ctx?.clearRect(0, 0, c.width, c.height);
        }
        cutoutMaskHasStrokeRef.current = false;
        cutoutDrawRef.current = { active: false, points: [] };
    }, []);

    // 导入图片：自动检测透明底 -> 有透明直接入库，不透明打开抠图弹窗
    const stampFileInputRef = useRef<HTMLInputElement | null>(null);
    const cutoutFileInputRef = useRef<HTMLInputElement | null>(null);
    const bgFileInputRef = useRef<HTMLInputElement | null>(null);

    const handleImportStampFile = async (file: File, forceCutout = false) => {
        try {
            const dataUrl = await readFileAsDataUrl(file);
            const name = file.name.replace(/\.[^.]+$/, '').slice(0, 14) || '导入印章';
            if (!forceCutout) {
                const check = await hasImageTransparency(dataUrl);
                if (check.hasAlpha) {
                    const next: BrushStamp = {
                        id: `stamp-${crypto.randomUUID()}`,
                        name,
                        baseUrl: dataUrl,
                        displayUrl: dataUrl,
                        finish: 'clean',
                        width: check.width,
                        height: check.height,
                        source: 'upload',
                        createdAt: Date.now(),
                    };
                    appendNewStamp(next, true);
                    showNotice(`检测到透明通道，已直接将「${name}」添加为印章。`);
                    return;
                }
            }
            setCutoutSourceUrl(dataUrl);
            setCutoutSourceName(name);
            setCutoutExtracted([]);
            setCutoutOpen(true);
            setTimeout(() => clearCutoutOverlay(), 30);
        } catch (err) {
            showNotice(errorText(err));
        }
    };

    const handleCutoutPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const c = cutoutCanvasRef.current;
        if (!c) return;
        c.setPointerCapture(e.pointerId);
        const rect = c.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
        const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
        const px = nx * c.width;
        const py = ny * c.height;

        if (cutoutTool === 'smart-whole' || cutoutTool === 'smart-part') {
            cutoutDrawRef.current = { active: true, points: [{ x: px, y: py }] };
            cutoutMaskHasStrokeRef.current = true;
            const ctx = c.getContext('2d');
            if (ctx) {
                ctx.fillStyle = 'rgba(255, 42, 164, 0.55)';
                ctx.beginPath();
                ctx.arc(px, py, cutoutBrushSize * 0.5, 0, Math.PI * 2);
                ctx.fill();
            }
        } else if (cutoutTool === 'lasso') {
            clearCutoutOverlay();
            cutoutDrawRef.current = { active: true, points: [{ x: nx, y: ny }] };
        } else if (cutoutTool === 'box') {
            clearCutoutOverlay();
            cutoutDrawRef.current = { active: true, points: [], boxStart: { x: nx, y: ny }, boxEnd: { x: nx, y: ny } };
        }
    };

    const handleCutoutPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const st = cutoutDrawRef.current;
        const c = cutoutCanvasRef.current;
        if (!st.active || !c) return;
        const rect = c.getBoundingClientRect();
        const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
        const ctx = c.getContext('2d');
        if (!ctx) return;

        if (cutoutTool === 'smart-whole' || cutoutTool === 'smart-part') {
            const px = nx * c.width;
            const py = ny * c.height;
            const prev = st.points[st.points.length - 1] || { x: px, y: py };
            ctx.strokeStyle = 'rgba(255, 42, 164, 0.55)';
            ctx.lineWidth = cutoutBrushSize;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(prev.x, prev.y);
            ctx.lineTo(px, py);
            ctx.stroke();
            st.points.push({ x: px, y: py });
        } else if (cutoutTool === 'lasso') {
            st.points.push({ x: nx, y: ny });
            ctx.clearRect(0, 0, c.width, c.height);
            ctx.strokeStyle = '#ff2aa4';
            ctx.fillStyle = 'rgba(255, 42, 164, 0.18)';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            st.points.forEach((pt, idx) => {
                const x = pt.x * c.width;
                const y = pt.y * c.height;
                if (idx === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            });
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (cutoutTool === 'box' && st.boxStart) {
            st.boxEnd = { x: nx, y: ny };
            ctx.clearRect(0, 0, c.width, c.height);
            const x = Math.min(st.boxStart.x, nx) * c.width;
            const y = Math.min(st.boxStart.y, ny) * c.height;
            const w = Math.abs(nx - st.boxStart.x) * c.width;
            const h = Math.abs(ny - st.boxStart.y) * c.height;
            ctx.fillStyle = 'rgba(255, 42, 164, 0.18)';
            ctx.strokeStyle = '#ff2aa4';
            ctx.lineWidth = 2.5;
            ctx.fillRect(x, y, w, h);
            ctx.strokeRect(x, y, w, h);
        }
    };

    const handleCutoutPointerUp = () => {
        cutoutDrawRef.current.active = false;
    };

    const handleExecuteCutout = async () => {
        if (!cutoutSourceUrl || busyText) return;
        const c = cutoutCanvasRef.current;
        try {
            if (cutoutTool === 'lasso') {
                const pts = cutoutDrawRef.current.points;
                if (pts.length < 3) {
                    showNotice('请先在图片上画出套索闭合选区。');
                    return;
                }
                setBusyText('正在执行本地套索抠图…');
                const out = await extractLassoCutout(cutoutSourceUrl, pts);
                const next: BrushStamp = {
                    id: `stamp-${crypto.randomUUID()}`,
                    name: `${cutoutSourceName}·套索`,
                    baseUrl: out.url,
                    displayUrl: out.url,
                    finish: 'clean',
                    width: out.width,
                    height: out.height,
                    source: 'cutout',
                    createdAt: Date.now(),
                };
                appendNewStamp(next, false);
                setCutoutExtracted((prev) => [next, ...prev]);
                clearCutoutOverlay();
                showNotice('套索抠图完成，已加入印章库。');
                return;
            }
            if (cutoutTool === 'box') {
                const s = cutoutDrawRef.current.boxStart;
                const e = cutoutDrawRef.current.boxEnd;
                if (!s || !e || Math.abs(e.x - s.x) < 0.02 || Math.abs(e.y - s.y) < 0.02) {
                    showNotice('请先在图片上框选目标区域。');
                    return;
                }
                setBusyText('正在执行本地框选截取…');
                const out = await extractBoxCutout(cutoutSourceUrl, {
                    x: Math.min(s.x, e.x),
                    y: Math.min(s.y, e.y),
                    w: Math.abs(e.x - s.x),
                    h: Math.abs(e.y - s.y),
                });
                const next: BrushStamp = {
                    id: `stamp-${crypto.randomUUID()}`,
                    name: `${cutoutSourceName}·框选`,
                    baseUrl: out.url,
                    displayUrl: out.url,
                    finish: 'clean',
                    width: out.width,
                    height: out.height,
                    source: 'cutout',
                    createdAt: Date.now(),
                };
                appendNewStamp(next, false);
                setCutoutExtracted((prev) => [next, ...prev]);
                clearCutoutOverlay();
                showNotice('框选印章完成，已加入印章库。');
                return;
            }

            // AI Smart Cut（整物 / 局部）
            if (!cutoutMaskHasStrokeRef.current || !c) {
                showNotice('请先用洋红画笔在想要提取的物体上涂抹几笔。');
                return;
            }
            setBusyText('正在合成洋红标记图并调用 AI 智能抠图…');
            const img = await loadHtmlImage(cutoutSourceUrl);
            const mergeCanvas = document.createElement('canvas');
            mergeCanvas.width = img.naturalWidth || img.width || 1;
            mergeCanvas.height = img.naturalHeight || img.height || 1;
            const mctx = mergeCanvas.getContext('2d');
            if (mctx) {
                mctx.drawImage(img, 0, 0, mergeCanvas.width, mergeCanvas.height);
                mctx.drawImage(c, 0, 0, mergeCanvas.width, mergeCanvas.height);
            }
            const markedUrl = mergeCanvas.toDataURL('image/png');
            const ctx = buildAiCtx();
            const out = await smartCutStampWithAi({
                originalUrl: cutoutSourceUrl,
                markedOverlayUrl: markedUrl,
                mode: cutoutTool === 'smart-part' ? 'part' : 'whole',
                ctx,
            });
            const next: BrushStamp = {
                id: `stamp-${crypto.randomUUID()}`,
                name: `${cutoutSourceName}·抠图`,
                baseUrl: out.url,
                displayUrl: out.url,
                finish: 'clean',
                width: out.width,
                height: out.height,
                source: 'cutout',
                createdAt: Date.now(),
            };
            appendNewStamp(next, false);
            setCutoutExtracted((prev) => [next, ...prev]);
            clearCutoutOverlay();
            showNotice('AI 智能抠图完成，已加入印章库。');
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    const handleUseWholeCutoutImage = async () => {
        if (!cutoutSourceUrl) return;
        try {
            const img = await loadHtmlImage(cutoutSourceUrl);
            const next: BrushStamp = {
                id: `stamp-${crypto.randomUUID()}`,
                name: cutoutSourceName,
                baseUrl: cutoutSourceUrl,
                displayUrl: cutoutSourceUrl,
                finish: 'clean',
                width: img.naturalWidth || img.width || 256,
                height: img.naturalHeight || img.height || 256,
                source: 'upload',
                createdAt: Date.now(),
            };
            appendNewStamp(next, true);
            setCutoutOpen(false);
            showNotice(`已将整图「${cutoutSourceName}」添加为印章。`);
        } catch (err) {
            showNotice(errorText(err));
        }
    };

    // 导出 PNG / 导出透明涂绘层 / 保存历史 / 发到画布
    const handleExportPng = async (paintOnly: boolean) => {
        if (busyText) return;
        setBusyText(paintOnly ? '正在导出透明涂绘层 PNG…' : '正在合成导出完整 PNG…');
        try {
            const blob = await compositeBrushCanvasToBlob({
                width: ratioPreset.width,
                height: ratioPreset.height,
                bg: bgConfig,
                bgImage: bgImgRef.current,
                placements: activePlacements,
                imageMap: stampImgMapRef.current,
                paintOnly,
            });
            const filename = `${paintOnly ? '贴图笔刷-透明层' : '贴图笔刷'}-${Date.now()}.png`;
            const res = await downloadBlobToUserFolder(blob, filename, 'image');
            showNotice(res.ok ? res.hint : res.error || 'PNG 导出完成。');
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    const handleSaveHistory = async (sendToCanvas = false) => {
        if (busyText) return;
        setBusyText(sendToCanvas ? '正在发送到主画布…' : '正在保存到历史记录…');
        try {
            const blob = await compositeBrushCanvasToBlob({
                width: ratioPreset.width,
                height: ratioPreset.height,
                bg: bgConfig,
                bgImage: bgImgRef.current,
                placements: activePlacements,
                imageMap: stampImgMapRef.current,
                paintOnly: false,
            });
            const title = primaryStamp?.name || '拼贴作品';
            const item = await saveBrushCanvasAsHistory(blob, title);
            setHistory((prev) => [item, ...prev]);
            if (sendToCanvas && onSendToCanvas) {
                await onSendToCanvas([item]);
                showNotice('已将贴图笔刷作品发送到主画布。');
            } else {
                showNotice('已保存到历史记录。');
            }
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    const handleSelectStamp = (stampId: string, e: React.MouseEvent) => {
        if (multiSelectMode || e.ctrlKey || e.metaKey) {
            setSelectedStampIds((prev) => {
                if (prev.includes(stampId)) {
                    return prev.length > 1 ? prev.filter((id) => id !== stampId) : prev;
                }
                return [...prev, stampId];
            });
        } else {
            setSelectedStampIds([stampId]);
        }
    };

    const handleDeleteStamp = (stampId: string, e: React.MouseEvent) => {
        e.stopPropagation();
        setStamps((prev) => {
            if (prev.length <= 1) return prev;
            const next = prev.filter((s) => s.id !== stampId);
            setSelectedStampIds((sel) => {
                const filtered = sel.filter((id) => id !== stampId);
                return filtered.length > 0 ? filtered : (next[0] ? [next[0].id] : []);
            });
            return next;
        });
    };

    // 单行顶栏（注入到 #studio-tools-nav-slot）
    const navSlot = navSlotReady ? document.getElementById('studio-tools-nav-slot') : null;
    const topBarContent = (
        <div className={`ib-nav-bar${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            <div className="ib-nav-group">
                <button type="button" className="ib-btn" onClick={onBack}>
                    <ArrowLeft size={14} />
                    工具列表
                </button>
            </div>
            <div className="ib-nav-group">
                <div className="ib-pill" title="AI 抠图 / 生成变体 / 文生印章使用的生图模型（支持 Flow 渠道）">
                    <span className="ib-pill-label">AI 模型</span>
                    <ChatModelDropdown
                        scopeId="studio-image-brush"
                        dropdownType="nav-model"
                        value={activeModelId}
                        models={imageModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(id) => {
                            setModelId(id);
                            writeStorage(IMAGE_BRUSH_MODEL_KEY, id);
                        }}
                        showChannelBar
                        channelKind="gen"
                        logoKind="image"
                        menuPlacement="below"
                        buttonVariant="transparent"
                        className="ib-model-dd"
                    />
                    <NodeParamDropdown
                        scopeId="studio-image-brush"
                        dropdownType="nav-res"
                        value={activeResolution}
                        options={resolutionOptions}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        menuPlacement="below"
                        menuZIndex={90}
                        className="ib-dd"
                        onSelect={(v) => {
                            if (isFlowActive) {
                                setFlowResolution(v as FlowImageSize);
                                writeStorage(IMAGE_BRUSH_FLOW_RES_KEY, v);
                            } else {
                                setImageResolution(v);
                            }
                        }}
                    />
                    {isFlowActive ? (
                        <>
                            {showFlowThinking ? (
                                <NodeParamDropdown
                                    scopeId="studio-image-brush"
                                    dropdownType="nav-flow-thinking"
                                    value={flowThinking}
                                    options={[
                                        { value: 'low', label: '思考:低' },
                                        { value: 'medium', label: '思考:中' },
                                        { value: 'high', label: '思考:高' },
                                    ]}
                                    translateLabels={false}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    menuPlacement="below"
                                    menuZIndex={90}
                                    className="ib-dd"
                                    onSelect={(v) => {
                                        const lv = v as FlowThinkingLevel;
                                        setFlowThinking(lv);
                                        writeStorage(IMAGE_BRUSH_FLOW_THINKING_KEY, lv);
                                    }}
                                />
                            ) : null}
                            <span
                                className={`ib-flow-dot${flowStatus?.ready ? ' is-ok' : ' is-warn'}`}
                                title={flowStatus?.label || 'Flow 渠道状态'}
                            />
                        </>
                    ) : showGatewayPicker && activeModel ? (
                        <PlatformGroupPicker
                            platformGroup={platformGroup || PLATFORM_GROUP_AUTO}
                            modelId={activeModelId}
                            modelConfigId={activeModelId}
                            modelName={activeModel.modelName || activeModelId}
                            isDark={isDark}
                            compact
                            buttonVariant="bare"
                            menuPlacement="below"
                            showModelKeyOption
                            persistModelSettings={false}
                            onGroupChange={(g) => setPlatformGroup(g)}
                        />
                    ) : null}
                </div>
            </div>
            <div className="ib-nav-group">
                <button type="button" className="ib-btn" disabled={Boolean(busyText)} onClick={() => handleExportPng(true)} title="仅导出顶层透明贴纸涂绘层（不含背景）">
                    <Layers size={13} />
                    导出透明层
                </button>
                <button type="button" className="ib-btn" disabled={Boolean(busyText)} onClick={() => handleExportPng(false)}>
                    <Download size={13} />
                    导出 PNG
                </button>
                {onSendToCanvas ? (
                    <button type="button" className="ib-btn ib-btn-primary" disabled={Boolean(busyText)} onClick={() => handleSaveHistory(true)}>
                        <Send size={13} />
                        发到画布
                    </button>
                ) : null}
            </div>
        </div>
    );

    const cursorScale = displayBox.w / Math.max(1, ratioPreset.width);
    const cursorDiameterPx = Math.max(14, params.size * cursorScale);

    if (!host) return null;

    return createPortal(
        <div className={`ib-root${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            {navSlot ? createPortal(topBarContent, navSlot) : null}

            {/* 隐藏文件上传控件 */}
            <input
                ref={stampFileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) handleImportStampFile(file, false);
                }}
            />
            <input
                ref={cutoutFileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) handleImportStampFile(file, true);
                }}
            />
            <input
                ref={bgFileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                        const url = await readFileAsDataUrl(file);
                        setBgConfig((prev) => ({ ...prev, preset: 'image', imageUrl: url }));
                    } catch (err) {
                        showNotice(errorText(err));
                    }
                }}
            />

            {busyText || notice ? (
                <div className="ib-toast">
                    {busyText ? <Loader2 size={13} className="animate-spin" /> : null}
                    <span>{busyText || notice}</span>
                    {!busyText && notice ? (
                        <button
                            type="button"
                            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', display: 'inline-flex' }}
                            onClick={() => setNotice('')}
                        >
                            <X size={12} />
                        </button>
                    ) : null}
                </div>
            ) : null}

            <div className="ib-body">
                {/* 左栏：印章库 */}
                <aside className="ib-pane">
                    <div className="ib-pane-header">
                        <div>
                            <div className="ib-pane-title">印章库（{stamps.length}）</div>
                            <div className="ib-pane-sub">已选 {selectedStamps.length} 枚参与笔刷轮换</div>
                        </div>
                        <button
                            type="button"
                            className={`ib-seg-btn${multiSelectMode ? ' is-active' : ''}`}
                            style={{ padding: '0 8px', height: 24 }}
                            onClick={() => setMultiSelectMode((v) => !v)}
                            title="开启后点击可多选印章组成混合笔刷"
                        >
                            多选
                        </button>
                    </div>

                    <div className="ib-stamp-actions">
                        <button type="button" className="ib-action-chip" onClick={() => stampFileInputRef.current?.click()}>
                            <Upload size={12} />
                            导入
                        </button>
                        <button type="button" className="ib-action-chip" onClick={() => cutoutFileInputRef.current?.click()}>
                            <Scissors size={12} />
                            抠图
                        </button>
                        <button
                            type="button"
                            className={`ib-action-chip${showAiGenBar ? ' is-active' : ''}`}
                            onClick={() => setShowAiGenBar((v) => !v)}
                        >
                            <Sparkles size={12} />
                            AI 生成
                        </button>
                    </div>

                    {showAiGenBar ? (
                        <div className="ib-ai-gen-box">
                            <input
                                type="text"
                                className="ib-input"
                                placeholder="描述想生成的透明贴纸，如：水彩蓝绣球花…"
                                value={aiGenPrompt}
                                onChange={(e) => setAiGenPrompt(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleDirectAiGen();
                                }}
                            />
                            <button
                                type="button"
                                className="ib-btn ib-btn-primary"
                                style={{ width: '100%' }}
                                disabled={Boolean(busyText) || !aiGenPrompt.trim()}
                                onClick={handleDirectAiGen}
                            >
                                <Sparkles size={12} />
                                生成透明印章
                            </button>
                        </div>
                    ) : null}

                    <div className="ib-pane-scroll">
                        <div className="ib-stamp-grid">
                            {stamps.map((stamp) => {
                                const orderIdx = selectedStampIds.indexOf(stamp.id);
                                const isSel = orderIdx >= 0;
                                const finishShort = STAMP_FINISH_OPTIONS.find((f) => f.value === stamp.finish)?.shortLabel || '无边';
                                return (
                                    <div
                                        key={stamp.id}
                                        className={`ib-stamp-card${isSel ? ' is-selected' : ''}`}
                                        title={stamp.name}
                                        onClick={(e) => handleSelectStamp(stamp.id, e)}
                                    >
                                        <img src={stamp.displayUrl} alt={stamp.name} />
                                        {isSel ? <span className="ib-stamp-order">{orderIdx + 1}</span> : null}
                                        <span className="ib-stamp-finish-tag">{finishShort}</span>
                                        <div className="ib-stamp-hover-bar">
                                            <button
                                                type="button"
                                                className="ib-mini-icon-btn"
                                                title="AI 生成同风格变体"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleGenerateVariant(stamp);
                                                }}
                                            >
                                                <Wand2 size={11} />
                                            </button>
                                            {stamps.length > 1 ? (
                                                <button
                                                    type="button"
                                                    className="ib-mini-icon-btn"
                                                    title="删除印章"
                                                    onClick={(e) => handleDeleteStamp(stamp.id, e)}
                                                >
                                                    <Trash2 size={11} />
                                                </button>
                                            ) : null}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    <div className="ib-pane-footer">
                        <div className="ib-field-row">
                            <span className="ib-field-label">边缘质感</span>
                            <div className="ib-dd-box">
                                <NodeParamDropdown
                                    scopeId="studio-image-brush"
                                    dropdownType="stamp-finish"
                                    value={activeFinish}
                                    options={STAMP_FINISH_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                                    translateLabels={false}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    menuPlacement="above"
                                    menuZIndex={80}
                                    className="ib-dd"
                                    onSelect={(v) => handleChangeFinish(v as StampEdgeFinish)}
                                />
                            </div>
                        </div>
                        <div className="ib-field-row">
                            <span className="ib-field-label">多印章顺序</span>
                            <div className="ib-dd-box">
                                <NodeParamDropdown
                                    scopeId="studio-image-brush"
                                    dropdownType="brush-order"
                                    value={params.order}
                                    options={BRUSH_ORDER_OPTIONS}
                                    translateLabels={false}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    menuPlacement="above"
                                    menuZIndex={80}
                                    className="ib-dd"
                                    onSelect={(v) => setParams((p) => ({ ...p, order: v as BrushOrderMode }))}
                                />
                            </div>
                        </div>
                        <button
                            type="button"
                            className="ib-btn"
                            style={{ width: '100%' }}
                            disabled={Boolean(busyText) || !primaryStamp}
                            onClick={() => primaryStamp && handleGenerateVariant(primaryStamp)}
                        >
                            <Wand2 size={12} />
                            为「{primaryStamp?.name || '当前印章'}」生成变体
                        </button>
                    </div>
                </aside>

                {/* 中央画布舞台 */}
                <main className="ib-stage" ref={stageRef}>
                    <div className="ib-tool-rail">
                        <button
                            type="button"
                            className={`ib-rail-btn${toolMode === 'brush' ? ' is-active' : ''}`}
                            title="贴图画笔 (B)"
                            onClick={() => setToolMode('brush')}
                        >
                            <Paintbrush size={16} />
                        </button>
                        <button
                            type="button"
                            className={`ib-rail-btn${toolMode === 'eraser' ? ' is-active' : ''}`}
                            title="印章橡皮擦（整枚无损擦除，E）"
                            onClick={() => setToolMode('eraser')}
                        >
                            <Eraser size={16} />
                        </button>
                        <button
                            type="button"
                            className="ib-rail-btn"
                            title="清空画布"
                            onClick={handleClearCanvas}
                        >
                            <Trash2 size={15} />
                        </button>
                    </div>

                    <div
                        className="ib-canvas-shell"
                        style={{ width: displayBox.w, height: displayBox.h }}
                        onPointerDown={handleCanvasPointerDown}
                        onPointerMove={handleCanvasPointerMove}
                        onPointerUp={finishStroke}
                        onPointerCancel={finishStroke}
                        onPointerLeave={() => {
                            setCursorPos((p) => ({ ...p, inside: false }));
                        }}
                    >
                        <canvas
                            ref={bgCanvasRef}
                            width={ratioPreset.width}
                            height={ratioPreset.height}
                        />
                        <canvas
                            ref={paintCanvasRef}
                            width={ratioPreset.width}
                            height={ratioPreset.height}
                        />
                        {cursorPos.inside ? (
                            <div
                                className="ib-cursor-ghost"
                                style={{
                                    left: cursorPos.x,
                                    top: cursorPos.y,
                                    width: cursorDiameterPx,
                                    height: cursorDiameterPx,
                                }}
                            >
                                {toolMode === 'brush' && primaryStamp ? (
                                    <img
                                        src={primaryStamp.displayUrl}
                                        alt=""
                                        style={{
                                            position: 'absolute',
                                            maxWidth: '100%',
                                            maxHeight: '100%',
                                            opacity: 0.45,
                                            transform: `rotate(${params.angle}deg)`,
                                            pointerEvents: 'none',
                                        }}
                                    />
                                ) : null}
                                <div className={`ib-cursor-ring${toolMode === 'eraser' ? ' is-eraser' : ''}`} />
                            </div>
                        ) : null}
                    </div>

                    <div className="ib-stage-footer">
                        <span>{toolMode === 'brush' ? '贴图画笔' : '印章橡皮擦'}</span>
                        <span>·</span>
                        <span>已落章 {activePlacements.length} 枚</span>
                        <span>·</span>
                        <span>B 画笔 / E 橡皮 / [ ] 缩放 / Ctrl+Z 撤销</span>
                    </div>
                </main>

                {/* 右栏：画布与笔刷检视器 */}
                <aside className="ib-pane ib-pane-right">
                    <div className="ib-pane-header">
                        <span className="ib-pane-title">画布与笔刷</span>
                        <div style={{ display: 'flex', gap: 4 }}>
                            <button type="button" className="ib-btn" style={{ height: 26, padding: '0 8px' }} disabled={!canUndo} onClick={handleUndo} title="撤销 (Ctrl+Z)">
                                <Undo2 size={12} />
                            </button>
                            <button type="button" className="ib-btn" style={{ height: 26, padding: '0 8px' }} disabled={!canRedo} onClick={handleRedo} title="重做 (Ctrl+Shift+Z)">
                                <Redo2 size={12} />
                            </button>
                            <button type="button" className="ib-btn" style={{ height: 26, padding: '0 8px' }} disabled={Boolean(busyText)} onClick={() => handleSaveHistory(false)} title="保存到历史记录">
                                <Save size={12} />
                            </button>
                        </div>
                    </div>

                    <div className="ib-pane-scroll">
                        {/* 画布比例与底色 */}
                        <div className="ib-section">
                            <div className="ib-section-title">画布比例与底色</div>
                            <div className="ib-ratio-grid">
                                {CANVAS_RATIO_PRESETS.map((r) => (
                                    <button
                                        key={r.id}
                                        type="button"
                                        className={`ib-seg-btn${ratioId === r.id ? ' is-active' : ''}`}
                                        onClick={() => setRatioId(r.id)}
                                    >
                                        {r.id}
                                    </button>
                                ))}
                            </div>
                            <div className="ib-bg-row">
                                {BG_PRESETS.map((p) => (
                                    <button
                                        key={p.id}
                                        type="button"
                                        title={p.label}
                                        className={`ib-swatch${p.id === 'transparent' ? ' is-checker' : ''}${bgConfig.preset === p.id ? ' is-active' : ''}`}
                                        style={p.color ? { background: p.color } : undefined}
                                        onClick={() => setBgConfig((prev) => ({ ...prev, preset: p.id as BgPresetId }))}
                                    />
                                ))}
                                <label
                                    title="自定义背景色"
                                    className={`ib-swatch${bgConfig.preset === 'custom' ? ' is-active' : ''}`}
                                    style={{ background: bgConfig.customColor, display: 'inline-block' }}
                                >
                                    <input
                                        type="color"
                                        value={bgConfig.customColor}
                                        style={{ opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }}
                                        onChange={(e) => setBgConfig((prev) => ({ ...prev, preset: 'custom', customColor: e.target.value }))}
                                    />
                                </label>
                                <button
                                    type="button"
                                    className={`ib-seg-btn${bgConfig.preset === 'image' ? ' is-active' : ''}`}
                                    style={{ padding: '0 8px', height: 24, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                                    onClick={() => bgFileInputRef.current?.click()}
                                >
                                    <ImagePlus size={11} />
                                    底图
                                </button>
                            </div>
                        </div>

                        {/* 笔刷预设 */}
                        <div className="ib-section">
                            <div className="ib-section-title">笔刷预设</div>
                            <div className="ib-preset-grid">
                                {(Object.keys(BRUSH_PRESETS) as BrushPresetId[]).map((pid) => {
                                    const preset = BRUSH_PRESETS[pid];
                                    return (
                                        <button
                                            key={pid}
                                            type="button"
                                            className={`ib-preset-card${activePreset === pid ? ' is-active' : ''}`}
                                            onClick={() => {
                                                setActivePreset(pid);
                                                setParams((prev) => ({ ...prev, ...preset.patch }));
                                            }}
                                        >
                                            <span className="ib-preset-name">{preset.label}</span>
                                            <span className="ib-preset-desc">{preset.desc}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {/* 基础参数 */}
                        <div className="ib-section">
                            <div className="ib-section-title">笔刷基础</div>
                            <div className="ib-slider-row">
                                <div className="ib-slider-head">
                                    <span>大小</span>
                                    <span className="ib-slider-val">{Math.round(params.size)} px</span>
                                </div>
                                <input
                                    type="range"
                                    className="ib-slider"
                                    min={24}
                                    max={600}
                                    value={params.size}
                                    onChange={(e) => setParams((p) => ({ ...p, size: Number(e.target.value) }))}
                                />
                            </div>
                            <div className="ib-slider-row">
                                <div className="ib-slider-head">
                                    <span>间距</span>
                                    <span className="ib-slider-val">{Math.round(params.spacing)}%</span>
                                </div>
                                <input
                                    type="range"
                                    className="ib-slider"
                                    min={12}
                                    max={220}
                                    value={params.spacing}
                                    onChange={(e) => {
                                        setActivePreset(null);
                                        setParams((p) => ({ ...p, spacing: Number(e.target.value) }));
                                    }}
                                />
                            </div>
                            <div className="ib-slider-row">
                                <div className="ib-slider-head">
                                    <span>散落偏移</span>
                                    <span className="ib-slider-val">{Math.round(params.scatter)} px</span>
                                </div>
                                <input
                                    type="range"
                                    className="ib-slider"
                                    min={0}
                                    max={220}
                                    value={params.scatter}
                                    onChange={(e) => {
                                        setActivePreset(null);
                                        setParams((p) => ({ ...p, scatter: Number(e.target.value) }));
                                    }}
                                />
                            </div>
                        </div>

                        {/* 动态控制 */}
                        <div className="ib-section">
                            <div className="ib-section-title">笔迹动态</div>
                            <label className="ib-toggle-row">
                                <span>沿笔迹切线旋转</span>
                                <input
                                    type="checkbox"
                                    checked={params.followStroke}
                                    onChange={(e) => {
                                        setActivePreset(null);
                                        setParams((p) => ({ ...p, followStroke: e.target.checked }));
                                    }}
                                />
                            </label>
                            <label className="ib-toggle-row">
                                <span>随机水平镜像</span>
                                <input
                                    type="checkbox"
                                    checked={params.randomMirror}
                                    onChange={(e) => {
                                        setActivePreset(null);
                                        setParams((p) => ({ ...p, randomMirror: e.target.checked }));
                                    }}
                                />
                            </label>
                            <div className="ib-slider-row">
                                <div className="ib-slider-head">
                                    <span>大小抖动</span>
                                    <span className="ib-slider-val">{Math.round(params.sizeJitter)}%</span>
                                </div>
                                <input
                                    type="range"
                                    className="ib-slider"
                                    min={0}
                                    max={80}
                                    value={params.sizeJitter}
                                    onChange={(e) => {
                                        setActivePreset(null);
                                        setParams((p) => ({ ...p, sizeJitter: Number(e.target.value) }));
                                    }}
                                />
                            </div>
                            <div className="ib-slider-row">
                                <div className="ib-slider-head">
                                    <span>基础角度</span>
                                    <span className="ib-slider-val">{Math.round(params.angle)}°</span>
                                </div>
                                <input
                                    type="range"
                                    className="ib-slider"
                                    min={-180}
                                    max={180}
                                    value={params.angle}
                                    onChange={(e) => setParams((p) => ({ ...p, angle: Number(e.target.value) }))}
                                />
                            </div>
                            <div className="ib-slider-row">
                                <div className="ib-slider-head">
                                    <span>角度抖动</span>
                                    <span className="ib-slider-val">±{Math.round(params.rotationJitter)}°</span>
                                </div>
                                <input
                                    type="range"
                                    className="ib-slider"
                                    min={0}
                                    max={180}
                                    value={params.rotationJitter}
                                    onChange={(e) => {
                                        setActivePreset(null);
                                        setParams((p) => ({ ...p, rotationJitter: Number(e.target.value) }));
                                    }}
                                />
                            </div>
                        </div>

                        {/* 外观控制 */}
                        <div className="ib-section">
                            <div className="ib-section-title">贴纸外观</div>
                            <label className="ib-toggle-row">
                                <span>纸张悬浮阴影</span>
                                <input
                                    type="checkbox"
                                    checked={params.paperShadow}
                                    onChange={(e) => setParams((p) => ({ ...p, paperShadow: e.target.checked }))}
                                />
                            </label>
                            <div className="ib-slider-row">
                                <div className="ib-slider-head">
                                    <span>不透明度</span>
                                    <span className="ib-slider-val">{Math.round(params.opacity * 100)}%</span>
                                </div>
                                <input
                                    type="range"
                                    className="ib-slider"
                                    min={10}
                                    max={100}
                                    value={Math.round(params.opacity * 100)}
                                    onChange={(e) => setParams((p) => ({ ...p, opacity: Number(e.target.value) / 100 }))}
                                />
                            </div>
                            <div className="ib-slider-row">
                                <div className="ib-slider-head">
                                    <span>透明度抖动</span>
                                    <span className="ib-slider-val">{Math.round(params.opacityJitter)}%</span>
                                </div>
                                <input
                                    type="range"
                                    className="ib-slider"
                                    min={0}
                                    max={70}
                                    value={params.opacityJitter}
                                    onChange={(e) => setParams((p) => ({ ...p, opacityJitter: Number(e.target.value) }))}
                                />
                            </div>
                            <div className="ib-slider-row">
                                <div className="ib-slider-head">
                                    <span>色相抖动</span>
                                    <span className="ib-slider-val">±{Math.round(params.hueJitter)}°</span>
                                </div>
                                <input
                                    type="range"
                                    className="ib-slider"
                                    min={0}
                                    max={180}
                                    value={params.hueJitter}
                                    onChange={(e) => setParams((p) => ({ ...p, hueJitter: Number(e.target.value) }))}
                                />
                            </div>
                            <div className="ib-field-row">
                                <span className="ib-field-label">混合模式</span>
                                <div className="ib-dd-box">
                                    <NodeParamDropdown
                                        scopeId="studio-image-brush"
                                        dropdownType="brush-blend"
                                        value={params.blend}
                                        options={BRUSH_BLEND_OPTIONS}
                                        translateLabels={false}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        menuPlacement="above"
                                        menuZIndex={80}
                                        className="ib-dd"
                                        onSelect={(v) => setParams((p) => ({ ...p, blend: v as BrushBlendMode }))}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </aside>
            </div>

            {/* 智能抠图工作室弹窗 */}
            {cutoutOpen ? (
                <div className="ib-modal-backdrop" onClick={() => !busyText && setCutoutOpen(false)}>
                    <div className="ib-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="ib-modal-head">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <Scissors size={15} />
                                <span style={{ fontSize: 13.5, fontWeight: 600 }}>智能抠图工作室</span>
                                <span style={{ fontSize: 11.5, opacity: 0.6 }}>从照片提取透明贴纸印章</span>
                            </div>
                            <button type="button" className="ib-btn" onClick={() => !busyText && setCutoutOpen(false)}>
                                <X size={13} />
                                关闭
                            </button>
                        </div>

                        <div className="ib-modal-body">
                            <div className="ib-cutout-toolbar">
                                {([
                                    { id: 'smart-whole', label: 'AI 整物抠图' },
                                    { id: 'smart-part', label: 'AI 局部抠图' },
                                    { id: 'lasso', label: '本地套索' },
                                    { id: 'box', label: '本地框选' },
                                ] as Array<{ id: CutoutToolMode; label: string }>).map((m) => (
                                    <button
                                        key={m.id}
                                        type="button"
                                        className={`ib-seg-btn${cutoutTool === m.id ? ' is-active' : ''}`}
                                        style={{ padding: '0 10px' }}
                                        onClick={() => {
                                            setCutoutTool(m.id);
                                            clearCutoutOverlay();
                                        }}
                                    >
                                        {m.label}
                                    </button>
                                ))}
                                {(cutoutTool === 'smart-whole' || cutoutTool === 'smart-part') ? (
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 8, fontSize: 11.5 }}>
                                        <Brush size={12} />
                                        <input
                                            type="range"
                                            className="ib-slider"
                                            style={{ width: 84 }}
                                            min={12}
                                            max={96}
                                            value={cutoutBrushSize}
                                            onChange={(e) => setCutoutBrushSize(Number(e.target.value))}
                                        />
                                    </div>
                                ) : null}
                                <button type="button" className="ib-btn" style={{ height: 27 }} onClick={clearCutoutOverlay}>
                                    重画选区
                                </button>
                                <button type="button" className="ib-btn" style={{ height: 27 }} onClick={handleUseWholeCutoutImage}>
                                    整图转印章
                                </button>
                            </div>

                            {cutoutSourceUrl ? (
                                <div className="ib-cutout-canvas-wrap">
                                    <img
                                        ref={cutoutImgRef}
                                        src={cutoutSourceUrl}
                                        alt="抠图源图"
                                        onLoad={(e) => {
                                            const img = e.currentTarget;
                                            const c = cutoutCanvasRef.current;
                                            if (c) {
                                                c.width = img.naturalWidth || img.width || 600;
                                                c.height = img.naturalHeight || img.height || 600;
                                            }
                                        }}
                                    />
                                    <canvas
                                        ref={cutoutCanvasRef}
                                        onPointerDown={handleCutoutPointerDown}
                                        onPointerMove={handleCutoutPointerMove}
                                        onPointerUp={handleCutoutPointerUp}
                                        onPointerCancel={handleCutoutPointerUp}
                                    />
                                </div>
                            ) : null}

                            <div style={{ fontSize: 11.5, opacity: 0.65 }}>
                                {cutoutTool === 'smart-whole' && '用洋红画笔在目标物体上涂抹几笔，AI 将完整提取该物体并转为透明底印章。'}
                                {cutoutTool === 'smart-part' && '用洋红画笔涂抹需要保留的局部区域，AI 将精准切出该局部。'}
                                {cutoutTool === 'lasso' && '按住鼠标沿边缘圈选任意轮廓，松开后点击「提取印章」即时本地抠图。'}
                                {cutoutTool === 'box' && '拖动矩形框选任意区域，点击「提取印章」直接截取。'}
                            </div>
                        </div>

                        <div className="ib-modal-foot">
                            <div className="ib-extracted-tray">
                                {cutoutExtracted.length === 0 ? (
                                    <span style={{ fontSize: 11.5, opacity: 0.55 }}>已提取的印章将显示在这里</span>
                                ) : (
                                    cutoutExtracted.map((s) => (
                                        <img key={s.id} src={s.displayUrl} alt={s.name} className="ib-extracted-thumb" />
                                    ))
                                )}
                            </div>
                            <div style={{ display: 'flex', gap: 8 }}>
                                <button
                                    type="button"
                                    className="ib-btn ib-btn-primary"
                                    disabled={Boolean(busyText)}
                                    onClick={handleExecuteCutout}
                                >
                                    {busyText ? <Loader2 size={13} className="animate-spin" /> : <Scissors size={13} />}
                                    提取印章
                                </button>
                                <button
                                    type="button"
                                    className="ib-btn"
                                    disabled={Boolean(busyText)}
                                    onClick={() => setCutoutOpen(false)}
                                >
                                    开始绘制
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            ) : null}
        </div>,
        host,
    );
};

export default ImageBrushWorkspace;
