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
    ArrowRight,
    Box,
    Check,
    Download,
    Eye,
    EyeOff,
    GripVertical,
    Images,
    Layers,
    Loader2,
    Maximize2,
    MousePointer2,
    Palette,
    Pencil,
    Plus,
    ScanSearch,
    Send,
    Sparkles,
    SplitSquareHorizontal,
    SquareDashed,
    Trash2,
    Upload,
    UserSquare2,
    X,
} from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import type { FalToolCanvasSender } from '../../app/studioShell/StudioFalToolWorkspace';
import { apiConfigManager } from '../../config';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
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
import {
    conversationMediaModels,
    getChatAgentResolutionOptions,
} from '../../utils/chatAgentGenPrefs';
import { withToolVisionChatModels } from '../../utils/toolVisionModels';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { motionCanvasAssets, motionHistoryAsset, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { loadHtmlImage } from '../imageExtract/imageExtractEngine';
import { runImageExtractSlice } from '../imageExtract/imageExtractService';
import type { ExtractLayer } from '../imageExtract/imageExtractTypes';
import { probeFlowChannelConnection } from '../blueprintEditor/blueprintService';
import {
    COLOR_SWATCH_PRESETS,
    MAX_PENDING_EDITS,
    SMART_EDIT_FLOW_RES_KEY,
    SMART_EDIT_FLOW_THINKING_KEY,
    SMART_EDIT_IMAGE_MODEL_KEY,
    SMART_EDIT_VISION_MODEL_KEY,
    type Box1000,
    type DetectedSegment,
    type SegmentEditOp,
    type SmartEditHistoryEntry,
    type SmartEditPopoverTab,
    type SmartEditToolMode,
} from './smartObjectTypes';
import { normalizeRectToBox1000 } from './smartObjectEngine';
import {
    applyQueuedObjectEditsWithAi,
    detectImageObjectsWithVision,
    extractObjectOrRemoveBgWithAi,
    saveSmartEditPngAsHistory,
    type SmartEditImageContext,
} from './smartObjectService';
import './smartObjectEdit.css';

interface SmartObjectEditWorkspaceProps {
    host: HTMLElement | null;
    apiConfigs: ApiConfig[];
    runEditImage: EditImageRunner;
    history: HistoryItem[];
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[];
    onBack: () => void;
    onSendToCanvas?: FalToolCanvasSender;
}

function readStorage(key: string): string {
    try { return localStorage.getItem(key) || ''; } catch { return ''; }
}
function writeStorage(key: string, val: string): void {
    try { localStorage.setItem(key, val); } catch { /* ignore */ }
}
function errorText(err: unknown): string {
    return err instanceof Error ? err.message || '操作失败' : String(err || '操作失败');
}
function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
    });
}

