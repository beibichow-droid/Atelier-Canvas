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
    ArrowDown,
    ArrowLeft,
    ArrowUp,
    Brush,
    ChevronDown,
    ChevronRight,
    Copy,
    Download,
    Film,
    FlipHorizontal2,
    FlipVertical2,
    Images,
    Loader2,
    PanelLeft,
    Pause,
    Play,
    RotateCw,
    Scissors,
    Send,
    Sparkles,
    SquareDashed,
    Trash2,
    Undo2,
    Upload,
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
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { motionCanvasAssets, motionHistoryAsset, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { loadHtmlImage } from '../imageExtract/imageExtractEngine';
import { hasImageTransparency } from '../imageBrush/imageBrushEngine';
import { probeFlowChannelConnection } from '../blueprintEditor/blueprintService';
import {
    COLLAGE_BG_OPTIONS,
    COLLAGE_FLOW_RES_KEY,
    COLLAGE_FLOW_THINKING_KEY,
    COLLAGE_MODEL_KEY,
    COLLAGE_RATIO_PRESETS,
    DEFAULT_COLLAGE_ANIM,
    PAPER_COLOR_PRESETS,
    PEGBOARD_COLOR_PRESETS,
    type CollageAnimationConfig,
    type CollageAnimMode,
    type CollageBgMode,
    type CollageCutoutAsset,
    type CollageItem,
    type CollagePhotoAsset,
    type CollageRatioId,
    type CollageSplitMode,
    type StaccatoStyle,
} from './collageTypes';
import {
    createCollageKitAssets,
    createStarterCollageItems,
    createStarterPhotosAndCutouts,
} from './collageAssets';
import {
    clusterBrushStrokes,
    cropRegionForAiCutout,
    ensureAlphaMask,
    extractCollageLassoCutout,
    hitTestCollageItem,
    renderCollageBackground,
    renderOrganicTornBorder,
    splitCollageItemByStroke,
    type BrushStrokeBox,
} from './collageEffects';
import {
    computeCollageAnimDuration,
    evaluateCollageItemAnim,
    exportCollageGif,
    exportCollageVideo,
    renderCollageFrameToCanvas,
} from './collageAnimation';
import {
    extractCollageCutoutWithAi,
    saveCollagePngAsHistory,
    type CollageAiContext,
} from './collageService';
import './collageStudio.css';

interface CollageStudioWorkspaceProps {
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
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
    });
}

export const CollageStudioWorkspace: React.FC<CollageStudioWorkspaceProps> = ({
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

    // 模型与 Flow 渠道（确保 Flow 模型始终可见 + 通用分辨率 + 思考档位 + 7x7 圆形状态点）
    const imageModels = useMemo(() => {
        const base = (apiConfigs || []).filter((c) => c.type === 'Image');
        return conversationMediaModels(base, 'image');
    }, [apiConfigs]);

    const [modelId, setModelId] = useState<string>(() => readStorage(COLLAGE_MODEL_KEY));
    const activeModel = useMemo(
        () => imageModels.find((m) => m.id === modelId) || imageModels[0] || null,
        [imageModels, modelId],
    );
    const activeModelId = activeModel?.id || '';
    const isFlowActive = isFlowWebModel(activeModelId);

    const [flowResolution, setFlowResolution] = useState<FlowImageSize>(() => {
        const saved = readStorage(COLLAGE_FLOW_RES_KEY);
        return (saved === '1K' || saved === '2K' || saved === '4K') ? saved : '1K';
    });
    const [flowThinking, setFlowThinking] = useState<FlowThinkingLevel>(() => {
        const saved = readStorage(COLLAGE_FLOW_THINKING_KEY);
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
        return resolutionOptions.some((o) => o.value === cur) ? cur : (resolutionOptions[0]?.value || '1K');
    }, [flowResolution, imageResolution, isFlowActive, resolutionOptions]);

    const showFlowThinking = useMemo(() => flowImageThinking(activeModelId), [activeModelId]);
    const [platformGroup, setPlatformGroup] = useState<string>(PLATFORM_GROUP_AUTO);
    const showGatewayPicker = useMemo(
        () => !isFlowActive && Boolean(activeModel) && shouldShowGatewayKeyPicker(activeModel || undefined, apiConfigManager.getGlobalBaseUrl()),
        [isFlowActive, activeModel],
    );
    const activePlatformGroup = platformGroup && platformGroup !== PLATFORM_GROUP_AUTO ? platformGroup : undefined;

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

    // 侧边栏与内置素材
    const [leftOpen, setLeftOpen] = useState(true);
    const [animOpen, setAnimOpen] = useState(false);
    const [openAcc, setOpenAcc] = useState<{ photos: boolean; cutouts: boolean; kit: boolean }>({
        photos: true,
        cutouts: true,
        kit: true,
    });

    const kitAssets = useMemo(() => createCollageKitAssets(), []);
    const initialMedia = useMemo(() => createStarterPhotosAndCutouts(), []);
    const [photos, setPhotos] = useState<CollagePhotoAsset[]>(initialMedia.photos);
    const [cutouts, setCutouts] = useState<CollageCutoutAsset[]>(initialMedia.cutouts);

    // 画布状态
    const [ratioId, setRatioId] = useState<CollageRatioId>('square');
    const ratioPreset = useMemo(
        () => COLLAGE_RATIO_PRESETS.find((r) => r.id === ratioId) || COLLAGE_RATIO_PRESETS[0],
        [ratioId],
    );
    const [bgMode, setBgMode] = useState<CollageBgMode>('paper');
    const [bgColor, setBgColor] = useState<string>('#D4AE4B');
    const [showColorPop, setShowColorPop] = useState(false);

    const [items, setItems] = useState<CollageItem[]>(() =>
        createStarterCollageItems(kitAssets, initialMedia.photos, initialMedia.cutouts),
    );
    const [undoStack, setUndoStack] = useState<CollageItem[][]>([]);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);

    // 异步生成手撕棉纸白边 & 预缓存 Alpha 掩码与图像
    const imageMapRef = useRef<Map<string, HTMLImageElement>>(new Map());
    useEffect(() => {
        let alive = true;
        items.forEach((item) => {
            if (item.hasBorder && !item.displayUrl) {
                renderOrganicTornBorder(item.srcUrl, item.borderSeed).then((url) => {
                    if (!alive) return;
                    setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, displayUrl: url } : it)));
                }).catch(() => { /* ignore */ });
            }
            const activeUrl = item.hasBorder && item.displayUrl ? item.displayUrl : item.srcUrl;
            void ensureAlphaMask(activeUrl);
            if (!imageMapRef.current.has(activeUrl)) {
                loadHtmlImage(activeUrl).then((img) => {
                    imageMapRef.current.set(activeUrl, img);
                }).catch(() => { /* ignore */ });
            }
        });
        return () => { alive = false; };
    }, [items]);

    // 渲染画布底纹
    const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
    useEffect(() => {
        const c = bgCanvasRef.current;
        if (!c) return;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        renderCollageBackground(ctx, bgMode, bgColor, ratioPreset.width, ratioPreset.height, false);
    }, [bgMode, bgColor, ratioPreset.width, ratioPreset.height]);

    // 视口缩放与平移
    const stageRef = useRef<HTMLDivElement | null>(null);
    const [fitScale, setFitScale] = useState(0.75);
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const update = () => {
            const aw = Math.max(200, el.clientWidth - 72);
            const ah = Math.max(200, el.clientHeight - 110);
            setFitScale(Math.min(aw / ratioPreset.width, ah / ratioPreset.height, 1));
        };
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, [ratioPreset.width, ratioPreset.height]);

    const effectiveScale = fitScale * zoom;

    // 动画状态
    const [anim, setAnim] = useState<CollageAnimationConfig>(DEFAULT_COLLAGE_ANIM);
    const [animPlaying, setAnimPlaying] = useState(true);
    const [animTime, setAnimTime] = useState(0);
    const animDuration = useMemo(() => computeCollageAnimDuration(anim, items.length), [anim, items.length]);

    useEffect(() => {
        if (anim.mode === 'off' || !animPlaying) return;
        let raf = 0;
        let last = performance.now();
        const tick = (now: number) => {
            const dt = (now - last) / 1000;
            last = now;
            setAnimTime((prev) => (prev + dt) % animDuration);
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [anim.mode, animPlaying, animDuration]);

    // 通知与忙状态
    const [busyText, setBusyText] = useState('');
    const [notice, setNotice] = useState('');
    const noticeTimerRef = useRef<number | null>(null);
    const showNotice = useCallback((msg: string) => {
        setNotice(msg);
        if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = window.setTimeout(() => setNotice(''), 3600);
    }, []);

    const commitItems = useCallback((updater: (prev: CollageItem[]) => CollageItem[]) => {
        setItems((prev) => {
            setUndoStack((stk) => [...stk.slice(-12), prev]);
            return updater(prev);
        });
    }, []);

    const handleUndo = useCallback(() => {
        setUndoStack((stk) => {
            if (stk.length === 0) return stk;
            const prev = stk[stk.length - 1];
            setItems(prev);
            return stk.slice(0, -1);
        });
    }, []);

    // 构造 AI 渠道上下文
    const buildAiCtx = useCallback((): CollageAiContext => {
        if (!activeModel) throw new Error('请先在顶部选择一个生图模型');
        return {
            imageConfig: activeModel,
            resolution: activeResolution,
            platformGroup: activePlatformGroup,
            flowResolution: (isFlowActive ? activeResolution : flowResolution) as FlowImageSize,
            flowThinking,
            runEditImage,
            onStage: (s) => setBusyText(s),
        };
    }, [activeModel, activeResolution, activePlatformGroup, isFlowActive, flowResolution, flowThinking, runEditImage]);

    // 添加素材到画布
    const addItemToCanvas = useCallback((
        spec: { name: string; url: string; width: number; height: number; kind: CollageItem['kind'] },
    ) => {
        const maxInit = spec.kind === 'tape' ? 230 : spec.kind === 'stamp' ? 210 : Math.min(ratioPreset.width, ratioPreset.height) * 0.44;
        const scaleFit = Math.min(1, maxInit / Math.max(spec.width, spec.height));
        const jitter = (Math.random() - 0.5) * 70;
        const newId = `cl-${crypto.randomUUID()}`;
        commitItems((prev) => {
            const maxZ = prev.reduce((m, it) => Math.max(m, it.zIndex), 0);
            const next: CollageItem = {
                id: newId,
                name: spec.name,
                srcUrl: spec.url,
                kind: spec.kind,
                x: ratioPreset.width / 2 + jitter,
                y: ratioPreset.height / 2 + jitter,
                width: Math.round(spec.width * scaleFit),
                height: Math.round(spec.height * scaleFit),
                scale: 1,
                rotation: spec.kind === 'tape' || spec.kind === 'stamp' ? Math.round((Math.random() - 0.5) * 18) : 0,
                zIndex: maxZ + 1,
                opacity: 1,
                flipH: false,
                flipV: false,
                hasBorder: spec.kind === 'photo',
                borderSeed: Math.floor(Math.random() * 9999),
            };
            return [...prev, next];
        });
        setSelectedIds([newId]);
    }, [commitItems, ratioPreset.width, ratioPreset.height]);

    // 画布实时 Cut / Tear 分割模式
    const [splitMode, setSplitMode] = useState<CollageSplitMode | null>(null);
    const splitCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const splitPointsRef = useRef<Array<{ x: number; y: number }>>([]);
    const splitDrawingRef = useRef(false);

    const selectedItems = useMemo(
        () => items.filter((it) => selectedIds.includes(it.id)),
        [items, selectedIds],
    );
    const primarySelected = selectedItems.length === 1 ? selectedItems[0] : null;

    // 画布指针交互（像素拾取 / 拖拽移动 / 四角缩放 / 顶部旋转吸附 / Alt 平移）
    const dragRef = useRef<{
        kind: 'move' | 'scale' | 'rotate' | 'pan';
        startClientX: number;
        startClientY: number;
        origPan: { x: number; y: number };
        origItems: Map<string, CollageItem>;
        targetId?: string;
        startDist?: number;
        startAngle?: number;
        pushedUndo?: boolean;
    } | null>(null);

    const boardRef = useRef<HTMLDivElement | null>(null);
    const clientToBoard = useCallback((clientX: number, clientY: number) => {
        const rect = boardRef.current?.getBoundingClientRect();
        if (!rect) return { x: 0, y: 0 };
        return {
            x: ((clientX - rect.left) / Math.max(1, rect.width)) * ratioPreset.width,
            y: ((clientY - rect.top) / Math.max(1, rect.height)) * ratioPreset.height,
        };
    }, [ratioPreset.width, ratioPreset.height]);

    const handleBoardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (splitMode) return;
        if (e.button === 1 || (e.button === 0 && e.altKey)) {
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = {
                kind: 'pan',
                startClientX: e.clientX,
                startClientY: e.clientY,
                origPan: { ...pan },
                origItems: new Map(),
            };
            return;
        }
        if (e.button !== 0) return;
        const pt = clientToBoard(e.clientX, e.clientY);
        const topDown = [...items].sort((a, b) => b.zIndex - a.zIndex);
        const hit = topDown.find((it) => hitTestCollageItem(pt.x, pt.y, it));
        if (!hit) {
            setSelectedIds([]);
            return;
        }
        let nextSel = selectedIds;
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
            nextSel = selectedIds.includes(hit.id)
                ? selectedIds.filter((id) => id !== hit.id)
                : [...selectedIds, hit.id];
            setSelectedIds(nextSel);
        } else if (!selectedIds.includes(hit.id)) {
            nextSel = [hit.id];
            setSelectedIds(nextSel);
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        const origMap = new Map<string, CollageItem>();
        items.forEach((it) => {
            if (nextSel.includes(it.id)) origMap.set(it.id, { ...it });
        });
        dragRef.current = {
            kind: 'move',
            startClientX: e.clientX,
            startClientY: e.clientY,
            origPan: { ...pan },
            origItems: origMap,
        };
    };

    const handleStartScale = (e: React.PointerEvent, item: CollageItem) => {
        e.stopPropagation();
        boardRef.current?.setPointerCapture(e.pointerId);
        const pt = clientToBoard(e.clientX, e.clientY);
        const startDist = Math.max(12, Math.hypot(pt.x - item.x, pt.y - item.y));
        dragRef.current = {
            kind: 'scale',
            startClientX: e.clientX,
            startClientY: e.clientY,
            origPan: { ...pan },
            origItems: new Map([[item.id, { ...item }]]),
            targetId: item.id,
            startDist,
        };
    };

    const handleStartRotate = (e: React.PointerEvent, item: CollageItem) => {
        e.stopPropagation();
        boardRef.current?.setPointerCapture(e.pointerId);
        const pt = clientToBoard(e.clientX, e.clientY);
        const startAngle = Math.atan2(pt.y - item.y, pt.x - item.x);
        dragRef.current = {
            kind: 'rotate',
            startClientX: e.clientX,
            startClientY: e.clientY,
            origPan: { ...pan },
            origItems: new Map([[item.id, { ...item }]]),
            targetId: item.id,
            startAngle,
        };
    };

    const handleBoardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const d = dragRef.current;
        if (!d) return;
        if (d.kind === 'pan') {
            setPan({
                x: d.origPan.x + (e.clientX - d.startClientX),
                y: d.origPan.y + (e.clientY - d.startClientY),
            });
            return;
        }
        if (!d.pushedUndo) {
            d.pushedUndo = true;
            setUndoStack((stk) => [...stk.slice(-12), items]);
        }
        if (d.kind === 'move') {
            const dx = (e.clientX - d.startClientX) / Math.max(0.1, effectiveScale);
            const dy = (e.clientY - d.startClientY) / Math.max(0.1, effectiveScale);
            setItems((prev) => prev.map((it) => {
                const orig = d.origItems.get(it.id);
                if (!orig) return it;
                return { ...it, x: orig.x + dx, y: orig.y + dy };
            }));
        } else if (d.kind === 'scale' && d.targetId && d.startDist) {
            const orig = d.origItems.get(d.targetId);
            if (!orig) return;
            const pt = clientToBoard(e.clientX, e.clientY);
            const curDist = Math.max(12, Math.hypot(pt.x - orig.x, pt.y - orig.y));
            const nextScale = Math.max(0.15, Math.min(4, orig.scale * (curDist / d.startDist)));
            setItems((prev) => prev.map((it) => (it.id === d.targetId ? { ...it, scale: nextScale } : it)));
        } else if (d.kind === 'rotate' && d.targetId && d.startAngle !== undefined) {
            const orig = d.origItems.get(d.targetId);
            if (!orig) return;
            const pt = clientToBoard(e.clientX, e.clientY);
            const curAngle = Math.atan2(pt.y - orig.y, pt.x - orig.x);
            let deg = orig.rotation + ((curAngle - d.startAngle) * 180) / Math.PI;
            // 0°/90°/180°/270° 附近 ±3° 自动吸附
            const snaps = [-180, -90, 0, 90, 180, 270];
            for (const s of snaps) {
                if (Math.abs(deg - s) <= 3) {
                    deg = s;
                    break;
                }
            }
            setItems((prev) => prev.map((it) => (it.id === d.targetId ? { ...it, rotation: deg } : it)));
        }
    };

    const handleBoardPointerUp = () => {
        dragRef.current = null;
    };

    // Cut / Tear 画布实时划切交互
    const handleSplitPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!splitMode || !primarySelected) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const pt = clientToBoard(e.clientX, e.clientY);
        splitDrawingRef.current = true;
        splitPointsRef.current = [pt];
    };

    const handleSplitPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!splitDrawingRef.current || !splitMode) return;
        const pt = clientToBoard(e.clientX, e.clientY);
        splitPointsRef.current.push(pt);
        const c = splitCanvasRef.current;
        if (!c) return;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.save();
        ctx.strokeStyle = splitMode === 'cut' ? '#ef4444' : '#faf5ea';
        ctx.lineWidth = splitMode === 'cut' ? 2.5 : 4;
        ctx.setLineDash(splitMode === 'cut' ? [8, 6] : [3, 4]);
        ctx.lineCap = 'round';
        ctx.beginPath();
        splitPointsRef.current.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
        ctx.restore();
    };

    const handleSplitPointerUp = async () => {
        if (!splitDrawingRef.current || !splitMode || !primarySelected) return;
        splitDrawingRef.current = false;
        const pts = [...splitPointsRef.current];
        splitPointsRef.current = [];
        const c = splitCanvasRef.current;
        c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
        if (pts.length < 3) return;
        setBusyText(splitMode === 'tear' ? '正在手撕棉纸纤维切口…' : '正在剪裁分割图层…');
        try {
            const pieces = await splitCollageItemByStroke(primarySelected, pts, splitMode);
            if (!pieces) {
                showNotice('划切线未穿过元素有效区域，请重新划过元素主体。');
            } else {
                commitItems((prev) => {
                    const maxZ = prev.reduce((m, it) => Math.max(m, it.zIndex), 0);
                    const rest = prev.filter((it) => it.id !== primarySelected.id);
                    const tagged = pieces.map((p, idx) => ({ ...p, zIndex: maxZ + idx + 1 }));
                    return [...rest, ...tagged];
                });
                setSelectedIds(pieces.map((p) => p.id));
                setSplitMode(null);
                showNotice(splitMode === 'tear' ? '手撕完成，已生成两片带纤维切口的拼贴碎片！' : '剪裁完成！');
            }
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // 快捷键（Ctrl+Z 撤销、Delete 删除、Ctrl+D 复制、Esc 退出剪裁/手撕）
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;
            if (e.key === 'Escape' && splitMode) {
                setSplitMode(null);
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                handleUndo();
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedIds.length > 0) {
                e.preventDefault();
                const copies: CollageItem[] = [];
                commitItems((prev) => {
                    let maxZ = prev.reduce((m, it) => Math.max(m, it.zIndex), 0);
                    prev.forEach((it) => {
                        if (selectedIds.includes(it.id)) {
                            copies.push({
                                ...it,
                                id: `cl-${crypto.randomUUID()}`,
                                x: it.x + 24,
                                y: it.y + 24,
                                zIndex: ++maxZ,
                            });
                        }
                    });
                    return [...prev, ...copies];
                });
                setSelectedIds(copies.map((c) => c.id));
                return;
            }
            if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length > 0) {
                e.preventDefault();
                commitItems((prev) => prev.filter((it) => !selectedIds.includes(it.id)));
                setSelectedIds([]);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [splitMode, handleUndo, selectedIds, commitItems]);

    // 底部检查器操作
    const updateSelected = (fn: (it: CollageItem) => CollageItem) => {
        if (selectedIds.length === 0) return;
        commitItems((prev) => prev.map((it) => (selectedIds.includes(it.id) ? fn(it) : it)));
    };

    const moveSelectedZ = (dir: 1 | -1) => {
        if (selectedIds.length === 0) return;
        commitItems((prev) => {
            const sorted = [...prev].sort((a, b) => a.zIndex - b.zIndex);
            if (dir === 1) {
                for (let i = sorted.length - 2; i >= 0; i--) {
                    if (selectedIds.includes(sorted[i].id) && !selectedIds.includes(sorted[i + 1].id)) {
                        const tmp = sorted[i];
                        sorted[i] = sorted[i + 1];
                        sorted[i + 1] = tmp;
                    }
                }
            } else {
                for (let i = 1; i < sorted.length; i++) {
                    if (selectedIds.includes(sorted[i].id) && !selectedIds.includes(sorted[i - 1].id)) {
                        const tmp = sorted[i];
                        sorted[i] = sorted[i - 1];
                        sorted[i - 1] = tmp;
                    }
                }
            }
            return sorted.map((it, idx) => ({ ...it, zIndex: idx + 1 }));
        });
    };

    // 文件上传：照片 / 透明贴纸
    const photoInputRef = useRef<HTMLInputElement | null>(null);
    const cutoutPngInputRef = useRef<HTMLInputElement | null>(null);

    const handleUploadPhotos = async (files: FileList | null) => {
        if (!files || files.length === 0) return;
        const added: CollagePhotoAsset[] = [];
        for (const f of Array.from(files)) {
            const url = await readFileAsDataUrl(f);
            const img = await loadHtmlImage(url);
            added.push({
                id: `photo-${crypto.randomUUID()}`,
                name: f.name.replace(/\.[^.]+$/, '').slice(0, 14) || '照片',
                url,
                width: img.naturalWidth || img.width || 600,
                height: img.naturalHeight || img.height || 600,
            });
        }
        setPhotos((prev) => [...added, ...prev]);
        showNotice(`已添加 ${added.length} 张照片到素材库。`);
    };

    const handleUploadCutoutPng = async (file: File) => {
        try {
            const url = await readFileAsDataUrl(file);
            const name = file.name.replace(/\.[^.]+$/, '').slice(0, 14) || '贴纸';
            const check = await hasImageTransparency(url);
            if (check.hasAlpha) {
                const next: CollageCutoutAsset = {
                    id: `cut-${crypto.randomUUID()}`,
                    name,
                    url,
                    width: check.width,
                    height: check.height,
                };
                setCutouts((prev) => [next, ...prev]);
                addItemToCanvas({ name, url, width: check.width, height: check.height, kind: 'cutout' });
                showNotice(`检测到透明通道，已将「${name}」直接入库并添加到画布。`);
                return;
            }
            // 不透明图自动调用 AI 提取前景
            setBusyText(`正在通过 AI 提取「${name}」透明前景…`);
            const ctx = buildAiCtx();
            const out = await extractCollageCutoutWithAi({
                sourceUrl: url,
                subjectClause: 'the main foreground object from the reference image',
                ctx,
            });
            const next: CollageCutoutAsset = {
                id: `cut-${crypto.randomUUID()}`,
                name,
                url: out.url,
                width: out.width,
                height: out.height,
            };
            setCutouts((prev) => [next, ...prev]);
            addItemToCanvas({ name, url: out.url, width: out.width, height: out.height, kind: 'cutout' });
            showNotice(`AI 前景提取完成，「${name}」已添加到画布。`);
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

    // 智能抠图弹窗（AI 荧光笔多目标聚类 1..6 + 本地剪刀套索）
    const [cutoutOpen, setCutoutOpen] = useState(false);
    const [cutoutSource, setCutoutSource] = useState<{ url: string; name: string } | null>(null);
    const [cutoutTab, setCutoutTab] = useState<'brush' | 'scissors'>('brush');
    const [cutoutBrushPx, setCutoutBrushPx] = useState<number>(38);
    const [cutoutText, setCutoutText] = useState('');
    const [brushStrokes, setBrushStrokes] = useState<BrushStrokeBox[]>([]);
    const lassoPtsRef = useRef<Array<{ x: number; y: number }>>([]);
    const cutoutCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const cutoutDrawingRef = useRef(false);
    const activeStrokeRef = useRef<BrushStrokeBox | null>(null);

    const clusters = useMemo(() => clusterBrushStrokes(brushStrokes), [brushStrokes]);

    const redrawCutoutOverlay = useCallback((strokes: BrushStrokeBox[], lassoPts?: Array<{ x: number; y: number }>) => {
        const c = cutoutCanvasRef.current;
        if (!c) return;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);

        if (cutoutTab === 'scissors' && lassoPts && lassoPts.length > 1) {
            ctx.strokeStyle = '#ff2aa4';
            ctx.fillStyle = 'rgba(255, 42, 164, 0.2)';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            lassoPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x * c.width, p.y * c.height) : ctx.lineTo(p.x * c.width, p.y * c.height)));
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            return;
        }

        const cls = clusterBrushStrokes(strokes);
        const colorByStrokeId = new Map<number, string>();
        cls.forEach((cl) => cl.strokeIds.forEach((id) => colorByStrokeId.set(id, cl.color)));

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const st of strokes) {
            const col = colorByStrokeId.get(st.id) || '#ff2aa4';
            ctx.strokeStyle = col;
            ctx.globalAlpha = 0.52;
            ctx.lineWidth = cutoutBrushPx;
            ctx.beginPath();
            st.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x * c.width, p.y * c.height) : ctx.lineTo(p.x * c.width, p.y * c.height)));
            ctx.stroke();
        }
        ctx.globalAlpha = 1;
        // 绘制聚类编号徽标 1..6
        for (const cl of cls) {
            const bx = ((cl.box.minX + cl.box.maxX) / 2) * c.width;
            const by = cl.box.minY * c.height;
            ctx.fillStyle = cl.color;
            ctx.beginPath();
            ctx.arc(bx, Math.max(16, by), 13, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#111';
            ctx.font = 'bold 13px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(cl.index), bx, Math.max(16, by));
        }
    }, [cutoutBrushPx, cutoutTab]);

    useEffect(() => {
        redrawCutoutOverlay(brushStrokes, lassoPtsRef.current);
    }, [brushStrokes, redrawCutoutOverlay]);

    const openCutoutModal = (photo?: CollagePhotoAsset) => {
        const target = photo || photos[0];
        if (!target) {
            showNotice('请先上传至少一张照片。');
            return;
        }
        setCutoutSource({ url: target.url, name: target.name });
        setBrushStrokes([]);
        lassoPtsRef.current = [];
        setCutoutText('');
        setCutoutOpen(true);
    };

    const handleCutoutPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const c = cutoutCanvasRef.current;
        if (!c) return;
        c.setPointerCapture(e.pointerId);
        const rect = c.getBoundingClientRect();
        const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
        cutoutDrawingRef.current = true;

        if (cutoutTab === 'scissors') {
            lassoPtsRef.current = [{ x: nx, y: ny }];
            redrawCutoutOverlay([], lassoPtsRef.current);
        } else {
            const st: BrushStrokeBox = {
                id: Date.now() + Math.random(),
                points: [{ x: nx, y: ny }],
                minX: nx,
                minY: ny,
                maxX: nx,
                maxY: ny,
            };
            activeStrokeRef.current = st;
            setBrushStrokes((prev) => [...prev, st]);
        }
    };

    const handleCutoutPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!cutoutDrawingRef.current) return;
        const c = cutoutCanvasRef.current;
        if (!c) return;
        const rect = c.getBoundingClientRect();
        const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));

        if (cutoutTab === 'scissors') {
            lassoPtsRef.current.push({ x: nx, y: ny });
            redrawCutoutOverlay([], lassoPtsRef.current);
        } else if (activeStrokeRef.current) {
            const cur = activeStrokeRef.current;
            cur.points.push({ x: nx, y: ny });
            if (nx < cur.minX) cur.minX = nx;
            if (ny < cur.minY) cur.minY = ny;
            if (nx > cur.maxX) cur.maxX = nx;
            if (ny > cur.maxY) cur.maxY = ny;
            setBrushStrokes((prev) => prev.map((s) => (s.id === cur.id ? { ...cur } : s)));
        }
    };

    const handleCutoutPointerUp = () => {
        cutoutDrawingRef.current = false;
        activeStrokeRef.current = null;
    };

    const handleRunCutout = async () => {
        if (!cutoutSource || busyText) return;
        try {
            if (cutoutTab === 'scissors') {
                if (lassoPtsRef.current.length < 3) {
                    showNotice('请先用剪刀圈选目标轮廓。');
                    return;
                }
                setBusyText('正在执行本地剪刀套索抠图…');
                const out = await extractCollageLassoCutout(cutoutSource.url, lassoPtsRef.current);
                const asset: CollageCutoutAsset = {
                    id: `cut-${crypto.randomUUID()}`,
                    name: `${cutoutSource.name}·剪刀`,
                    url: out.url,
                    width: out.width,
                    height: out.height,
                };
                setCutouts((prev) => [asset, ...prev]);
                addItemToCanvas({ name: asset.name, url: asset.url, width: asset.width, height: asset.height, kind: 'cutout' });
                setCutoutOpen(false);
                showNotice('本地套索抠图完成，已放到画布！');
                return;
            }

            const ctx = buildAiCtx();
            const trimmedText = cutoutText.trim();
            if (trimmedText && clusters.length === 0) {
                setBusyText(`正在按文字描述提取「${trimmedText}」…`);
                const out = await extractCollageCutoutWithAi({
                    sourceUrl: cutoutSource.url,
                    subjectClause: `ONLY the "${trimmedText}" from the reference image`,
                    ctx,
                });
                const asset: CollageCutoutAsset = {
                    id: `cut-${crypto.randomUUID()}`,
                    name: trimmedText.slice(0, 12),
                    url: out.url,
                    width: out.width,
                    height: out.height,
                };
                setCutouts((prev) => [asset, ...prev]);
                addItemToCanvas({ name: asset.name, url: asset.url, width: asset.width, height: asset.height, kind: 'cutout' });
                setCutoutOpen(false);
                showNotice(`已提取「${asset.name}」并添加到画布！`);
                return;
            }

            if (clusters.length === 0) {
                setBusyText('正在自动提取照片主前景物体…');
                const out = await extractCollageCutoutWithAi({
                    sourceUrl: cutoutSource.url,
                    subjectClause: 'the main foreground object from the reference image',
                    ctx,
                });
                const asset: CollageCutoutAsset = {
                    id: `cut-${crypto.randomUUID()}`,
                    name: `${cutoutSource.name}·主体`,
                    url: out.url,
                    width: out.width,
                    height: out.height,
                };
                setCutouts((prev) => [asset, ...prev]);
                addItemToCanvas({ name: asset.name, url: asset.url, width: asset.width, height: asset.height, kind: 'cutout' });
                setCutoutOpen(false);
                showNotice('AI 主体提取完成！');
                return;
            }

            // 多目标并发提取（1..6 个聚类分别外扩 12% 裁剪并发抠图）
            setBusyText(`正在并发提取 ${clusters.length} 个涂抹目标…`);
            const tasks = clusters.map(async (cl) => {
                const area = (cl.box.maxX - cl.box.minX) * (cl.box.maxY - cl.box.minY);
                const useFull = clusters.length === 1 && area >= 0.75;
                const refUrl = useFull
                    ? cutoutSource.url
                    : await cropRegionForAiCutout(cutoutSource.url, cl.box, 0.12);
                const clause = trimmedText
                    ? `ONLY the "${trimmedText}" from the reference image`
                    : useFull
                        ? 'the main foreground object from the reference image'
                        : 'ONLY the single main object centered in this cropped reference image (ignore any partial background or edge items)';
                const out = await extractCollageCutoutWithAi({ sourceUrl: refUrl, subjectClause: clause, ctx });
                return {
                    id: `cut-${crypto.randomUUID()}`,
                    name: clusters.length > 1 ? `${cutoutSource.name} #${cl.index}` : `${cutoutSource.name}·抠图`,
                    url: out.url,
                    width: out.width,
                    height: out.height,
                } as CollageCutoutAsset;
            });

            const results = await Promise.allSettled(tasks);
            const succeeded = results
                .filter((r): r is PromiseFulfilledResult<CollageCutoutAsset> => r.status === 'fulfilled')
                .map((r) => r.value);
            if (succeeded.length === 0) {
                throw new Error('AI 抠图未能成功提取，请检查所选模型或重试');
            }
            setCutouts((prev) => [...succeeded, ...prev]);
            succeeded.forEach((a) =>
                addItemToCanvas({ name: a.name, url: a.url, width: a.width, height: a.height, kind: 'cutout' }),
            );
            setCutoutOpen(false);
            showNotice(`已成功提取 ${succeeded.length} 枚透明贴纸并加入画布！`);
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // 导出 PNG / MP4 / GIF / 发到画布
    const ensureAllImagesLoaded = async () => {
        for (const it of items) {
            const url = it.hasBorder && it.displayUrl ? it.displayUrl : it.srcUrl;
            if (!imageMapRef.current.has(url)) {
                const img = await loadHtmlImage(url);
                imageMapRef.current.set(url, img);
            }
        }
    };

    const renderCurrentPngBlob = async (): Promise<Blob> => {
        await ensureAllImagesLoaded();
        const c = document.createElement('canvas');
        c.width = ratioPreset.width;
        c.height = ratioPreset.height;
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('无法创建导出画布');
        renderCollageFrameToCanvas(ctx, {
            width: ratioPreset.width,
            height: ratioPreset.height,
            bgMode,
            bgColor,
            items,
            imageMap: imageMapRef.current,
            anim: { ...anim, mode: 'off' },
            timeSec: 0,
            forExport: true,
        });
        return new Promise<Blob>((resolve, reject) => {
            c.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png');
        });
    };

    const handleExportPng = async (sendToCanvas = false) => {
        if (busyText) return;
        setBusyText(sendToCanvas ? '正在发送到主画布…' : '正在合成导出高清 PNG…');
        try {
            const blob = await renderCurrentPngBlob();
            if (sendToCanvas) {
                const hist = await saveCollagePngAsHistory(blob, `${ratioPreset.label}`);
                setHistory((prev) => [hist, ...prev]);
                if (onSendToCanvas) await onSendToCanvas([hist]);
                showNotice('已将纸艺拼贴成品发送到主画布。');
            } else {
                const res = await downloadBlobToUserFolder(blob, `纸艺拼贴-${Date.now()}.png`, 'image');
                showNotice(res.ok ? res.hint : res.error || 'PNG 已导出。');
            }
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    const handleExportVideo = async () => {
        if (busyText) return;
        const activeAnim: CollageAnimationConfig = anim.mode === 'off' ? { ...anim, mode: 'wiggle' } : anim;
        setBusyText('正在渲染导出拼贴 MP4 视频…');
        try {
            await ensureAllImagesLoaded();
            const { blob, ext } = await exportCollageVideo({
                width: ratioPreset.width,
                height: ratioPreset.height,
                bgMode,
                bgColor,
                items,
                imageMap: imageMapRef.current,
                anim: activeAnim,
                onProgress: (p) => setBusyText(`正在导出拼贴视频 (${p}%)…`),
            });
            const res = await downloadBlobToUserFolder(blob, `纸艺拼贴动画-${Date.now()}.${ext}`, 'video');
            showNotice(res.ok ? res.hint : res.error || `视频（.${ext}）已导出。`);
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    const handleExportGif = async () => {
        if (busyText) return;
        const activeAnim: CollageAnimationConfig = anim.mode === 'off' ? { ...anim, mode: 'wiggle' } : anim;
        setBusyText('正在编码导出拼贴 GIF 动图…');
        try {
            await ensureAllImagesLoaded();
            const blob = await exportCollageGif({
                width: ratioPreset.width,
                height: ratioPreset.height,
                bgMode,
                bgColor,
                items,
                imageMap: imageMapRef.current,
                anim: activeAnim,
                onProgress: (p) => setBusyText(`正在编码 GIF (${p}%)…`),
            });
            const res = await downloadBlobToUserFolder(blob, `纸艺拼贴-${Date.now()}.gif`, 'image');
            showNotice(res.ok ? res.hint : res.error || 'GIF 动图已导出。');
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // 单行顶栏（注入到 #studio-tools-nav-slot）
    const navSlot = navSlotReady ? document.getElementById('studio-tools-nav-slot') : null;
    const topBarContent = (
        <div className={`cl-nav-bar${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            <div className="cl-nav-group">
                <button type="button" className="cl-btn" onClick={onBack}>
                    <ArrowLeft size={14} />
                    工具列表
                </button>
                <button
                    type="button"
                    className={`cl-btn${leftOpen ? ' is-active' : ''}`}
                    title="折叠/展开左侧素材栏"
                    onClick={() => setLeftOpen((v) => !v)}
                >
                    <PanelLeft size={13} />
                </button>
                <button type="button" className="cl-btn" disabled={undoStack.length === 0} onClick={handleUndo} title="撤销 (Ctrl+Z)">
                    <Undo2 size={13} />
                </button>
                <button
                    type="button"
                    className="cl-btn"
                    disabled={items.length === 0}
                    onClick={() => {
                        commitItems(() => []);
                        setSelectedIds([]);
                    }}
                    title="清空当前画布"
                >
                    清空
                </button>
            </div>

            <div className="cl-nav-group">
                <div className="cl-pill">
                    <span className="cl-pill-label">比例</span>
                    <NodeParamDropdown
                        scopeId="studio-collage"
                        dropdownType="nav-ratio"
                        value={ratioId}
                        options={COLLAGE_RATIO_PRESETS.map((r) => ({ value: r.id, label: r.label }))}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        menuPlacement="below"
                        menuZIndex={90}
                        className="cl-dd"
                        onSelect={(v) => setRatioId(v as CollageRatioId)}
                    />
                    <span className="cl-pill-label">底纹</span>
                    <NodeParamDropdown
                        scopeId="studio-collage"
                        dropdownType="nav-bg"
                        value={bgMode}
                        options={COLLAGE_BG_OPTIONS}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        menuPlacement="below"
                        menuZIndex={90}
                        className="cl-dd"
                        onSelect={(v) => setBgMode(v as CollageBgMode)}
                    />
                    {(bgMode === 'paper' || bgMode === 'pegboard') ? (
                        <button
                            type="button"
                            className="cl-color-dot"
                            style={{ background: bgColor }}
                            title="切换纸张/洞洞板颜色"
                            onClick={() => setShowColorPop((v) => !v)}
                        />
                    ) : null}
                </div>

                <div className="cl-pill" title="智能抠图使用的生图模型（支持 Flow 渠道与全生图模型）">
                    <span className="cl-pill-label">抠图模型</span>
                    <ChatModelDropdown
                        scopeId="studio-collage"
                        dropdownType="nav-model"
                        value={activeModelId}
                        models={imageModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(id) => {
                            setModelId(id);
                            writeStorage(COLLAGE_MODEL_KEY, id);
                        }}
                        showChannelBar
                        channelKind="gen"
                        logoKind="image"
                        menuPlacement="below"
                        buttonVariant="transparent"
                        className="cl-model-dd"
                    />
                    <NodeParamDropdown
                        scopeId="studio-collage"
                        dropdownType="nav-res"
                        value={activeResolution}
                        options={resolutionOptions}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        menuPlacement="below"
                        menuZIndex={90}
                        className="cl-dd"
                        onSelect={(v) => {
                            if (isFlowActive) {
                                setFlowResolution(v as FlowImageSize);
                                writeStorage(COLLAGE_FLOW_RES_KEY, v);
                            } else {
                                setImageResolution(v);
                            }
                        }}
                    />
                    {isFlowActive ? (
                        <>
                            {showFlowThinking ? (
                                <NodeParamDropdown
                                    scopeId="studio-collage"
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
                                    className="cl-dd"
                                    onSelect={(v) => {
                                        const lv = v as FlowThinkingLevel;
                                        setFlowThinking(lv);
                                        writeStorage(COLLAGE_FLOW_THINKING_KEY, lv);
                                    }}
                                />
                            ) : null}
                            <span
                                className={`cl-flow-dot${flowStatus?.ready ? ' is-ok' : ' is-warn'}`}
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

            <div className="cl-nav-group">
                <button
                    type="button"
                    className={`cl-btn${animOpen ? ' is-active' : ''}`}
                    onClick={() => setAnimOpen((v) => !v)}
                >
                    <Film size={13} />
                    动效
                </button>
                <button type="button" className="cl-btn" disabled={Boolean(busyText)} onClick={() => handleExportPng(false)}>
                    <Download size={13} />
                    导出 PNG
                </button>
                {onSendToCanvas ? (
                    <button type="button" className="cl-btn cl-btn-primary" disabled={Boolean(busyText)} onClick={() => handleExportPng(true)}>
                        <Send size={13} />
                        发到画布
                    </button>
                ) : null}
            </div>
        </div>
    );

    const sortedItems = useMemo(() => [...items].sort((a, b) => a.zIndex - b.zIndex), [items]);
    const colorPresets = bgMode === 'pegboard' ? PEGBOARD_COLOR_PRESETS : PAPER_COLOR_PRESETS;

    if (!host) return null;

    return createPortal(
        <div className={`cl-root${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            {navSlot ? createPortal(topBarContent, navSlot) : null}

            <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                    void handleUploadPhotos(e.target.files);
                    e.target.value = '';
                }}
            />
            <input
                ref={cutoutPngInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleUploadCutoutPng(f);
                }}
            />

            <div className="cl-body">
                {/* 左侧素材抽屉 */}
                {leftOpen ? (
                    <aside className="cl-left-pane">
                        {/* 1. 我的照片 */}
                        <div className="cl-acc-section">
                            <button
                                type="button"
                                className="cl-acc-head"
                                onClick={() => setOpenAcc((p) => ({ ...p, photos: !p.photos }))}
                            >
                                <span>我的照片（{photos.length}）</span>
                                {openAcc.photos ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                            {openAcc.photos ? (
                                <div className="cl-acc-body">
                                    <div className="cl-row-btns">
                                        <button type="button" className="cl-chip-btn" onClick={() => photoInputRef.current?.click()}>
                                            <Upload size={12} />
                                            上传照片
                                        </button>
                                        <button type="button" className="cl-chip-btn" onClick={() => setGalleryOpen(true)}>
                                            <Images size={12} />
                                            画布/历史
                                        </button>
                                    </div>
                                    <div className="cl-thumb-grid-3">
                                        {photos.map((p) => (
                                            <div
                                                key={p.id}
                                                className="cl-thumb-card"
                                                title={`点击添加到画布：${p.name}`}
                                                onClick={() => addItemToCanvas({ name: p.name, url: p.url, width: p.width, height: p.height, kind: 'photo' })}
                                            >
                                                <img src={p.url} alt={p.name} />
                                                <button
                                                    type="button"
                                                    className="cl-thumb-del"
                                                    title="移出照片列表"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setPhotos((prev) => prev.filter((x) => x.id !== p.id));
                                                    }}
                                                >
                                                    <X size={10} />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                    <button
                                        type="button"
                                        className="cl-btn cl-btn-primary"
                                        style={{ width: '100%' }}
                                        onClick={() => openCutoutModal()}
                                    >
                                        <Scissors size={13} />
                                        智能抠图（AI / 剪刀）
                                    </button>
                                </div>
                            ) : null}
                        </div>

                        {/* 2. 透明贴纸 */}
                        <div className="cl-acc-section">
                            <button
                                type="button"
                                className="cl-acc-head"
                                onClick={() => setOpenAcc((p) => ({ ...p, cutouts: !p.cutouts }))}
                            >
                                <span>透明贴纸（{cutouts.length}）</span>
                                {openAcc.cutouts ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                            {openAcc.cutouts ? (
                                <div className="cl-acc-body">
                                    <button
                                        type="button"
                                        className="cl-chip-btn"
                                        style={{ width: '100%' }}
                                        onClick={() => cutoutPngInputRef.current?.click()}
                                    >
                                        <Sparkles size={12} />
                                        导入 PNG / 自动 AI 去背
                                    </button>
                                    <div className="cl-thumb-grid-3">
                                        {cutouts.map((c) => (
                                            <div
                                                key={c.id}
                                                className="cl-thumb-card is-checker"
                                                title={`点击添加到画布：${c.name}`}
                                                onClick={() => addItemToCanvas({ name: c.name, url: c.url, width: c.width, height: c.height, kind: 'cutout' })}
                                            >
                                                <img src={c.url} alt={c.name} />
                                                <button
                                                    type="button"
                                                    className="cl-thumb-del"
                                                    title="删除贴纸"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setCutouts((prev) => prev.filter((x) => x.id !== c.id));
                                                    }}
                                                >
                                                    <X size={10} />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ) : null}
                        </div>

                        {/* 3. 胶带与印章（内置素材包） */}
                        <div className="cl-acc-section">
                            <button
                                type="button"
                                className="cl-acc-head"
                                onClick={() => setOpenAcc((p) => ({ ...p, kit: !p.kit }))}
                            >
                                <span>胶带与印章（内置素材）</span>
                                {openAcc.kit ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                            {openAcc.kit ? (
                                <div className="cl-acc-body">
                                    <div style={{ fontSize: 11, opacity: 0.6 }}>和纸与美纹纸胶带（6）</div>
                                    <div className="cl-kit-grid">
                                        {kitAssets.filter((k) => k.kind === 'tape').map((k) => (
                                            <div
                                                key={k.id}
                                                className="cl-kit-card"
                                                title={k.name}
                                                onClick={() => addItemToCanvas({ name: k.name, url: k.url, width: k.width, height: k.height, kind: 'tape' })}
                                            >
                                                <img src={k.url} alt={k.name} />
                                            </div>
                                        ))}
                                    </div>
                                    <div style={{ fontSize: 11, opacity: 0.6, marginTop: 4 }}>正片叠底橡皮印章（6）</div>
                                    <div className="cl-kit-grid">
                                        {kitAssets.filter((k) => k.kind === 'stamp').map((k) => (
                                            <div
                                                key={k.id}
                                                className="cl-kit-card"
                                                title={`${k.name}（自动正片叠底渗墨）`}
                                                onClick={() => addItemToCanvas({ name: k.name, url: k.url, width: k.width, height: k.height, kind: 'stamp' })}
                                            >
                                                <img src={k.url} alt={k.name} />
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ) : null}
                        </div>
                    </aside>
                ) : null}

                {/* 中央画布视口 */}
                <main
                    className="cl-stage"
                    ref={stageRef}
                    onWheel={(e) => {
                        e.preventDefault();
                        const factor = e.deltaY < 0 ? 1.08 : 0.92;
                        setZoom((z) => Math.max(0.2, Math.min(3, z * factor)));
                    }}
                >
                    {/* 颜色选择浮层 */}
                    {showColorPop && (bgMode === 'paper' || bgMode === 'pegboard') ? (
                        <div className="cl-color-popover">
                            {colorPresets.map((c) => (
                                <button
                                    key={c}
                                    type="button"
                                    className="cl-color-dot"
                                    style={{
                                        background: c,
                                        width: 22,
                                        height: 22,
                                        boxShadow: bgColor.toLowerCase() === c.toLowerCase() ? '0 0 0 2px #f59e0b' : undefined,
                                    }}
                                    onClick={() => setBgColor(c)}
                                />
                            ))}
                            <label className="cl-color-dot" style={{ width: 22, height: 22, background: bgColor }} title="自定义取色">
                                <input
                                    type="color"
                                    value={bgColor}
                                    style={{ opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }}
                                    onChange={(e) => setBgColor(e.target.value)}
                                />
                            </label>
                            <button type="button" className="cl-btn" style={{ height: 24 }} onClick={() => setShowColorPop(false)}>
                                完成
                            </button>
                        </div>
                    ) : null}

                    {/* 顶部提示条：忙态 / 通知 / Cut-Tear 分割模式 / 缩放复位 */}
                    {busyText || notice ? (
                        <div className="cl-floating-top">
                            {busyText ? <Loader2 size={13} className="animate-spin" /> : null}
                            <span>{busyText || notice}</span>
                            {!busyText && notice ? (
                                <button type="button" className="cl-icon-pill" style={{ height: 20, padding: '0 4px' }} onClick={() => setNotice('')}>
                                    <X size={12} />
                                </button>
                            ) : null}
                        </div>
                    ) : splitMode ? (
                        <div className="cl-floating-top">
                            <span>{splitMode === 'tear' ? '在选中元素上划过即可手撕（或画闭合圈挖洞）' : '在选中元素上划过即可剪裁（或画闭合圈抠块）'}</span>
                            <button
                                type="button"
                                className={`cl-icon-pill${splitMode === 'cut' ? ' is-active' : ''}`}
                                onClick={() => setSplitMode('cut')}
                            >
                                剪裁
                            </button>
                            <button
                                type="button"
                                className={`cl-icon-pill${splitMode === 'tear' ? ' is-active' : ''}`}
                                onClick={() => setSplitMode('tear')}
                            >
                                手撕
                            </button>
                            <button type="button" className="cl-icon-pill" onClick={() => setSplitMode(null)}>
                                取消 (Esc)
                            </button>
                        </div>
                    ) : (Math.abs(zoom - 1) > 0.04 || Math.abs(pan.x) > 8 || Math.abs(pan.y) > 8) ? (
                        <button
                            type="button"
                            className="cl-floating-top"
                            style={{ cursor: 'pointer' }}
                            onClick={() => {
                                setZoom(1);
                                setPan({ x: 0, y: 0 });
                            }}
                        >
                            适应画布 {Math.round(zoom * 100)}%
                        </button>
                    ) : null}

                    {/* 画板本体 */}
                    <div
                        ref={boardRef}
                        className="cl-board-viewport"
                        style={{
                            width: ratioPreset.width,
                            height: ratioPreset.height,
                            transform: `translate(${pan.x}px, ${pan.y}px) scale(${effectiveScale})`,
                        }}
                        onPointerDown={handleBoardPointerDown}
                        onPointerMove={handleBoardPointerMove}
                        onPointerUp={handleBoardPointerUp}
                        onPointerCancel={handleBoardPointerUp}
                    >
                        <canvas
                            ref={bgCanvasRef}
                            className="cl-board-bg-canvas"
                            width={ratioPreset.width}
                            height={ratioPreset.height}
                        />

                        {sortedItems.map((item, idx) => {
                            const tr = evaluateCollageItemAnim(item, idx, anim, animTime, animDuration);
                            if (!tr.visible) return null;
                            const imgUrl = item.hasBorder && item.displayUrl ? item.displayUrl : item.srcUrl;
                            const sx = item.scale * tr.scaleMul * (item.flipH ? -1 : 1);
                            const sy = item.scale * tr.scaleMul * (item.flipV ? -1 : 1);
                            return (
                                <div
                                    key={item.id}
                                    className="cl-item-node"
                                    style={{
                                        left: item.x + tr.dx - item.width / 2,
                                        top: item.y + tr.dy - item.height / 2,
                                        width: item.width,
                                        height: item.height,
                                        zIndex: item.zIndex,
                                        opacity: Math.max(0, Math.min(1, item.opacity * tr.opacityMul)),
                                        mixBlendMode: item.kind === 'stamp' ? 'multiply' : 'normal',
                                        filter: item.kind === 'stamp'
                                            ? undefined
                                            : item.kind === 'tape'
                                                ? 'drop-shadow(1px 2px 3px rgba(0,0,0,0.22))'
                                                : 'drop-shadow(3px 6px 10px rgba(0,0,0,0.28))',
                                        transform: `rotate(${item.rotation + tr.dRotDeg}deg) scale(${sx}, ${sy})`,
                                    }}
                                >
                                    <img src={imgUrl} alt={item.name} />
                                </div>
                            );
                        })}

                        {/* 单选外框与缩放/旋转手柄 */}
                        {primarySelected && !splitMode ? (
                            <div
                                className="cl-selection-box"
                                style={{
                                    left: primarySelected.x - (primarySelected.width * primarySelected.scale) / 2,
                                    top: primarySelected.y - (primarySelected.height * primarySelected.scale) / 2,
                                    width: primarySelected.width * primarySelected.scale,
                                    height: primarySelected.height * primarySelected.scale,
                                    transform: `rotate(${primarySelected.rotation}deg)`,
                                }}
                            >
                                <div className="cl-handle-corner" style={{ left: '0%', top: '0%' }} onPointerDown={(e) => handleStartScale(e, primarySelected)} />
                                <div className="cl-handle-corner" style={{ left: '100%', top: '0%' }} onPointerDown={(e) => handleStartScale(e, primarySelected)} />
                                <div className="cl-handle-corner" style={{ left: '0%', top: '100%' }} onPointerDown={(e) => handleStartScale(e, primarySelected)} />
                                <div className="cl-handle-corner" style={{ left: '100%', top: '100%' }} onPointerDown={(e) => handleStartScale(e, primarySelected)} />
                                <div
                                    className="cl-handle-rotate"
                                    title="拖动旋转（靠近 90° 自动吸附）"
                                    onPointerDown={(e) => handleStartRotate(e, primarySelected)}
                                >
                                    <RotateCw size={12} />
                                </div>
                            </div>
                        ) : null}

                        {/* Cut / Tear 实时划切画布层 */}
                        {splitMode ? (
                            <canvas
                                ref={splitCanvasRef}
                                className="cl-split-overlay"
                                width={ratioPreset.width}
                                height={ratioPreset.height}
                                onPointerDown={handleSplitPointerDown}
                                onPointerMove={handleSplitPointerMove}
                                onPointerUp={handleSplitPointerUp}
                                onPointerCancel={handleSplitPointerUp}
                            />
                        ) : null}
                    </div>

                    {/* 画布为空时一键恢复示例拼贴 */}
                    {items.length === 0 ? (
                        <button
                            type="button"
                            className="cl-floating-bottom"
                            style={{ cursor: 'pointer' }}
                            onClick={() => {
                                commitItems(() => createStarterCollageItems(kitAssets, initialMedia.photos, initialMedia.cutouts));
                            }}
                        >
                            <Sparkles size={13} />
                            加载示例拼贴
                        </button>
                    ) : null}

                    {/* 底部悬浮检查器（选中 >=1 个元素时出现） */}
                    {selectedItems.length > 0 ? (
                        <div className="cl-floating-bottom">
                            {selectedItems.length > 1 ? (
                                <span style={{ fontSize: 11, fontWeight: 600, padding: '0 6px', color: '#f59e0b' }}>
                                    已选 {selectedItems.length}
                                </span>
                            ) : null}
                            <button type="button" className="cl-icon-pill" title="水平翻转" onClick={() => updateSelected((it) => ({ ...it, flipH: !it.flipH }))}>
                                <FlipHorizontal2 size={14} />
                            </button>
                            <button type="button" className="cl-icon-pill" title="垂直翻转" onClick={() => updateSelected((it) => ({ ...it, flipV: !it.flipV }))}>
                                <FlipVertical2 size={14} />
                            </button>
                            <button type="button" className="cl-icon-pill" title="上移一层" onClick={() => moveSelectedZ(1)}>
                                <ArrowUp size={14} />
                            </button>
                            <button type="button" className="cl-icon-pill" title="下移一层" onClick={() => moveSelectedZ(-1)}>
                                <ArrowDown size={14} />
                            </button>
                            {primarySelected && (primarySelected.kind === 'photo' || primarySelected.kind === 'cutout') ? (
                                <>
                                    <div className="cl-divider" />
                                    <button
                                        type="button"
                                        className={`cl-icon-pill${primarySelected.hasBorder ? ' is-active' : ''}`}
                                        onClick={() => updateSelected((it) => ({ ...it, hasBorder: !it.hasBorder }))}
                                    >
                                        <SquareDashed size={13} />
                                        白边
                                    </button>
                                    <button
                                        type="button"
                                        className={`cl-icon-pill${splitMode === 'cut' ? ' is-active' : ''}`}
                                        onClick={() => setSplitMode((m) => (m === 'cut' ? null : 'cut'))}
                                    >
                                        <Scissors size={13} />
                                        剪裁
                                    </button>
                                    <button
                                        type="button"
                                        className={`cl-icon-pill${splitMode === 'tear' ? ' is-active' : ''}`}
                                        onClick={() => setSplitMode((m) => (m === 'tear' ? null : 'tear'))}
                                    >
                                        手撕
                                    </button>
                                </>
                            ) : null}
                            <div className="cl-divider" />
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 4px' }}>
                                <span style={{ fontSize: 11, opacity: 0.65 }}>不透明</span>
                                <input
                                    type="range"
                                    className="cl-slider"
                                    style={{ width: 64 }}
                                    min={10}
                                    max={100}
                                    value={Math.round((primarySelected?.opacity ?? 1) * 100)}
                                    onChange={(e) => {
                                        const val = Number(e.target.value) / 100;
                                        setItems((prev) => prev.map((it) => (selectedIds.includes(it.id) ? { ...it, opacity: val } : it)));
                                    }}
                                />
                            </div>
                            <button
                                type="button"
                                className="cl-icon-pill"
                                title="复制一份 (Ctrl+D)"
                                onClick={() => {
                                    const copies: CollageItem[] = [];
                                    commitItems((prev) => {
                                        let maxZ = prev.reduce((m, it) => Math.max(m, it.zIndex), 0);
                                        prev.forEach((it) => {
                                            if (selectedIds.includes(it.id)) {
                                                copies.push({ ...it, id: `cl-${crypto.randomUUID()}`, x: it.x + 24, y: it.y + 24, zIndex: ++maxZ });
                                            }
                                        });
                                        return [...prev, ...copies];
                                    });
                                    setSelectedIds(copies.map((c) => c.id));
                                }}
                            >
                                <Copy size={13} />
                            </button>
                            <button
                                type="button"
                                className="cl-icon-pill"
                                title="删除 (Delete)"
                                onClick={() => {
                                    commitItems((prev) => prev.filter((it) => !selectedIds.includes(it.id)));
                                    setSelectedIds([]);
                                }}
                            >
                                <Trash2 size={13} />
                            </button>
                        </div>
                    ) : null}
                </main>

                {/* 右侧动效抽屉（Wiggle / Staccato + MP4 / GIF 导出） */}
                {animOpen ? (
                    <aside className="cl-anim-pane">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <span style={{ fontSize: 13, fontWeight: 600 }}>定格拼贴动效</span>
                            <button type="button" className="cl-icon-pill" onClick={() => setAnimOpen(false)}>
                                <X size={13} />
                            </button>
                        </div>

                        <div className="cl-seg-row">
                            {([
                                { id: 'off', label: '关闭' },
                                { id: 'wiggle', label: '定格抖动' },
                                { id: 'staccato', label: '节奏弹入' },
                            ] as Array<{ id: CollageAnimMode; label: string }>).map((m) => (
                                <button
                                    key={m.id}
                                    type="button"
                                    className={`cl-seg-btn${anim.mode === m.id ? ' is-active' : ''}`}
                                    onClick={() => {
                                        setAnim((prev) => ({ ...prev, mode: m.id }));
                                        setAnimTime(0);
                                        if (m.id !== 'off') setAnimPlaying(true);
                                    }}
                                >
                                    {m.label}
                                </button>
                            ))}
                        </div>

                        {anim.mode !== 'off' ? (
                            <>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <button
                                        type="button"
                                        className="cl-btn"
                                        style={{ height: 28, padding: '0 10px' }}
                                        onClick={() => setAnimPlaying((v) => !v)}
                                    >
                                        {animPlaying ? <Pause size={12} /> : <Play size={12} />}
                                        {animPlaying ? '暂停' : '播放'}
                                    </button>
                                    <input
                                        type="range"
                                        className="cl-slider"
                                        style={{ flex: 1 }}
                                        min={0}
                                        max={Math.round(animDuration * 100)}
                                        value={Math.round(animTime * 100)}
                                        onChange={(e) => setAnimTime(Number(e.target.value) / 100)}
                                    />
                                    <span style={{ fontSize: 11, opacity: 0.65, fontVariantNumeric: 'tabular-nums' }}>
                                        {animTime.toFixed(1)}s
                                    </span>
                                </div>

                                {anim.mode === 'wiggle' ? (
                                    <>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                                                <span>定格帧率</span>
                                                <span style={{ opacity: 0.65 }}>{Math.round(6 + anim.wiggleSpeed * 0.36)} fps</span>
                                            </div>
                                            <input
                                                type="range"
                                                className="cl-slider"
                                                min={1}
                                                max={50}
                                                value={anim.wiggleSpeed}
                                                onChange={(e) => setAnim((p) => ({ ...p, wiggleSpeed: Number(e.target.value) }))}
                                            />
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                                                <span>抖动幅度</span>
                                                <span style={{ opacity: 0.65 }}>{anim.wiggleIntensity}</span>
                                            </div>
                                            <input
                                                type="range"
                                                className="cl-slider"
                                                min={1}
                                                max={15}
                                                value={anim.wiggleIntensity}
                                                onChange={(e) => setAnim((p) => ({ ...p, wiggleIntensity: Number(e.target.value) }))}
                                            />
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                            <span style={{ fontSize: 11.5, opacity: 0.72 }}>入场风格</span>
                                            <div className="cl-seg-row">
                                                {([
                                                    { id: 'slap', label: '拍下回弹' },
                                                    { id: 'fade', label: '轻柔渐显' },
                                                    { id: 'slide', label: '四向飞入' },
                                                ] as Array<{ id: StaccatoStyle; label: string }>).map((s) => (
                                                    <button
                                                        key={s.id}
                                                        type="button"
                                                        className={`cl-seg-btn${anim.staccatoStyle === s.id ? ' is-active' : ''}`}
                                                        onClick={() => setAnim((p) => ({ ...p, staccatoStyle: s.id }))}
                                                    >
                                                        {s.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                                                <span>单层入场节奏</span>
                                                <span style={{ opacity: 0.65 }}>{anim.staccatoInterval.toFixed(2)}s</span>
                                            </div>
                                            <input
                                                type="range"
                                                className="cl-slider"
                                                min={20}
                                                max={120}
                                                value={Math.round(anim.staccatoInterval * 100)}
                                                onChange={(e) => setAnim((p) => ({ ...p, staccatoInterval: Number(e.target.value) / 100 }))}
                                            />
                                        </div>
                                    </>
                                )}
                            </>
                        ) : (
                            <div style={{ fontSize: 12, opacity: 0.62, lineHeight: 1.6 }}>
                                选择「定格抖动」或「节奏弹入」即可实时预览拼贴动画，并导出高清 MP4 视频或循环 GIF 动图。
                            </div>
                        )}

                        <div style={{ marginTop: 'auto', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                            <button type="button" className="cl-btn cl-btn-primary" disabled={Boolean(busyText) || items.length === 0} onClick={handleExportVideo}>
                                <Film size={13} />
                                导出 MP4
                            </button>
                            <button type="button" className="cl-btn" disabled={Boolean(busyText) || items.length === 0} onClick={handleExportGif}>
                                <Download size={13} />
                                导出 GIF
                            </button>
                        </div>
                    </aside>
                ) : null}
            </div>

            {/* 画布/历史选图弹窗 */}
            {galleryOpen ? (
                <div className="cl-modal-backdrop" onClick={() => setGalleryOpen(false)}>
                    <div className="cl-modal" style={{ width: 640 }} onClick={(e) => e.stopPropagation()}>
                        <div className="cl-modal-head">
                            <span style={{ fontSize: 13.5, fontWeight: 600 }}>从当前画布与历史记录导入照片</span>
                            <button type="button" className="cl-btn" onClick={() => setGalleryOpen(false)}>
                                <X size={13} />
                                关闭
                            </button>
                        </div>
                        <div className="cl-modal-body" style={{ alignItems: 'stretch' }}>
                            {galleryAssets.length === 0 ? (
                                <div style={{ padding: 36, textAlign: 'center', opacity: 0.6, fontSize: 12.5 }}>
                                    当前画布和历史记录中暂无可用图片，可直接点击「上传照片」导入本地素材。
                                </div>
                            ) : (
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
                                    {galleryAssets.map((a) => {
                                        const thumb = a.thumbnail || '';
                                        if (!thumb) return null;
                                        return (
                                            <div
                                                key={a.id}
                                                className="cl-thumb-card"
                                                title={a.name}
                                                onClick={async () => {
                                                    try {
                                                        const img = await loadHtmlImage(thumb);
                                                        const next: CollagePhotoAsset = {
                                                            id: `photo-${crypto.randomUUID()}`,
                                                            name: (a.name || '画布图片').slice(0, 14),
                                                            url: thumb,
                                                            width: img.naturalWidth || img.width || 600,
                                                            height: img.naturalHeight || img.height || 600,
                                                        };
                                                        setPhotos((prev) => [next, ...prev]);
                                                        setGalleryOpen(false);
                                                        showNotice(`已导入「${next.name}」到照片列表。`);
                                                    } catch (err) {
                                                        showNotice(errorText(err));
                                                    }
                                                }}
                                            >
                                                <img src={thumb} alt={a.name} />
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            ) : null}

            {/* 智能抠图弹窗（AI 荧光笔多目标聚类 1..6 + 本地剪刀套索） */}
            {cutoutOpen && cutoutSource ? (
                <div className="cl-modal-backdrop" onClick={() => !busyText && setCutoutOpen(false)}>
                    <div className="cl-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="cl-modal-head">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <Scissors size={15} />
                                <span style={{ fontSize: 13.5, fontWeight: 600 }}>智能抠图工作室</span>
                                <div style={{ display: 'flex', gap: 4, marginLeft: 8 }}>
                                    <button
                                        type="button"
                                        className={`cl-seg-btn${cutoutTab === 'brush' ? ' is-active' : ''}`}
                                        style={{ padding: '0 10px' }}
                                        onClick={() => {
                                            setCutoutTab('brush');
                                            lassoPtsRef.current = [];
                                        }}
                                    >
                                        AI 荧光笔（多目标）
                                    </button>
                                    <button
                                        type="button"
                                        className={`cl-seg-btn${cutoutTab === 'scissors' ? ' is-active' : ''}`}
                                        style={{ padding: '0 10px' }}
                                        onClick={() => {
                                            setCutoutTab('scissors');
                                            setBrushStrokes([]);
                                        }}
                                    >
                                        本地剪刀套索
                                    </button>
                                </div>
                            </div>
                            <button type="button" className="cl-btn" onClick={() => !busyText && setCutoutOpen(false)}>
                                <X size={13} />
                                关闭
                            </button>
                        </div>

                        <div className="cl-modal-body">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                                {/* 切换待抠照片 */}
                                {photos.slice(0, 6).map((p) => (
                                    <button
                                        key={p.id}
                                        type="button"
                                        className={`cl-seg-btn${cutoutSource.url === p.url ? ' is-active' : ''}`}
                                        style={{ padding: '0 8px' }}
                                        onClick={() => {
                                            setCutoutSource({ url: p.url, name: p.name });
                                            setBrushStrokes([]);
                                            lassoPtsRef.current = [];
                                        }}
                                    >
                                        {p.name}
                                    </button>
                                ))}
                                {cutoutTab === 'brush' ? (
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginLeft: 6 }}>
                                        <Brush size={12} />
                                        {([
                                            { label: '小', px: 22 },
                                            { label: '中', px: 38 },
                                            { label: '大', px: 64 },
                                        ]).map((b) => (
                                            <button
                                                key={b.label}
                                                type="button"
                                                className={`cl-seg-btn${cutoutBrushPx === b.px ? ' is-active' : ''}`}
                                                style={{ width: 26, height: 24 }}
                                                onClick={() => setCutoutBrushPx(b.px)}
                                            >
                                                {b.label}
                                            </button>
                                        ))}
                                    </div>
                                ) : null}
                                <button
                                    type="button"
                                    className="cl-btn"
                                    style={{ height: 26 }}
                                    onClick={() => {
                                        setBrushStrokes([]);
                                        lassoPtsRef.current = [];
                                        redrawCutoutOverlay([], []);
                                    }}
                                >
                                    清空涂抹
                                </button>
                            </div>

                            <div className="cl-cutout-stage">
                                <img
                                    src={cutoutSource.url}
                                    alt={cutoutSource.name}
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

                            <div style={{ fontSize: 11.5, opacity: 0.65 }}>
                                {cutoutTab === 'brush'
                                    ? '可同时涂抹 1~6 个不同物体，算法自动聚类编号并并发抠出独立透明贴纸；不涂抹直接点击则自动提取主前景。'
                                    : '按住鼠标沿物体边缘自由画圈，点击「立即剪刀抠图」0 延迟本地生成贴纸。'}
                            </div>
                        </div>

                        <div className="cl-modal-foot">
                            {cutoutTab === 'brush' ? (
                                <input
                                    type="text"
                                    className="cl-input"
                                    placeholder="可选：补充想提取的物体名称，如「黄色木屋」…"
                                    value={cutoutText}
                                    onChange={(e) => setCutoutText(e.target.value)}
                                />
                            ) : (
                                <span style={{ fontSize: 11.5, opacity: 0.6 }}>纯本地套索，不消耗生图额度</span>
                            )}
                            <button
                                type="button"
                                className="cl-btn cl-btn-primary"
                                disabled={Boolean(busyText)}
                                onClick={handleRunCutout}
                            >
                                {busyText ? <Loader2 size={13} className="animate-spin" /> : <Scissors size={13} />}
                                {cutoutTab === 'scissors'
                                    ? '立即剪刀抠图'
                                    : clusters.length > 1
                                        ? `并发提取 ${clusters.length} 枚贴纸`
                                        : 'AI 提取透明贴纸'}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </div>,
        host,
    );
};

export default CollageStudioWorkspace;