export const SmartObjectEditWorkspace: React.FC<SmartObjectEditWorkspaceProps> = ({
    host,
    apiConfigs,
    runEditImage,
    history,
    setHistory,
    getCanvasNodes,
    onBack,
    onSendToCanvas,
}) => {
    const { isDark, vars } = useStudioContentTheme();
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [navSlotReady, setNavSlotReady] = useState(false);

    // 1. 看图模型（用于对象识别与边界框检测）
    const [visionModelId, setVisionModelId] = useState<string>(() => readStorage(SMART_EDIT_VISION_MODEL_KEY));
    const visionModels = useMemo(() => {
        const raw = apiConfigManager.getConfigsByType('Chat').filter((c) => c.enabled !== false && c.chatCapabilities?.images !== false);
        return withToolVisionChatModels(raw, [visionModelId], { requireImages: true });
    }, [apiConfigs, visionModelId]);
    const activeVisionModel = useMemo(() => {
        const saved = visionModels.find((m) => m.id === visionModelId);
        if (saved) return saved;
        // 优先默认选择极速 Flash / Lite 看图模型以贴近原版 Flow 识别速度
        const fast = visionModels.find((m) => /flash|lite|mini|fast/i.test(`${m.id} ${m.modelName}`));
        return fast || visionModels[0] || null;
    }, [visionModels, visionModelId]);

    // 2. 生图/改图模型（完整显示 Flow 渠道 + Fal / Soon / 全生图模型 + 通用分辨率）
    const imageModels = useMemo(() => {
        const base = (apiConfigs || []).filter((c) => c.type === 'Image');
        return conversationMediaModels(base, 'image');
    }, [apiConfigs]);
    const [imageModelId, setImageModelId] = useState<string>(() => readStorage(SMART_EDIT_IMAGE_MODEL_KEY));
    const activeImageModel = useMemo(
        () => imageModels.find((m) => m.id === imageModelId) || imageModels[0] || null,
        [imageModels, imageModelId],
    );
    const activeImageModelId = activeImageModel?.id || '';
    const isFlowActive = isFlowWebModel(activeImageModelId);

    const [flowResolution, setFlowResolution] = useState<FlowImageSize>(() => {
        const saved = readStorage(SMART_EDIT_FLOW_RES_KEY);
        return (saved === '1K' || saved === '2K' || saved === '4K') ? saved : '2K';
    });
    const [flowThinking, setFlowThinking] = useState<FlowThinkingLevel>(() => {
        const saved = readStorage(SMART_EDIT_FLOW_THINKING_KEY);
        return (saved === 'low' || saved === 'medium' || saved === 'high') ? saved : 'low';
    });
    const [imageResolution, setImageResolution] = useState<string>('2K');
    const [flowStatus, setFlowStatus] = useState<{ ready: boolean; label: string } | null>(null);

    const resolutionOptions = useMemo<NodeParamOption[]>(() => {
        const list = isFlowActive
            ? flowImageResolutions(activeImageModelId)
            : getChatAgentResolutionOptions(activeImageModelId);
        const raw = list.length > 0 ? list : ['1K', '2K'];
        return raw.map((r) => ({ value: r, label: r }));
    }, [activeImageModelId, isFlowActive]);

    const activeResolution = useMemo(() => {
        const cur = isFlowActive ? flowResolution : imageResolution;
        return resolutionOptions.some((o) => o.value === cur) ? cur : (resolutionOptions[0]?.value || '2K');
    }, [flowResolution, imageResolution, isFlowActive, resolutionOptions]);

    const showFlowThinking = useMemo(() => flowImageThinking(activeImageModelId), [activeImageModelId]);
    const [platformGroup, setPlatformGroup] = useState<string>(PLATFORM_GROUP_AUTO);
    const showGatewayPicker = useMemo(
        () => !isFlowActive && Boolean(activeImageModel) && shouldShowGatewayKeyPicker(activeImageModel || undefined, apiConfigManager.getGlobalBaseUrl()),
        [isFlowActive, activeImageModel],
    );
    const activePlatformGroup = platformGroup && platformGroup !== PLATFORM_GROUP_AUTO ? platformGroup : undefined;

    useEffect(() => {
        setNavSlotReady(Boolean(document.getElementById('studio-tools-nav-slot')));
    }, [host]);

    useEffect(() => {
        if (!isFlowActive) return;
        try { setFlowStatus(probeFlowChannelConnection()); } catch { setFlowStatus({ ready: false, label: '未检测' }); }
    }, [isFlowActive]);

    // 图像与历史版本
    const [entries, setEntries] = useState<SmartEditHistoryEntry[]>([]);
    const [activeEntryId, setActiveEntryId] = useState<string>('');
    const activeEntry = useMemo(
        () => entries.find((e) => e.id === activeEntryId) || entries[0] || null,
        [entries, activeEntryId],
    );
    const originalEntry = entries.length > 0 ? entries[entries.length - 1] : null;

    // 识别到的对象与选中态
    const [segments, setSegments] = useState<DetectedSegment[]>([]);
    const [hoveredSegId, setHoveredSegId] = useState<string | null>(null);
    const [selectedSegId, setSelectedSegId] = useState<string | null>(null);
    const selectedSegment = useMemo(
        () => segments.find((s) => s.id === selectedSegId) || null,
        [segments, selectedSegId],
    );

    // 工具模式与悬浮弹窗状态
    const [toolMode, setToolMode] = useState<SmartEditToolMode>('select');
    const [popoverTab, setPopoverTab] = useState<SmartEditPopoverTab>('edit');
    const [segPrompt, setSegPrompt] = useState('');
    const [segRefUrl, setSegRefUrl] = useState('');
    const [extractChoice, setExtractChoice] = useState<'extract' | 'remove-bg'>('extract');
    const [colorHex, setColorHex] = useState('#10B981');

    // 简约浮动图层卡片 + PS 拖拽排序 + 60fps 3D 爆炸视图（DOM 直写 transform 零卡顿）
    const [layerPanelOpen, setLayerPanelOpen] = useState(false);
    const [splitLayers, setSplitLayers] = useState<ExtractLayer[]>([]);
    const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
    const [draggingLayerIdx, setDraggingLayerIdx] = useState<number | null>(null);
    const [explodeMode, setExplodeMode] = useState(false);
    const [explodeDepth, setExplodeDepth] = useState(48);
    const explodeSceneRef = useRef<HTMLDivElement | null>(null);
    const explodeViewRef = useRef({ yaw: 30, pitch: -10, zoom: 0.85 });
    const explodeDragRef = useRef<{ x: number; y: number; yaw: number; pitch: number; moved: boolean } | null>(null);

    const applyExplodeTransformDom = useCallback(() => {
        const el = explodeSceneRef.current;
        if (!el) return;
        const v = explodeViewRef.current;
        el.style.transform = `scale3d(${v.zoom}, ${v.zoom}, ${v.zoom}) rotateX(${v.pitch}deg) rotateY(${v.yaw}deg)`;
    }, []);

    // 待提交局部编辑队列（最多 5 项，仅在点「暂存」时出现）
    const [pendingOps, setPendingOps] = useState<SegmentEditOp[]>([]);

    // 分屏对比
    const [compareOpen, setCompareOpen] = useState(false);
    const [comparePct, setComparePct] = useState(50);

    // 变换中草稿（移动 / 缩放 / 旋转）
    const [transformDraft, setTransformDraft] = useState<{
        segId: string;
        box: Box1000;
        rotationDeg: number;
    } | null>(null);

    // 正在修改中的局部区域框（用于只在目标区域上播放修改中扫光动画，而非全屏遮罩）
    const [busyRegions, setBusyRegions] = useState<Array<{ box: Box1000; label: string }>>([]);

    // 通知、忙状态与实时耗时计时器
    const [busyText, setBusyText] = useState('');
    const [busyElapsedSec, setBusyElapsedSec] = useState(0);
    const [detecting, setDetecting] = useState(false);
    const [notice, setNotice] = useState('');
    const abortRef = useRef<AbortController | null>(null);
    const noticeTimerRef = useRef<number | null>(null);
    const showNotice = useCallback((msg: string) => {
        setNotice(msg);
        if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = window.setTimeout(() => setNotice(''), 3800);
    }, []);

    useEffect(() => {
        if (!busyText) {
            setBusyElapsedSec(0);
            return;
        }
        const started = performance.now();
        const timer = window.setInterval(() => {
            setBusyElapsedSec((performance.now() - started) / 1000);
        }, 100);
        return () => window.clearInterval(timer);
    }, [busyText]);

    // 自动对象检测
    const runDetectObjects = useCallback(async (url: string, entryId: string) => {
        if (!activeVisionModel) {
            showNotice('未检测到可用的看图模型，可使用左侧「框选区域」手动框选对象。');
            return;
        }
        setDetecting(true);
        try {
            const list = await detectImageObjectsWithVision({
                imageUrl: url,
                chatConfig: activeVisionModel,
            });
            setSegments(list);
            setEntries((prev) => prev.map((e) => (e.id === entryId ? { ...e, segments: list } : e)));
            if (list.length > 0) {
                showNotice(`已自动识别出 ${list.length} 个对象，悬停或点击即可编辑。`);
            } else {
                showNotice('未自动检测到独立前景对象，可用左侧「框选区域」手动画框编辑。');
            }
        } catch (err) {
            showNotice(`自动识图失败：${errorText(err)}（仍可手动框选编辑）`);
        } finally {
            setDetecting(false);
        }
    }, [activeVisionModel, showNotice]);

    // 载入新图并自动触发对象识别
    const loadImageIntoEditor = useCallback(async (url: string, label = '原图') => {
        try {
            const img = await loadHtmlImage(url);
            const id = `entry-${crypto.randomUUID()}`;
            const next: SmartEditHistoryEntry = {
                id,
                url,
                width: img.naturalWidth || img.width || 1024,
                height: img.naturalHeight || img.height || 1024,
                label,
                createdAt: Date.now(),
            };
            setEntries([next]);
            setActiveEntryId(id);
            setSegments([]);
            setSplitLayers([]);
            setSelectedLayerId(null);
            setExplodeMode(false);
            setSelectedSegId(null);
            setTransformDraft(null);
            setPendingOps([]);
            setCompareOpen(false);
            void runDetectObjects(url, id);
        } catch (err) {
            showNotice(errorText(err));
        }
    }, [runDetectObjects, showNotice]);

    // 舞台画框自适应尺寸
    const stageWrapRef = useRef<HTMLDivElement | null>(null);
    const frameRef = useRef<HTMLDivElement | null>(null);
    const [frameBox, setFrameBox] = useState<{ w: number; h: number }>({ w: 520, h: 520 });

    useEffect(() => {
        const el = stageWrapRef.current;
        if (!el || !activeEntry) return;
        const update = () => {
            const aw = Math.max(220, el.clientWidth - 150);
            const ah = Math.max(220, el.clientHeight - 170);
            const ratio = activeEntry.width / Math.max(1, activeEntry.height);
            let w = aw;
            let h = w / ratio;
            if (h > ah) {
                h = ah;
                w = h * ratio;
            }
            setFrameBox({ w: Math.round(w), h: Math.round(h) });
        };
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, [activeEntry]);

    // 手动框选自定义区域
    const [marqueeDraft, setMarqueeDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

    const handleFramePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.target !== e.currentTarget) return;
        if (toolMode === 'marquee') {
            e.currentTarget.setPointerCapture(e.pointerId);
            const r = e.currentTarget.getBoundingClientRect();
            const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
            const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height)));
            setMarqueeDraft({ x0: nx, y0: ny, x1: nx, y1: ny });
            setSelectedSegId(null);
            return;
        }
        setSelectedSegId(null);
        setTransformDraft(null);
    };

    const handleFramePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!marqueeDraft) return;
        const r = e.currentTarget.getBoundingClientRect();
        const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
        const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height)));
        setMarqueeDraft((prev) => (prev ? { ...prev, x1: nx, y1: ny } : null));
    };

    const handleFramePointerUp = () => {
        if (!marqueeDraft) return;
        const dx = Math.abs(marqueeDraft.x1 - marqueeDraft.x0);
        const dy = Math.abs(marqueeDraft.y1 - marqueeDraft.y0);
        const m = marqueeDraft;
        setMarqueeDraft(null);
        if (dx < 0.02 || dy < 0.02) return;
        const manualSeg: DetectedSegment = {
            id: `seg-manual-${Date.now()}`,
            label: '所选区域',
            box: normalizeRectToBox1000(m.x0, m.y0, m.x1, m.y1),
            priority: 0,
            manual: true,
        };
        setSegments((prev) => [...prev, manualSeg]);
        setSelectedSegId(manualSeg.id);
        setPopoverTab('edit');
        setToolMode('select');
    };

    // 拖拽移动 / 四角缩放 / 底部旋转手柄交互
    const trDragRef = useRef<{
        mode: 'move' | 'scale' | 'rotate';
        corner?: 'tl' | 'tr' | 'bl' | 'br';
        startClientX: number;
        startClientY: number;
        origBox: Box1000;
        origRot: number;
        startAngle?: number;
    } | null>(null);

    const startTransformDrag = (
        e: React.PointerEvent,
        seg: DetectedSegment,
        mode: 'move' | 'scale' | 'rotate',
        corner?: 'tl' | 'tr' | 'bl' | 'br',
    ) => {
        e.stopPropagation();
        const currentBox = transformDraft?.segId === seg.id ? transformDraft.box : seg.box;
        const currentRot = transformDraft?.segId === seg.id ? transformDraft.rotationDeg : 0;
        let startAngle: number | undefined;
        if (mode === 'rotate' && frameRef.current) {
            const r = frameRef.current.getBoundingClientRect();
            const cx = r.left + ((currentBox[1] + currentBox[3]) / 2000) * r.width;
            const cy = r.top + ((currentBox[0] + currentBox[2]) / 2000) * r.height;
            startAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
        }
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        trDragRef.current = {
            mode,
            corner,
            startClientX: e.clientX,
            startClientY: e.clientY,
            origBox: [...currentBox] as Box1000,
            origRot: currentRot,
            startAngle,
        };
    };

    const moveTransformDrag = (e: React.PointerEvent, seg: DetectedSegment) => {
        const d = trDragRef.current;
        const frame = frameRef.current;
        if (!d || !frame) return;
        const r = frame.getBoundingClientRect();
        const dx1000 = ((e.clientX - d.startClientX) / Math.max(1, r.width)) * 1000;
        const dy1000 = ((e.clientY - d.startClientY) / Math.max(1, r.height)) * 1000;
        const [y1, x1, y2, x2] = d.origBox;

        if (d.mode === 'move') {
            if (Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY) < 4) return;
            const bw = x2 - x1;
            const bh = y2 - y1;
            const nx1 = Math.max(0, Math.min(1000 - bw, Math.round(x1 + dx1000)));
            const ny1 = Math.max(0, Math.min(1000 - bh, Math.round(y1 + dy1000)));
            setTransformDraft({ segId: seg.id, box: [ny1, nx1, ny1 + bh, nx1 + bw], rotationDeg: d.origRot });
        } else if (d.mode === 'scale') {
            let ny1 = y1;
            let nx1 = x1;
            let ny2 = y2;
            let nx2 = x2;
            if (d.corner === 'tl') { nx1 = Math.min(x2 - 30, Math.max(0, Math.round(x1 + dx1000))); ny1 = Math.min(y2 - 30, Math.max(0, Math.round(y1 + dy1000))); }
            if (d.corner === 'tr') { nx2 = Math.max(x1 + 30, Math.min(1000, Math.round(x2 + dx1000))); ny1 = Math.min(y2 - 30, Math.max(0, Math.round(y1 + dy1000))); }
            if (d.corner === 'bl') { nx1 = Math.min(x2 - 30, Math.max(0, Math.round(x1 + dx1000))); ny2 = Math.max(y1 + 30, Math.min(1000, Math.round(y2 + dy1000))); }
            if (d.corner === 'br') { nx2 = Math.max(x1 + 30, Math.min(1000, Math.round(x2 + dx1000))); ny2 = Math.max(y1 + 30, Math.min(1000, Math.round(y2 + dy1000))); }
            setTransformDraft({ segId: seg.id, box: [ny1, nx1, ny2, nx2], rotationDeg: d.origRot });
        } else if (d.mode === 'rotate' && d.startAngle !== undefined) {
            const cx = r.left + ((x1 + x2) / 2000) * r.width;
            const cy = r.top + ((y1 + y2) / 2000) * r.height;
            const ang = Math.atan2(e.clientY - cy, e.clientX - cx);
            let deg = d.origRot + ((ang - d.startAngle) * 180) / Math.PI;
            // 15° 步进吸附
            const nearest15 = Math.round(deg / 15) * 15;
            if (Math.abs(deg - nearest15) <= 3.5) deg = nearest15;
            setTransformDraft({ segId: seg.id, box: d.origBox, rotationDeg: Math.round(deg) });
        }
    };

    const endTransformDrag = () => {
        trDragRef.current = null;
    };

    // 加入待提交局部编辑队列（上限 5 项）
    const enqueueOp = (op: SegmentEditOp) => {
        if (pendingOps.length >= MAX_PENDING_EDITS) {
            showNotice(`已达到单次 ${MAX_PENDING_EDITS} 项局部编辑的上限，请先点击「开始重绘」提交。`);
            return false;
        }
        setPendingOps((prev) => [...prev, op]);
        return true;
    };

    const buildImageCtx = useCallback((signal?: AbortSignal): SmartEditImageContext => {
        if (!activeImageModel) throw new Error('请先在顶部选择一个生图/改图模型');
        return {
            imageConfig: activeImageModel,
            resolution: activeResolution,
            platformGroup: activePlatformGroup,
            flowResolution: (isFlowActive ? activeResolution : flowResolution) as FlowImageSize,
            flowThinking,
            runEditImage,
            signal,
            onStage: (s) => setBusyText(s),
        };
    }, [activeImageModel, activeResolution, activePlatformGroup, isFlowActive, flowResolution, flowThinking, runEditImage]);

    // 执行「提取透明物体 / 移除背景」（即时独立任务，动画仅覆盖目标对象区域）
    const handleImmediateExtract = async () => {
        if (!activeEntry || !selectedSegment || busyText) return;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        const targetSeg = selectedSegment;
        setSelectedSegId(null);
        setBusyRegions(extractChoice === 'extract' ? [{ box: targetSeg.box, label: targetSeg.label }] : []);
        setBusyText(extractChoice === 'extract' ? `正在提取「${targetSeg.label}」…` : '正在移除背景…');
        try {
            const ctx = buildImageCtx(controller.signal);
            const res = await extractObjectOrRemoveBgWithAi({
                sourceUrl: activeEntry.url,
                segment: targetSeg,
                mode: extractChoice,
                ctx,
            });
            const newId = `extract-${crypto.randomUUID()}`;
            const label = extractChoice === 'extract' ? `提取·${targetSeg.label}` : '移除背景';
            const nextEntry: SmartEditHistoryEntry = {
                id: newId,
                url: res.url,
                width: res.width,
                height: res.height,
                label,
                isExtract: true,
                createdAt: Date.now(),
            };
            setEntries((prev) => [nextEntry, ...prev]);
            setActiveEntryId(newId);
            showNotice(`「${label}」已完成，可点击顶部下载或发到画布！`);
        } catch (err) {
            if (!controller.signal.aborted) showNotice(errorText(err));
        } finally {
            setBusyText('');
            setBusyRegions([]);
        }
    };

    // 一键将当前画面拆分为真实透明独立图层（走 Flow 渠道或 Fal 拆层，拆完支持 PS 自由拖拽与 3D 爆炸视图）
    const handleSplitToLayers = async () => {
        if (!activeEntry || busyText) return;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setBusyRegions([]);
        setBusyText('正在通过 Flow 拆分为独立透明图层…');
        try {
            const channel = isFlowActive ? 'flow' : 'nb3';
            const res = await runImageExtractSlice({
                imageUrl: activeEntry.url,
                imageName: activeEntry.label,
                channel,
                nb3LayerCount: 4,
                flowTool: 'image-extract',
                signal: controller.signal,
                onStatus: (stage) => setBusyText(stage),
            });
            setSplitLayers(res.layers);
            setSelectedLayerId(res.layers[res.layers.length - 1]?.id || null);
            setLayerPanelOpen(true);
            setExplodeMode(true);
            showNotice(`已拆分为 ${res.layers.length} 个独立图层，可在左侧拖拽排序或旋转 3D 爆炸视图！`);
        } catch (err) {
            if (!controller.signal.aborted) showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // PS 风格拖拽排序图层（或识别对象顺序）
    const handleReorderList = (fromIdx: number, toIdx: number) => {
        if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
        if (splitLayers.length > 0) {
            setSplitLayers((prev) => {
                // 列表显示从顶层到底层（reverse），转换回底层到顶层索引
                const rev = [...prev].reverse();
                const [moved] = rev.splice(fromIdx, 1);
                rev.splice(toIdx, 0, moved);
                return rev.reverse();
            });
        } else {
            setSegments((prev) => {
                const rev = [...prev].reverse();
                const [moved] = rev.splice(fromIdx, 1);
                rev.splice(toIdx, 0, moved);
                return rev.reverse();
            });
        }
    };

    // 直接执行单次或批量对象重绘（点击悬浮气泡的发送/改色/移除/完成变换时立即触发，且动画仅在对应对象区域播放）
    const executeObjectEdits = useCallback(async (opsToRun: SegmentEditOp[]) => {
        if (!activeEntry || busyText) return;
        if (opsToRun.length === 0) {
            showNotice('请先点击对象输入修改要求。');
            return;
        }
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        // 收集所有被修改对象的局部框用于局部扫光动画
        const regions: Array<{ box: Box1000; label: string }> = [];
        for (const op of opsToRun) {
            regions.push({ box: op.kind === 'move' ? op.targetBox : op.segment.box, label: op.segment.label });
        }
        setBusyRegions(regions);
        setSelectedSegId(null);
        setTransformDraft(null);
        setBusyText(`正在修改「${opsToRun.map((o) => o.segment.label).join('、')}」…`);
        try {
            const ctx = buildImageCtx(controller.signal);
            const res = await applyQueuedObjectEditsWithAi({
                sourceUrl: activeEntry.url,
                width: activeEntry.width,
                height: activeEntry.height,
                ops: opsToRun,
                globalPrompt: '',
                ctx,
            });
            const newId = `gen-${crypto.randomUUID()}`;
            const label = opsToRun[0]?.segment.label || '重绘';
            const nextEntry: SmartEditHistoryEntry = {
                id: newId,
                url: res.url,
                width: res.width,
                height: res.height,
                label,
                createdAt: Date.now(),
            };
            setEntries((prev) => [nextEntry, ...prev]);
            setActiveEntryId(newId);
            setPendingOps([]);
            setSplitLayers([]);
            showNotice('修改完成！正在自动更新对象识别…');
            void runDetectObjects(res.url, newId);
        } catch (err) {
            if (!controller.signal.aborted) showNotice(errorText(err));
        } finally {
            setBusyText('');
            setBusyRegions([]);
        }
    }, [activeEntry, busyText, buildImageCtx, runDetectObjects, showNotice]);

    const handleRunQueuedEdits = () => executeObjectEdits(pendingOps);

    // 导出 PNG / 发到画布
    const handleExportActive = async (sendToCanvas = false) => {
        if (!activeEntry || busyText) return;
        setBusyText(sendToCanvas ? '正在发送到主画布…' : '正在导出高清 PNG…');
        try {
            const blob = await getBlobFromUrl(activeEntry.url, { compressForApi: false });
            if (sendToCanvas) {
                const item = await saveSmartEditPngAsHistory(blob, activeEntry.label);
                setHistory((prev) => [item, ...prev]);
                if (onSendToCanvas) await onSendToCanvas([item]);
                showNotice('已将当前图像发送到主画布。');
            } else {
                const res = await downloadBlobToUserFolder(blob, `智能对象编辑-${activeEntry.label}-${Date.now()}.png`, 'image');
                showNotice(res.ok ? res.hint : res.error || 'PNG 已导出。');
            }
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // 画布/历史选图弹窗
    const [galleryOpen, setGalleryOpen] = useState(false);
    const galleryAssets = useMemo<MotionAsset[]>(() => {
        const fromCanvas = motionCanvasAssets(getCanvasNodes(), 'image');
        const fromHistory = history
            .filter((h) => h.type === 'image' && h.url)
            .slice(0, 24)
            .map((h) => motionHistoryAsset(h))
            .filter((x): x is MotionAsset => Boolean(x));
        const seen = new Set<string>();
        const out: MotionAsset[] = [];
        for (const a of [...fromCanvas, ...fromHistory]) {
            if (!a.thumbnail || seen.has(a.thumbnail)) continue;
            seen.add(a.thumbnail);
            out.push(a);
        }
        return out;
    }, [galleryOpen, getCanvasNodes, history]);

    const mainUploadRef = useRef<HTMLInputElement | null>(null);
    const segRefUploadRef = useRef<HTMLInputElement | null>(null);

    // 单行顶栏（注入到 #studio-tools-nav-slot）
    const navSlot = navSlotReady ? document.getElementById('studio-tools-nav-slot') : null;
    const topBarContent = (
        <div className={`so-nav-bar${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            <div className="so-nav-group">
                <button type="button" className="so-btn" onClick={onBack}>
                    <ArrowLeft size={14} />
                    工具列表
                </button>
                <button type="button" className="so-btn" onClick={() => mainUploadRef.current?.click()}>
                    <Upload size={13} />
                    上传图片
                </button>
                <button type="button" className="so-btn" onClick={() => setGalleryOpen(true)}>
                    <Images size={13} />
                    画布/历史
                </button>
                {activeEntry ? (
                    <button
                        type="button"
                        className="so-btn"
                        disabled={detecting || Boolean(busyText)}
                        onClick={() => void runDetectObjects(activeEntry.url, activeEntry.id)}
                        title="用当前看图模型重新识别画面中的所有对象"
                    >
                        {detecting ? <Loader2 size={13} className="animate-spin" /> : <ScanSearch size={13} />}
                        重新识别
                    </button>
                ) : null}
            </div>

            <div className="so-nav-group">
                <div className="so-pill" title="用于自动识别画面对象的看图对话模型">
                    <span className="so-pill-label">看图</span>
                    <ChatModelDropdown
                        scopeId="studio-smart-object-edit"
                        dropdownType="nav-vision"
                        value={activeVisionModel?.id || ''}
                        models={visionModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(id) => {
                            setVisionModelId(id);
                            writeStorage(SMART_EDIT_VISION_MODEL_KEY, id);
                        }}
                        showChannelBar
                        channelKind="chat"
                        logoKind="chat"
                        menuPlacement="below"
                        buttonVariant="transparent"
                        className="so-model-dd"
                    />
                </div>

                <div className="so-pill" title="用于执行局部重绘与透明提取的生图模型（支持 Flow 渠道）">
                    <span className="so-pill-label">生图</span>
                    <ChatModelDropdown
                        scopeId="studio-smart-object-edit"
                        dropdownType="nav-image"
                        value={activeImageModelId}
                        models={imageModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(id) => {
                            setImageModelId(id);
                            writeStorage(SMART_EDIT_IMAGE_MODEL_KEY, id);
                        }}
                        showChannelBar
                        channelKind="gen"
                        logoKind="image"
                        menuPlacement="below"
                        buttonVariant="transparent"
                        className="so-model-dd"
                    />
                    <NodeParamDropdown
                        scopeId="studio-smart-object-edit"
                        dropdownType="nav-res"
                        value={activeResolution}
                        options={resolutionOptions}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        menuPlacement="below"
                        menuZIndex={90}
                        className="so-dd"
                        onSelect={(v) => {
                            if (isFlowActive) {
                                setFlowResolution(v as FlowImageSize);
                                writeStorage(SMART_EDIT_FLOW_RES_KEY, v);
                            } else {
                                setImageResolution(v);
                            }
                        }}
                    />
                    {isFlowActive ? (
                        <>
                            {showFlowThinking ? (
                                <NodeParamDropdown
                                    scopeId="studio-smart-object-edit"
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
                                    className="so-dd"
                                    onSelect={(v) => {
                                        const lv = v as FlowThinkingLevel;
                                        setFlowThinking(lv);
                                        writeStorage(SMART_EDIT_FLOW_THINKING_KEY, lv);
                                    }}
                                />
                            ) : null}
                            <span
                                className={`so-flow-dot${flowStatus?.ready ? ' is-ok' : ' is-warn'}`}
                                title={flowStatus?.label || 'Flow 渠道状态'}
                            />
                        </>
                    ) : showGatewayPicker && activeImageModel ? (
                        <PlatformGroupPicker
                            platformGroup={platformGroup || PLATFORM_GROUP_AUTO}
                            modelId={activeImageModelId}
                            modelConfigId={activeImageModelId}
                            modelName={activeImageModel.modelName || activeImageModelId}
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

            <div className="so-nav-group">
                {activeEntry ? (
                    <button
                        type="button"
                        className={`so-btn${explodeMode ? ' is-active' : ''}`}
                        onClick={() => {
                            setExplodeMode((v) => !v);
                            setCompareOpen(false);
                        }}
                        title="切换 3D 爆炸分层视图（拖动旋转查看各层空间层次）"
                    >
                        <Box size={13} />
                        3D 爆炸视图
                    </button>
                ) : null}
                {entries.length > 1 && originalEntry && activeEntry && originalEntry.id !== activeEntry.id ? (
                    <button
                        type="button"
                        className={`so-btn${compareOpen ? ' is-active' : ''}`}
                        onClick={() => {
                            setCompareOpen((v) => !v);
                            setExplodeMode(false);
                        }}
                    >
                        <SplitSquareHorizontal size={13} />
                        对比原图
                    </button>
                ) : null}
                <button type="button" className="so-btn" disabled={!activeEntry || Boolean(busyText)} onClick={() => handleExportActive(false)}>
                    <Download size={13} />
                    导出 PNG
                </button>
                {onSendToCanvas ? (
                    <button type="button" className="so-btn so-btn-primary" disabled={!activeEntry || Boolean(busyText)} onClick={() => handleExportActive(true)}>
                        <Send size={13} />
                        发到画布
                    </button>
                ) : null}
            </div>
        </div>
    );

    if (!host) return null;

    // 计算当前选中对象的悬浮气泡锚点（自动防顶部溢出）
    const activeTransformBox = selectedSegment
        ? (transformDraft?.segId === selectedSegment.id ? transformDraft.box : selectedSegment.box)
        : null;
    const activeTransformRot = selectedSegment && transformDraft?.segId === selectedSegment.id
        ? transformDraft.rotationDeg
        : 0;
    const isTransforming = Boolean(transformDraft && selectedSegment && transformDraft.segId === selectedSegment.id);

    const popoverPlaceBelow = activeTransformBox ? activeTransformBox[0] < 320 : false;

    return createPortal(
        <div className={`so-root${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            {navSlot ? createPortal(topBarContent, navSlot) : null}

            <input
                ref={mainUploadRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) {
                        const url = await readFileAsDataUrl(f);
                        await loadImageIntoEditor(url, f.name.replace(/\.[^.]+$/, '').slice(0, 10) || '原图');
                    }
                }}
            />
            <input
                ref={segRefUploadRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) setSegRefUrl(await readFileAsDataUrl(f));
                }}
            />

            <div className="so-body">
                {/* 中央舞台区（内嵌极简悬浮图层卡 + 极简工具条） */}
                <div className="so-stage-wrap" ref={stageWrapRef}>
                    {activeEntry && layerPanelOpen ? (
                        <aside className="so-layer-panel">
                            <div className="so-layer-head">
                                <span>{splitLayers.length > 0 ? `图层 · ${splitLayers.length}` : `对象 · ${segments.length}`}</span>
                                <button
                                    type="button"
                                    className="so-layer-split-link"
                                    disabled={Boolean(busyText)}
                                    onClick={() => void handleSplitToLayers()}
                                    title="将当前图片拆分为可自由移动的独立透明图层"
                                >
                                    <Layers size={11} />
                                    {splitLayers.length > 0 ? '重拆' : '拆层'}
                                </button>
                            </div>
                            <div className="so-layer-list">
                                {splitLayers.length > 0 ? (
                                    [...splitLayers].reverse().map((layer, revIdx) => {
                                        const isSel = selectedLayerId === layer.id;
                                        return (
                                            <div
                                                key={layer.id}
                                                className={`so-layer-row${isSel ? ' is-active' : ''}${draggingLayerIdx === revIdx ? ' is-dragging' : ''}`}
                                                draggable
                                                onDragStart={() => setDraggingLayerIdx(revIdx)}
                                                onDragOver={(e) => e.preventDefault()}
                                                onDrop={() => {
                                                    if (draggingLayerIdx !== null) handleReorderList(draggingLayerIdx, revIdx);
                                                    setDraggingLayerIdx(null);
                                                }}
                                                onDragEnd={() => setDraggingLayerIdx(null)}
                                                onClick={() => setSelectedLayerId(layer.id)}
                                            >
                                                <GripVertical size={11} style={{ opacity: 0.35, flexShrink: 0 }} />
                                                <img src={layer.url} alt={layer.name} className="so-layer-thumb" />
                                                <span className="so-layer-name">{layer.name}</span>
                                                <button
                                                    type="button"
                                                    className="so-layer-eye"
                                                    title={layer.visible ? '隐藏图层' : '显示图层'}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setSplitLayers((prev) => prev.map((l) => (l.id === layer.id ? { ...l, visible: !l.visible } : l)));
                                                    }}
                                                >
                                                    {layer.visible ? <Eye size={11} /> : <EyeOff size={11} />}
                                                </button>
                                            </div>
                                        );
                                    })
                                ) : segments.length > 0 ? (
                                    [...segments].reverse().map((seg, revIdx) => {
                                        const isSel = selectedSegId === seg.id;
                                        return (
                                            <div
                                                key={seg.id}
                                                className={`so-layer-row${isSel ? ' is-active' : ''}${draggingLayerIdx === revIdx ? ' is-dragging' : ''}`}
                                                draggable
                                                onDragStart={() => setDraggingLayerIdx(revIdx)}
                                                onDragOver={(e) => e.preventDefault()}
                                                onDrop={() => {
                                                    if (draggingLayerIdx !== null) handleReorderList(draggingLayerIdx, revIdx);
                                                    setDraggingLayerIdx(null);
                                                }}
                                                onDragEnd={() => setDraggingLayerIdx(null)}
                                                onMouseEnter={() => setHoveredSegId(seg.id)}
                                                onMouseLeave={() => setHoveredSegId((cur) => (cur === seg.id ? null : cur))}
                                                onClick={() => {
                                                    setSelectedSegId(seg.id);
                                                    setTransformDraft(null);
                                                    setPopoverTab('edit');
                                                }}
                                            >
                                                <GripVertical size={11} style={{ opacity: 0.35, flexShrink: 0 }} />
                                                <span className="so-layer-name">{seg.label}</span>
                                            </div>
                                        );
                                    })
                                ) : (
                                    <div style={{ fontSize: 11, opacity: 0.45, padding: '12px 6px', textAlign: 'center', lineHeight: 1.5 }}>
                                        点右上角「拆层」或悬停画布选择对象
                                    </div>
                                )}
                            </div>
                        </aside>
                    ) : null}
                    {busyText || detecting || notice ? (
                        <div className="so-toast">
                            {(busyText || detecting) ? <Loader2 size={13} className="animate-spin" /> : null}
                            <span>{busyText ? `${busyText} (${busyElapsedSec.toFixed(1)}s)` : (detecting ? '正在使用看图模型自动检测画面对象…' : notice)}</span>
                            {busyText ? (
                                <button
                                    type="button"
                                    className="so-btn"
                                    style={{ height: 22, padding: '0 8px', fontSize: 11 }}
                                    onClick={() => {
                                        abortRef.current?.abort();
                                        setBusyText('');
                                        setBusyRegions([]);
                                        showNotice('已取消本次任务。');
                                    }}
                                >
                                    取消
                                </button>
                            ) : !detecting && notice ? (
                                <button type="button" style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', display: 'inline-flex' }} onClick={() => setNotice('')}>
                                    <X size={12} />
                                </button>
                            ) : null}
                        </div>
                    ) : null}

                    {activeEntry ? (
                        <>
                            {/* 左侧简约工具条 */}
                            <div className="so-tool-rail">
                                <button
                                    type="button"
                                    className={`so-rail-btn${layerPanelOpen ? ' is-active' : ''}`}
                                    title="显示/隐藏图层面板"
                                    onClick={() => setLayerPanelOpen((v) => !v)}
                                >
                                    <Layers size={16} />
                                </button>
                                <button
                                    type="button"
                                    className={`so-rail-btn${!explodeMode && toolMode === 'select' ? ' is-active' : ''}`}
                                    title="选择识别对象"
                                    onClick={() => {
                                        setExplodeMode(false);
                                        setToolMode('select');
                                    }}
                                >
                                    <MousePointer2 size={16} />
                                </button>
                                <button
                                    type="button"
                                    className={`so-rail-btn${!explodeMode && toolMode === 'marquee' ? ' is-active' : ''}`}
                                    title="手动框选自定义区域"
                                    onClick={() => {
                                        setExplodeMode(false);
                                        setToolMode('marquee');
                                        setSelectedSegId(null);
                                    }}
                                >
                                    <SquareDashed size={16} />
                                </button>
                                <button
                                    type="button"
                                    className={`so-rail-btn${explodeMode ? ' is-active' : ''}`}
                                    title="3D 爆炸分层视图"
                                    onClick={() => {
                                        setExplodeMode((v) => !v);
                                        setCompareOpen(false);
                                    }}
                                >
                                    <Box size={16} />
                                </button>
                            </div>

                            {/* 60fps 零卡顿 3D 爆炸分层视图 OR 2D 智能对象编辑画板 */}
                            {explodeMode ? (
                                <div
                                    className="so-explode-stage"
                                    onWheel={(e) => {
                                        e.preventDefault();
                                        const factor = e.deltaY < 0 ? 1.08 : 0.92;
                                        explodeViewRef.current.zoom = Math.max(0.35, Math.min(2.2, explodeViewRef.current.zoom * factor));
                                        applyExplodeTransformDom();
                                    }}
                                    onPointerDown={(e) => {
                                        e.currentTarget.setPointerCapture(e.pointerId);
                                        const v = explodeViewRef.current;
                                        explodeDragRef.current = { x: e.clientX, y: e.clientY, yaw: v.yaw, pitch: v.pitch, moved: false };
                                    }}
                                    onPointerMove={(e) => {
                                        const d = explodeDragRef.current;
                                        if (!d) return;
                                        const dx = e.clientX - d.x;
                                        const dy = e.clientY - d.y;
                                        if (Math.hypot(dx, dy) > 3) d.moved = true;
                                        explodeViewRef.current.yaw = Math.max(-75, Math.min(75, d.yaw + dx * 0.28));
                                        explodeViewRef.current.pitch = Math.max(-50, Math.min(50, d.pitch - dy * 0.22));
                                        applyExplodeTransformDom();
                                    }}
                                    onPointerUp={() => { explodeDragRef.current = null; }}
                                >
                                    <div
                                        ref={explodeSceneRef}
                                        className="so-explode-scene"
                                        style={{
                                            width: frameBox.w,
                                            height: frameBox.h,
                                            transform: `scale3d(${explodeViewRef.current.zoom}, ${explodeViewRef.current.zoom}, ${explodeViewRef.current.zoom}) rotateX(${explodeViewRef.current.pitch}deg) rotateY(${explodeViewRef.current.yaw}deg)`,
                                        }}
                                    >
                                        {splitLayers.length > 0 ? (
                                            splitLayers.filter((l) => l.visible).map((layer, i, arr) => {
                                                const mid = (arr.length - 1) / 2;
                                                const scaleX = frameBox.w / Math.max(1, activeEntry.width);
                                                const scaleY = frameBox.h / Math.max(1, activeEntry.height);
                                                return (
                                                    <div
                                                        key={layer.id}
                                                        className={`so-explode-plane${selectedLayerId === layer.id ? ' is-selected' : ''}`}
                                                        style={{
                                                            left: layer.x * scaleX,
                                                            top: layer.y * scaleY,
                                                            width: layer.width * scaleX,
                                                            height: layer.height * scaleY,
                                                            transform: `translateZ(${(i - mid) * explodeDepth}px)`,
                                                        }}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            if (!explodeDragRef.current?.moved) setSelectedLayerId(layer.id);
                                                        }}
                                                    >
                                                        <img src={layer.url} alt={layer.name} />
                                                        <span className="so-explode-tag">{layer.name}</span>
                                                    </div>
                                                );
                                            })
                                        ) : (
                                            <>
                                                <div
                                                    className="so-explode-plane"
                                                    style={{ inset: 0, transform: `translateZ(${-explodeDepth * 0.6}px)` }}
                                                >
                                                    <img src={activeEntry.url} alt="底图" style={{ borderRadius: 10 }} />
                                                    <span className="so-explode-tag">原图底板</span>
                                                </div>
                                                {segments.map((seg, i) => {
                                                    const [y1, x1, y2, x2] = seg.box;
                                                    return (
                                                        <div
                                                            key={seg.id}
                                                            className={`so-explode-plane is-seg-card${selectedSegId === seg.id ? ' is-selected' : ''}`}
                                                            style={{
                                                                top: `${y1 / 10}%`,
                                                                left: `${x1 / 10}%`,
                                                                width: `${(x2 - x1) / 10}%`,
                                                                height: `${(y2 - y1) / 10}%`,
                                                                transform: `translateZ(${(i + 1) * explodeDepth}px)`,
                                                            }}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                if (!explodeDragRef.current?.moved) {
                                                                    setSelectedSegId(seg.id);
                                                                    setExplodeMode(false);
                                                                }
                                                            }}
                                                        >
                                                            <span className="so-explode-tag">{seg.label}</span>
                                                        </div>
                                                    );
                                                })}
                                            </>
                                        )}
                                    </div>
                                    <div className="so-explode-dock" onPointerDown={(e) => e.stopPropagation()}>
                                        <span>深度间距</span>
                                        <input
                                            type="range"
                                            className="so-mini-slider"
                                            min={0}
                                            max={120}
                                            value={explodeDepth}
                                            onChange={(e) => setExplodeDepth(Number(e.target.value))}
                                        />
                                        <span>{explodeDepth}px</span>
                                        <button
                                            type="button"
                                            className="so-btn"
                                            style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                                            onClick={() => {
                                                explodeViewRef.current = { yaw: 30, pitch: -10, zoom: 0.85 };
                                                applyExplodeTransformDom();
                                            }}
                                        >
                                            <Maximize2 size={11} />
                                            重置视角
                                        </button>
                                    </div>
                                </div>
                            ) : (
                            <div
                                ref={frameRef}
                                className="so-canvas-frame"
                                style={{
                                    width: frameBox.w,
                                    height: frameBox.h,
                                    cursor: toolMode === 'marquee' ? 'crosshair' : 'default',
                                }}
                                onPointerDown={handleFramePointerDown}
                                onPointerMove={handleFramePointerMove}
                                onPointerUp={handleFramePointerUp}
                            >
                                <img src={activeEntry.url} alt={activeEntry.label} className="so-canvas-img" />

                                {/* 自动识图扫描动画与右下角徽标 */}
                                {detecting && !busyText ? (
                                    <>
                                        <div className="so-detect-scan" />
                                        <div className="so-detect-badge">
                                            <Loader2 size={12} className="animate-spin" />
                                            <span>正在检测对象…</span>
                                        </div>
                                    </>
                                ) : null}

                                {/* AI 修改中：若有局部对象框，仅在被修改的区域上播放扫光动画；纯全局修改才覆盖整图 */}
                                {busyText && busyRegions.length > 0 ? (
                                    busyRegions.map((reg, idx) => {
                                        const [y1, x1, y2, x2] = reg.box;
                                        return (
                                            <div
                                                key={`busy-reg-${idx}`}
                                                className="so-region-busy"
                                                style={{
                                                    top: `${y1 / 10}%`,
                                                    left: `${x1 / 10}%`,
                                                    width: `${(x2 - x1) / 10}%`,
                                                    height: `${(y2 - y1) / 10}%`,
                                                }}
                                                onPointerDown={(e) => e.stopPropagation()}
                                            >
                                                <div className="so-shimmer-beam" />
                                                <div className="so-region-busy-pill">
                                                    <Loader2 size={12} className="animate-spin" />
                                                    <span>修改中 {busyElapsedSec.toFixed(1)}s</span>
                                                </div>
                                            </div>
                                        );
                                    })
                                ) : busyText ? (
                                    <div className="so-busy-overlay" onPointerDown={(e) => e.stopPropagation()}>
                                        <div className="so-shimmer-beam" />
                                        <div className="so-busy-card">
                                            <div className="so-busy-spinner" />
                                            <div className="so-busy-title">{busyText}</div>
                                            <div className="so-busy-sub">已耗时 {busyElapsedSec.toFixed(1)}s</div>
                                        </div>
                                    </div>
                                ) : null}

                                {/* 分屏对比覆盖原图 */}
                                {compareOpen && originalEntry ? (
                                    <>
                                        <img
                                            src={originalEntry.url}
                                            alt="原图"
                                            className="so-canvas-img"
                                            style={{
                                                position: 'absolute',
                                                inset: 0,
                                                clipPath: `inset(0 ${100 - comparePct}% 0 0)`,
                                            }}
                                        />
                                        <div
                                            style={{
                                                position: 'absolute',
                                                top: 0,
                                                bottom: 0,
                                                left: `${comparePct}%`,
                                                width: 2,
                                                background: '#fff',
                                                zIndex: 45,
                                                cursor: 'ew-resize',
                                                boxShadow: '0 0 8px rgba(0,0,0,0.6)',
                                            }}
                                            onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }}
                                            onPointerMove={(e) => {
                                                if (e.buttons !== 1 || !frameRef.current) return;
                                                const r = frameRef.current.getBoundingClientRect();
                                                setComparePct(Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)));
                                            }}
                                        />
                                    </>
                                ) : null}

                                {/* 已添加但未应用的改色/局部修改芯片（像原版 Flow 一样直接钉在对应物体上！） */}
                                {!compareOpen && !busyText ? pendingOps.map((op) => {
                                    const box = op.kind === 'move' ? op.targetBox : op.segment.box;
                                    const cxPct = (box[1] + box[3]) / 20;
                                    const cyPct = (box[0] + box[2]) / 20;
                                    return (
                                        <div
                                            key={`pin-${op.id}`}
                                            className="so-pinned-chip"
                                            style={{ left: `${cxPct}%`, top: `${cyPct}%` }}
                                            onPointerDown={(e) => e.stopPropagation()}
                                        >
                                            <span>{op.segment.label}:</span>
                                            {op.kind === 'color' ? (
                                                <>
                                                    <span className="so-pin-swatch" style={{ background: op.hex }} />
                                                    <span>{op.hex.toUpperCase()}</span>
                                                </>
                                            ) : op.kind === 'remove' ? (
                                                <span>移除</span>
                                            ) : op.kind === 'move' ? (
                                                <span>已变换</span>
                                            ) : (
                                                <span>{op.prompt.slice(0, 10)}</span>
                                            )}
                                            <button
                                                type="button"
                                                className="so-pin-close"
                                                title="取消此项修改"
                                                onClick={() => setPendingOps((prev) => prev.filter((x) => x.id !== op.id))}
                                            >
                                                <X size={11} />
                                            </button>
                                        </div>
                                    );
                                }) : null}

                                {/* 已识别对象透明热区 */}
                                {!compareOpen && toolMode === 'select' ? segments.map((seg) => {
                                    if (seg.id === selectedSegId) return null;
                                    const [y1, x1, y2, x2] = seg.box;
                                    const isHov = hoveredSegId === seg.id;
                                    return (
                                        <button
                                            key={seg.id}
                                            type="button"
                                            className={`so-segment-box${isHov ? ' is-hovered' : ''}`}
                                            style={{
                                                top: `${y1 / 10}%`,
                                                left: `${x1 / 10}%`,
                                                width: `${(x2 - x1) / 10}%`,
                                                height: `${(y2 - y1) / 10}%`,
                                            }}
                                            onMouseEnter={() => setHoveredSegId(seg.id)}
                                            onMouseLeave={() => setHoveredSegId((cur) => (cur === seg.id ? null : cur))}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setSelectedSegId(seg.id);
                                                setTransformDraft(null);
                                                setPopoverTab('edit');
                                                setSegPrompt('');
                                                setSegRefUrl('');
                                            }}
                                        >
                                            {isHov ? <span className="so-segment-label">{seg.label}</span> : null}
                                        </button>
                                    );
                                }) : null}

                                {/* 手动框选绘制预览 */}
                                {marqueeDraft ? (
                                    <div
                                        style={{
                                            position: 'absolute',
                                            left: `${Math.min(marqueeDraft.x0, marqueeDraft.x1) * 100}%`,
                                            top: `${Math.min(marqueeDraft.y0, marqueeDraft.y1) * 100}%`,
                                            width: `${Math.abs(marqueeDraft.x1 - marqueeDraft.x0) * 100}%`,
                                            height: `${Math.abs(marqueeDraft.y1 - marqueeDraft.y0) * 100}%`,
                                            border: '2px dashed #ffffff',
                                            background: 'rgba(255,255,255,0.12)',
                                            borderRadius: 10,
                                            pointerEvents: 'none',
                                        }}
                                    />
                                ) : null}

                                {/* 变换时的原位置虚线轮廓 */}
                                {isTransforming && selectedSegment ? (
                                    <div
                                        style={{
                                            position: 'absolute',
                                            top: `${selectedSegment.box[0] / 10}%`,
                                            left: `${selectedSegment.box[1] / 10}%`,
                                            width: `${(selectedSegment.box[3] - selectedSegment.box[1]) / 10}%`,
                                            height: `${(selectedSegment.box[2] - selectedSegment.box[0]) / 10}%`,
                                            border: '1.5px dashed rgba(255,255,255,0.65)',
                                            borderRadius: 12,
                                            pointerEvents: 'none',
                                            zIndex: 28,
                                        }}
                                    />
                                ) : null}

                                {/* 选中对象的玻璃变换框 + 4 角缩放手柄 + 底部旋转手柄 */}
                                {!compareOpen && selectedSegment && activeTransformBox ? (
                                    <>
                                        <div
                                            className="so-transform-box"
                                            style={{
                                                top: `${activeTransformBox[0] / 10}%`,
                                                left: `${activeTransformBox[1] / 10}%`,
                                                width: `${(activeTransformBox[3] - activeTransformBox[1]) / 10}%`,
                                                height: `${(activeTransformBox[2] - activeTransformBox[0]) / 10}%`,
                                                transform: `rotate(${activeTransformRot}deg)`,
                                            }}
                                            onPointerDown={(e) => startTransformDrag(e, selectedSegment, 'move')}
                                            onPointerMove={(e) => moveTransformDrag(e, selectedSegment)}
                                            onPointerUp={endTransformDrag}
                                            onPointerCancel={endTransformDrag}
                                        >
                                            <div className="so-corner-handle" style={{ left: '0%', top: '0%' }} onPointerDown={(e) => startTransformDrag(e, selectedSegment, 'scale', 'tl')} onPointerMove={(e) => moveTransformDrag(e, selectedSegment)} onPointerUp={endTransformDrag} />
                                            <div className="so-corner-handle" style={{ left: '100%', top: '0%' }} onPointerDown={(e) => startTransformDrag(e, selectedSegment, 'scale', 'tr')} onPointerMove={(e) => moveTransformDrag(e, selectedSegment)} onPointerUp={endTransformDrag} />
                                            <div className="so-corner-handle" style={{ left: '0%', top: '100%' }} onPointerDown={(e) => startTransformDrag(e, selectedSegment, 'scale', 'bl')} onPointerMove={(e) => moveTransformDrag(e, selectedSegment)} onPointerUp={endTransformDrag} />
                                            <div className="so-corner-handle" style={{ left: '100%', top: '100%' }} onPointerDown={(e) => startTransformDrag(e, selectedSegment, 'scale', 'br')} onPointerMove={(e) => moveTransformDrag(e, selectedSegment)} onPointerUp={endTransformDrag} />
                                            <div className="so-rotate-stem" />
                                            <div
                                                className="so-rotate-knob"
                                                title="拖拽旋转（15° 自动吸附）"
                                                onPointerDown={(e) => startTransformDrag(e, selectedSegment, 'rotate')}
                                                onPointerMove={(e) => moveTransformDrag(e, selectedSegment)}
                                                onPointerUp={endTransformDrag}
                                            />
                                        </div>

                                        {/* 变换确认条 OR 悬浮四合一编辑气泡 */}
                                        <div
                                            className="so-popover"
                                            style={{
                                                left: `${Math.max(22, Math.min(78, (activeTransformBox[1] + activeTransformBox[3]) / 20))}%`,
                                                ...(popoverPlaceBelow
                                                    ? { top: `calc(${activeTransformBox[2] / 10}% + 38px)` }
                                                    : { bottom: `calc(${100 - activeTransformBox[0] / 10}% + 12px)` }),
                                            }}
                                            onPointerDown={(e) => e.stopPropagation()}
                                        >
                                            {isTransforming && transformDraft ? (
                                                <div className="so-mode-pills">
                                                    <button
                                                        type="button"
                                                        className="so-btn so-btn-primary"
                                                        onClick={() => {
                                                            const moveOp: SegmentEditOp = {
                                                                id: `op-${crypto.randomUUID()}`,
                                                                kind: 'move',
                                                                segment: selectedSegment,
                                                                targetBox: transformDraft.box,
                                                                rotationDeg: transformDraft.rotationDeg,
                                                            };
                                                            void executeObjectEdits([...pendingOps, moveOp]);
                                                        }}
                                                    >
                                                        <Check size={13} />
                                                        完成变换
                                                    </button>
                                                    <button type="button" className="so-btn" onClick={() => setTransformDraft(null)}>
                                                        取消
                                                    </button>
                                                </div>
                                            ) : (
                                                <>
                                                    <div className="so-mode-pills">
                                                        <button
                                                            type="button"
                                                            className={`so-mode-pill${popoverTab === 'edit' ? ' is-active' : ''}`}
                                                            title="编辑对象"
                                                            onClick={() => setPopoverTab('edit')}
                                                        >
                                                            <Pencil size={15} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className={`so-mode-pill${popoverTab === 'extract' ? ' is-active' : ''}`}
                                                            title="提取透明物体 / 移除背景"
                                                            onClick={() => setPopoverTab('extract')}
                                                        >
                                                            <UserSquare2 size={15} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className={`so-mode-pill${popoverTab === 'color' ? ' is-active' : ''}`}
                                                            title="修改颜色"
                                                            onClick={() => setPopoverTab('color')}
                                                        >
                                                            <Palette size={15} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="so-mode-pill is-danger"
                                                            title={`立即移除「${selectedSegment.label}」`}
                                                            onClick={() => {
                                                                const rmOp: SegmentEditOp = { id: `op-${crypto.randomUUID()}`, kind: 'remove', segment: selectedSegment };
                                                                void executeObjectEdits([...pendingOps, rmOp]);
                                                            }}
                                                        >
                                                            <Trash2 size={15} />
                                                        </button>
                                                    </div>

                                                    {popoverTab === 'edit' ? (
                                                        <div className="so-popover-card">
                                                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                                                                <textarea
                                                                    className="so-popover-textarea"
                                                                    placeholder={`请描述对「${selectedSegment.label}」进行的更改`}
                                                                    value={segPrompt}
                                                                    onChange={(e) => setSegPrompt(e.target.value)}
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === 'Enter' && !e.shiftKey && segPrompt.trim()) {
                                                                            e.preventDefault();
                                                                            const editOp: SegmentEditOp = {
                                                                                id: `op-${crypto.randomUUID()}`,
                                                                                kind: 'prompt',
                                                                                segment: selectedSegment,
                                                                                prompt: segPrompt.trim(),
                                                                                refImageUrl: segRefUrl || undefined,
                                                                            };
                                                                            setSegPrompt('');
                                                                            setSegRefUrl('');
                                                                            void executeObjectEdits([...pendingOps, editOp]);
                                                                        }
                                                                    }}
                                                                />
                                                                <button
                                                                    type="button"
                                                                    style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', padding: 2 }}
                                                                    onClick={() => setSelectedSegId(null)}
                                                                >
                                                                    <X size={14} />
                                                                </button>
                                                            </div>
                                                            <div className="so-popover-foot">
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                                    <button
                                                                        type="button"
                                                                        className="so-round-icon"
                                                                        title="附加局部参考图"
                                                                        onClick={() => segRefUploadRef.current?.click()}
                                                                    >
                                                                        <Plus size={14} />
                                                                    </button>
                                                                    {segRefUrl ? (
                                                                        <span style={{ fontSize: 11, opacity: 0.78, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                                                            已附参考图
                                                                            <X size={11} style={{ cursor: 'pointer' }} onClick={() => setSegRefUrl('')} />
                                                                        </span>
                                                                    ) : null}
                                                                </div>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                                    <button
                                                                        type="button"
                                                                        className="so-btn"
                                                                        style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                                                                        disabled={!segPrompt.trim() || pendingOps.length >= MAX_PENDING_EDITS}
                                                                        title="先暂存到队列，稍后多对象一起提交"
                                                                        onClick={() => {
                                                                            if (enqueueOp({
                                                                                id: `op-${crypto.randomUUID()}`,
                                                                                kind: 'prompt',
                                                                                segment: selectedSegment,
                                                                                prompt: segPrompt.trim(),
                                                                                refImageUrl: segRefUrl || undefined,
                                                                            })) {
                                                                                setSegPrompt('');
                                                                                setSegRefUrl('');
                                                                                setSelectedSegId(null);
                                                                            }
                                                                        }}
                                                                    >
                                                                        暂存
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="so-round-icon is-submit"
                                                                        disabled={!segPrompt.trim() || Boolean(busyText)}
                                                                        title="立即发送 API 执行修改"
                                                                        onClick={() => {
                                                                            const editOp: SegmentEditOp = {
                                                                                id: `op-${crypto.randomUUID()}`,
                                                                                kind: 'prompt',
                                                                                segment: selectedSegment,
                                                                                prompt: segPrompt.trim(),
                                                                                refImageUrl: segRefUrl || undefined,
                                                                            };
                                                                            setSegPrompt('');
                                                                            setSegRefUrl('');
                                                                            void executeObjectEdits([...pendingOps, editOp]);
                                                                        }}
                                                                    >
                                                                        <ArrowRight size={14} />
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ) : popoverTab === 'extract' ? (
                                                        <div className="so-popover-card">
                                                            <button
                                                                type="button"
                                                                className={`so-extract-opt${extractChoice === 'extract' ? ' is-active' : ''}`}
                                                                onClick={() => setExtractChoice('extract')}
                                                            >
                                                                <span>提取「{selectedSegment.label}」透明图</span>
                                                                <span style={{ fontSize: 10, opacity: 0.65 }}>透明 PNG</span>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className={`so-extract-opt${extractChoice === 'remove-bg' ? ' is-active' : ''}`}
                                                                onClick={() => setExtractChoice('remove-bg')}
                                                            >
                                                                <span>移除整图背景</span>
                                                                <span style={{ fontSize: 10, opacity: 0.65 }}>透明 PNG</span>
                                                            </button>
                                                            <div className="so-popover-foot">
                                                                <span style={{ fontSize: 11, opacity: 0.6 }}>点击立即独立生成</span>
                                                                <button
                                                                    type="button"
                                                                    className="so-btn so-btn-primary"
                                                                    style={{ height: 28 }}
                                                                    disabled={Boolean(busyText)}
                                                                    onClick={handleImmediateExtract}
                                                                >
                                                                    立即提取
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="so-popover-card">
                                                            <div className="so-color-grid">
                                                                {COLOR_SWATCH_PRESETS.map((hex) => (
                                                                    <button
                                                                        key={hex}
                                                                        type="button"
                                                                        className={`so-color-swatch${colorHex.toLowerCase() === hex.toLowerCase() ? ' is-active' : ''}`}
                                                                        style={{ background: hex }}
                                                                        onClick={() => setColorHex(hex)}
                                                                    />
                                                                ))}
                                                            </div>
                                                            <div className="so-popover-foot">
                                                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                                                                    <input type="color" value={colorHex} onChange={(e) => setColorHex(e.target.value)} style={{ width: 22, height: 22, border: 'none', background: 'none', cursor: 'pointer' }} />
                                                                    <span>{colorHex.toUpperCase()}</span>
                                                                </label>
                                                                <button
                                                                    type="button"
                                                                    className="so-btn so-btn-primary"
                                                                    style={{ height: 28 }}
                                                                    disabled={Boolean(busyText)}
                                                                    onClick={() => {
                                                                        // 遵循原版 Flow 改色逻辑：先在对象上钉入颜色标签，允许继续改色或点击底部「应用更改」
                                                                        const colOp: SegmentEditOp = { id: `op-${crypto.randomUUID()}`, kind: 'color', segment: selectedSegment, hex: colorHex };
                                                                        setPendingOps((prev) => {
                                                                            const filtered = prev.filter((o) => !(o.kind === 'color' && o.segment.id === selectedSegment.id));
                                                                            if (filtered.length >= MAX_PENDING_EDITS) {
                                                                                showNotice(`最多同时暂存 ${MAX_PENDING_EDITS} 项更改`);
                                                                                return prev;
                                                                            }
                                                                            return [...filtered, colOp];
                                                                        });
                                                                        setSelectedSegId(null);
                                                                    }}
                                                                >
                                                                    完成
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    </>
                                ) : null}
                            </div>
                            )}

                            {/* 仅在用户主动「暂存」多项修改时，底部轻提示暂存芯片与统一提交按钮（平时保持极简无底部栏） */}
                            {pendingOps.length > 0 ? (
                                <div className="so-bottom-dock">
                                    <div className="so-chips-row">
                                        {pendingOps.map((op) => (
                                            <div key={op.id} className="so-edit-chip">
                                                {op.kind === 'color' ? (
                                                    <span style={{ width: 10, height: 10, borderRadius: '50%', background: op.hex, display: 'inline-block' }} />
                                                ) : null}
                                                <span>
                                                    {op.kind === 'prompt' && `${op.segment.label}：${op.prompt.slice(0, 14)}`}
                                                    {op.kind === 'color' && `改色「${op.segment.label}」→ ${op.hex}`}
                                                    {op.kind === 'remove' && `移除「${op.segment.label}」`}
                                                    {op.kind === 'move' && `变换「${op.segment.label}」${op.rotationDeg ? `(${op.rotationDeg}°)` : ''}`}
                                                </span>
                                                <button
                                                    type="button"
                                                    style={{ background: 'none', border: 'none', color: 'inherit', opacity: 0.7, cursor: 'pointer', display: 'inline-flex', padding: 0 }}
                                                    onClick={() => setPendingOps((prev) => prev.filter((x) => x.id !== op.id))}
                                                >
                                                    <X size={12} />
                                                </button>
                                            </div>
                                        ))}
                                        <button
                                            type="button"
                                            className="so-btn so-btn-primary"
                                            style={{ height: 28, padding: '0 14px' }}
                                            disabled={Boolean(busyText)}
                                            onClick={() => void handleRunQueuedEdits()}
                                        >
                                            <Check size={13} />
                                            应用 {pendingOps.length} 项更改
                                        </button>
                                    </div>
                                </div>
                            ) : null}
                        </>
                    ) : (
                        <div className="so-empty-card">
                            <ScanSearch size={32} style={{ opacity: 0.78 }} />
                            <div style={{ fontSize: 15, fontWeight: 600 }}>智能对象编辑</div>
                            <div style={{ fontSize: 12.5, opacity: 0.65, lineHeight: 1.6 }}>
                                上传图片后将由看图模型自动识别画面中的每个独立物体，悬停高亮、点击弹出四合一编辑气泡（改内容 / 提取透明图 / 改颜色 / 移除 / 拖拽移动缩放旋转），支持 Flow 与全生图渠道。
                            </div>
                            <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
                                <button type="button" className="so-btn so-btn-primary" onClick={() => mainUploadRef.current?.click()}>
                                    <Upload size={13} />
                                    上传本地图片
                                </button>
                                <button type="button" className="so-btn" onClick={() => setGalleryOpen(true)}>
                                    <Images size={13} />
                                    从画布/历史选图
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {/* 右侧历史版本条 */}
                {entries.length > 0 ? (
                    <aside className="so-history-rail">
                        <div style={{ fontSize: 10.5, opacity: 0.58, textAlign: 'center' }}>历史 ({entries.length})</div>
                        {entries.map((entry) => (
                            <div
                                key={entry.id}
                                className={`so-hist-item${activeEntry?.id === entry.id ? ' is-active' : ''}`}
                                title={entry.label}
                                onClick={() => {
                                    setActiveEntryId(entry.id);
                                    setSegments(entry.segments || []);
                                    setSelectedSegId(null);
                                    setTransformDraft(null);
                                    setPendingOps([]);
                                }}
                            >
                                <img src={entry.url} alt={entry.label} />
                                <span className="so-hist-tag">{entry.label}</span>
                            </div>
                        ))}
                    </aside>
                ) : null}
            </div>

            {/* 画布/历史选图弹窗 */}
            {galleryOpen ? (
                <div className="so-modal-backdrop" onClick={() => setGalleryOpen(false)}>
                    <div className="so-modal" onClick={(e) => e.stopPropagation()}>
                        <div style={{ padding: '12px 16px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: 13.5, fontWeight: 600 }}>从当前画布与历史记录选择图片</span>
                            <button type="button" className="so-btn" onClick={() => setGalleryOpen(false)}><X size={13} />关闭</button>
                        </div>
                        <div style={{ padding: 14, overflowY: 'auto' }}>
                            {galleryAssets.length === 0 ? (
                                <div style={{ padding: 32, textAlign: 'center', opacity: 0.6, fontSize: 12 }}>当前画布和历史记录暂无图片</div>
                            ) : (
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
                                    {galleryAssets.map((a) => {
                                        const thumb = a.thumbnail || '';
                                        if (!thumb) return null;
                                        return (
                                            <div
                                                key={a.id}
                                                style={{ aspectRatio: '1/1', borderRadius: 10, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.12)', cursor: 'pointer' }}
                                                onClick={() => {
                                                    setGalleryOpen(false);
                                                    void loadImageIntoEditor(thumb, (a.name || '画布图片').slice(0, 10));
                                                }}
                                            >
                                                <img src={thumb} alt={a.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            ) : null}
        </div>,
        host,
    );
};

export default SmartObjectEditWorkspace;
