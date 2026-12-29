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
    CheckSquare,
    Download,
    Film,
    Grid,
    ImagePlus,
    Images,
    Loader2,
    Pause,
    Play,
    RotateCcw,
    Scissors,
    Send,
    Sparkles,
    Trash2,
    Upload,
    Wand2,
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
import { hasImageTransparency } from '../imageBrush/imageBrushEngine';
import {
    clusterBrushStrokes,
    cropRegionForAiCutout,
    type BrushStrokeBox,
} from '../collageStudio/collageEffects';
import { probeFlowChannelConnection } from '../blueprintEditor/blueprintService';
import {
    BORDER_COLOR_PRESETS,
    DEFAULT_STICKER_BORDER,
    DEFAULT_STICKER_FINISH,
    PEEL_CYCLE_MS,
    SHEET_PAPERS,
    STICKER_FLOW_RES_KEY,
    STICKER_FLOW_THINKING_KEY,
    STICKER_MATERIALS,
    STICKER_MODEL_KEY,
    STICKER_STYLE_PRESETS,
    type SheetPaperId,
    type StickerItem,
    type StickerMaterial,
    type StickerStylePresetId,
} from './stickerTypes';
import { createStarterStickers } from './stickerStarters';
import {
    buildStickerDieCutCanvas,
    exportStickerPeelGif,
    exportStickerPeelVideo,
    packStickerSheet,
    peelProgressAtPhase,
    renderStickerPresentation,
    renderStickerSheetPageBlob,
    shadeStickerMaterialCanvas,
} from './stickerEngine';
import {
    cutoutStickerWithAi,
    generateStickerFromPromptWithAi,
    restyleStickerWithAi,
    saveStickerPngAsHistory,
    type StickerAiContext,
} from './stickerService';
import './stickerMaker.css';

interface StickerMakerWorkspaceProps {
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
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
    });
}

export const StickerMakerWorkspace: React.FC<StickerMakerWorkspaceProps> = ({
    host,
    apiConfigs,
    nodes,
    setNodes,
    generate,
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

    // 模型与 Flow 渠道（确保 Flow 渠道始终显示 + 通用分辨率 + 思考档位 + 7x7 圆形状态点）
    const imageModels = useMemo(() => {
        const base = (apiConfigs || []).filter((c) => c.type === 'Image');
        return conversationMediaModels(base, 'image');
    }, [apiConfigs]);

    const [modelId, setModelId] = useState<string>(() => readStorage(STICKER_MODEL_KEY));
    const activeModel = useMemo(
        () => imageModels.find((m) => m.id === modelId) || imageModels[0] || null,
        [imageModels, modelId],
    );
    const activeModelId = activeModel?.id || '';
    const isFlowActive = isFlowWebModel(activeModelId);

    const [flowResolution, setFlowResolution] = useState<FlowImageSize>(() => {
        const saved = readStorage(STICKER_FLOW_RES_KEY);
        return (saved === '1K' || saved === '2K' || saved === '4K') ? saved : '1K';
    });
    const [flowThinking, setFlowThinking] = useState<FlowThinkingLevel>(() => {
        const saved = readStorage(STICKER_FLOW_THINKING_KEY);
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

    // 临时纯文生图节点（用于非 Flow 模型文生贴纸）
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
            throw new Error('当前环境未提供纯文生图执行器，请切换到 Flow 渠道模型');
        }
        const nodeId = `sticker-t2i-${crypto.randomUUID()}`;
        const tempNode: CanvasNode = {
            id: nodeId,
            type: 'gen-image',
            nodeName: '贴纸工坊 AI 生成',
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

    // 贴纸库状态
    const [stickers, setStickers] = useState<StickerItem[]>(() => createStarterStickers());
    const [activeId, setActiveId] = useState<string>(() => 'starter-sticker-star');
    const [manageMode, setManageMode] = useState(false);
    const [checkedIds, setCheckedIds] = useState<string[]>([]);

    const activeSticker = useMemo(
        () => stickers.find((s) => s.id === activeId) || stickers[0] || null,
        [stickers, activeId],
    );

    // 创作面板状态
    const [createTab, setCreateTab] = useState<'photo' | 'prompt'>('photo');
    const [selectedStyle, setSelectedStyle] = useState<StickerStylePresetId>('vinyl');
    const [promptInput, setPromptInput] = useState('');
    const [styleRefUrl, setStyleRefUrl] = useState<string>('');

    // 撕角动画状态
    const [peelPlaying, setPeelPlaying] = useState(false);
    const [peelProgress, setPeelProgress] = useState(0);
    const [peelAngleDeg, setPeelAngleDeg] = useState(45);

    useEffect(() => {
        if (!peelPlaying) return;
        let raf = 0;
        const start = performance.now();
        const tick = (now: number) => {
            const phase = ((now - start) % PEEL_CYCLE_MS) / PEEL_CYCLE_MS;
            setPeelProgress(peelProgressAtPhase(phase));
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [peelPlaying]);

    // 通知与忙态
    const [busyText, setBusyText] = useState('');
    const [notice, setNotice] = useState('');
    const noticeTimerRef = useRef<number | null>(null);
    const showNotice = useCallback((msg: string) => {
        setNotice(msg);
        if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = window.setTimeout(() => setNotice(''), 3600);
    }, []);

    // EDT 白边 + 材质着色缓存（两级缓存保证 60fps 撕角与 3D 拖拽流畅）
    const dieCutRef = useRef<{ key: string; canvas: HTMLCanvasElement; innerDist: Float32Array } | null>(null);
    const shadedRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
    const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const [renderVersion, setRenderVersion] = useState(0);

    // 1. 仅当 cutoutUrl / border / sizeMm 变化时重算 EDT 模切白边
    useEffect(() => {
        if (!activeSticker) return;
        const key = `${activeSticker.cutoutUrl.slice(0, 96)}::${activeSticker.border.enabled}::${activeSticker.border.widthMm}::${activeSticker.border.smoothMm}::${activeSticker.border.color}::${activeSticker.sizeMm}`;
        if (dieCutRef.current?.key === key) return;
        let alive = true;
        buildStickerDieCutCanvas(activeSticker.cutoutUrl, activeSticker.border, activeSticker.sizeMm, 500)
            .then((built) => {
                if (!alive) return;
                dieCutRef.current = { key, canvas: built.canvas, innerDist: built.innerDist };
                shadedRef.current = null;
                setRenderVersion((v) => v + 1);
            })
            .catch(() => { /* ignore */ });
        return () => { alive = false; };
    }, [activeSticker]);

    // 2. 当材质或光照变化时重算着色器贴图
    useEffect(() => {
        if (!activeSticker || !dieCutRef.current) return;
        const f = activeSticker.finish;
        const key = `${dieCutRef.current.key}::${f.material}::${f.lightX.toFixed(2)}::${f.lightY.toFixed(2)}`;
        if (shadedRef.current?.key !== key) {
            const shaded = shadeStickerMaterialCanvas(
                dieCutRef.current.canvas,
                dieCutRef.current.innerDist,
                f.material,
                f.lightX,
                f.lightY,
            );
            shadedRef.current = { key, canvas: shaded };
        }
        const canvas = stageCanvasRef.current;
        if (!canvas || !shadedRef.current) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        renderStickerPresentation(ctx, shadedRef.current.canvas, {
            width: canvas.width,
            height: canvas.height,
            finish: f,
            peelProgress,
            peelAngleDeg,
            backdrop: false,
        });
    }, [activeSticker, peelProgress, peelAngleDeg, renderVersion]);

    // 更新当前贴纸
    const updateActive = useCallback((fn: (s: StickerItem) => StickerItem) => {
        if (!activeSticker) return;
        setStickers((prev) => prev.map((s) => (s.id === activeSticker.id ? fn(s) : s)));
    }, [activeSticker]);

    // 3D 舞台直接鼠标拖拽倾斜 ±35°
    const tiltDragRef = useRef<{ startX: number; startY: number; origYaw: number; origPitch: number } | null>(null);
    const handleStagePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!activeSticker || activeSticker.finish.view !== '3d') return;
        e.currentTarget.setPointerCapture(e.pointerId);
        tiltDragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origYaw: activeSticker.finish.yawDeg,
            origPitch: activeSticker.finish.pitchDeg,
        };
    };
    const handleStagePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const d = tiltDragRef.current;
        if (!d) return;
        const nextYaw = Math.max(-35, Math.min(35, d.origYaw + (e.clientX - d.startX) * 0.25));
        const nextPitch = Math.max(-35, Math.min(35, d.origPitch + (e.clientY - d.startY) * 0.25));
        updateActive((s) => ({ ...s, finish: { ...s.finish, yawDeg: nextYaw, pitchDeg: nextPitch } }));
    };
    const handleStagePointerUp = () => {
        tiltDragRef.current = null;
    };

    // AI 上下文
    const buildAiCtx = useCallback((): StickerAiContext => {
        if (!activeModel) throw new Error('请先在顶部选择一个可用的生图模型');
        return {
            imageConfig: activeModel,
            resolution: activeResolution,
            platformGroup: activePlatformGroup,
            flowResolution: (isFlowActive ? activeResolution : flowResolution) as FlowImageSize,
            flowThinking,
            runEditImage,
            runTextToImage,
            onStage: (s) => setBusyText(s),
        };
    }, [activeModel, activeResolution, activePlatformGroup, isFlowActive, flowResolution, flowThinking, runEditImage, runTextToImage]);

    // 单图多主体涂抹框选弹窗（类似 Google Flow SelectItemsModal）
    const [selectModalSrc, setSelectModalSrc] = useState<{ url: string; name: string } | null>(null);
    const [selectStrokes, setSelectStrokes] = useState<BrushStrokeBox[]>([]);
    const selectCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const selectDrawingRef = useRef(false);
    const activeStrokeRef = useRef<BrushStrokeBox | null>(null);
    const selectClusters = useMemo(() => clusterBrushStrokes(selectStrokes), [selectStrokes]);

    useEffect(() => {
        const c = selectCanvasRef.current;
        if (!c || !selectModalSrc) return;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        const colorById = new Map<number, string>();
        selectClusters.forEach((cl) => cl.strokeIds.forEach((id) => colorById.set(id, cl.color)));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const st of selectStrokes) {
            ctx.strokeStyle = colorById.get(st.id) || '#38bdf8';
            ctx.globalAlpha = 0.52;
            ctx.lineWidth = Math.max(16, c.width * 0.05);
            ctx.beginPath();
            st.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * c.width, p.y * c.height) : ctx.lineTo(p.x * c.width, p.y * c.height)));
            ctx.stroke();
        }
        ctx.globalAlpha = 1;
        for (const cl of selectClusters) {
            const bx = ((cl.box.minX + cl.box.maxX) / 2) * c.width;
            const by = Math.max(16, cl.box.minY * c.height);
            ctx.fillStyle = cl.color;
            ctx.beginPath();
            ctx.arc(bx, by, 13, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#111';
            ctx.font = 'bold 13px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(cl.index), bx, by);
        }
    }, [selectStrokes, selectClusters, selectModalSrc]);

    const handleImportPhotoFile = async (file: File) => {
        try {
            const url = await readFileAsDataUrl(file);
            const name = file.name.replace(/\.[^.]+$/, '').slice(0, 14) || '新贴纸';
            const check = await hasImageTransparency(url);
            if (check.hasAlpha) {
                const next: StickerItem = {
                    id: `st-${crypto.randomUUID()}`,
                    name,
                    sourceUrl: url,
                    cutoutUrl: url,
                    origin: 'upload',
                    styleId: 'none',
                    prompt: '',
                    sizeMm: 60,
                    border: { ...DEFAULT_STICKER_BORDER },
                    finish: { ...DEFAULT_STICKER_FINISH },
                    createdAt: Date.now(),
                };
                setStickers((prev) => [next, ...prev]);
                setActiveId(next.id);
                showNotice(`检测到透明通道，已直接将「${name}」载入贴纸工坊。`);
                return;
            }
            setSelectStrokes([]);
            setSelectModalSrc({ url, name });
        } catch (err) {
            showNotice(errorText(err));
        }
    };

    const handleRunMultiItemCutout = async (wholePhoto: boolean) => {
        if (!selectModalSrc || busyText) return;
        try {
            const ctx = buildAiCtx();
            if (wholePhoto || selectClusters.length === 0) {
                setBusyText('正在通过 AI 提取透明贴纸主体…');
                const cutoutUrl = await cutoutStickerWithAi(selectModalSrc.url, ctx);
                const next: StickerItem = {
                    id: `st-${crypto.randomUUID()}`,
                    name: selectModalSrc.name,
                    sourceUrl: selectModalSrc.url,
                    cutoutUrl,
                    origin: 'upload',
                    styleId: 'none',
                    prompt: '',
                    sizeMm: 60,
                    border: { ...DEFAULT_STICKER_BORDER },
                    finish: { ...DEFAULT_STICKER_FINISH },
                    createdAt: Date.now(),
                };
                setStickers((prev) => [next, ...prev]);
                setActiveId(next.id);
                setSelectModalSrc(null);
                showNotice(`「${next.name}」透明贴纸制作完成！`);
                return;
            }

            setBusyText(`正在并发提取 ${selectClusters.length} 个涂抹物体…`);
            const tasks = selectClusters.map(async (cl) => {
                const subUrl = await cropRegionForAiCutout(selectModalSrc.url, cl.box, 0.12);
                const cutoutUrl = await cutoutStickerWithAi(subUrl, ctx);
                return {
                    id: `st-${crypto.randomUUID()}`,
                    name: selectClusters.length > 1 ? `${selectModalSrc.name} #${cl.index}` : selectModalSrc.name,
                    sourceUrl: subUrl,
                    cutoutUrl,
                    origin: 'upload',
                    styleId: 'none',
                    prompt: '',
                    sizeMm: 60,
                    border: { ...DEFAULT_STICKER_BORDER },
                    finish: { ...DEFAULT_STICKER_FINISH },
                    createdAt: Date.now(),
                } as StickerItem;
            });
            const settled = await Promise.allSettled(tasks);
            const ok = settled
                .filter((r): r is PromiseFulfilledResult<StickerItem> => r.status === 'fulfilled')
                .map((r) => r.value);
            if (ok.length === 0) throw new Error('未能提取出有效贴纸，请重试');
            setStickers((prev) => [...ok, ...prev]);
            setActiveId(ok[0].id);
            setSelectModalSrc(null);
            showNotice(`已成功批量提取 ${ok.length} 枚透明贴纸！`);
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // 文生贴纸 / 风格重绘
    const handleGenerateOrRestyle = async () => {
        if (busyText) return;
        try {
            const ctx = buildAiCtx();
            if (createTab === 'prompt') {
                const text = promptInput.trim();
                if (!text) {
                    showNotice('请先输入贴纸画面描述。');
                    return;
                }
                setBusyText('正在 AI 生成透明贴纸…');
                const cutoutUrl = await generateStickerFromPromptWithAi(text, selectedStyle, ctx);
                const next: StickerItem = {
                    id: `st-${crypto.randomUUID()}`,
                    name: text.slice(0, 10),
                    sourceUrl: cutoutUrl,
                    cutoutUrl,
                    origin: 'prompt',
                    styleId: selectedStyle,
                    prompt: text,
                    sizeMm: 60,
                    border: { ...DEFAULT_STICKER_BORDER },
                    finish: { ...DEFAULT_STICKER_FINISH },
                    createdAt: Date.now(),
                };
                setStickers((prev) => [next, ...prev]);
                setActiveId(next.id);
                setPromptInput('');
                showNotice(`AI 透明贴纸「${next.name}」已生成！`);
            } else {
                if (!activeSticker) {
                    showNotice('请先导入一张照片或选择一枚贴纸。');
                    return;
                }
                if (selectedStyle === 'none' && !promptInput.trim() && !styleRefUrl) {
                    showNotice('请选择一种风格预设、输入修改说明或上传风格参考图。');
                    return;
                }
                setBusyText('正在按所选风格重绘透明贴纸…');
                const cutoutUrl = await restyleStickerWithAi({
                    sourceUrl: activeSticker.sourceUrl,
                    styleId: styleRefUrl ? 'none' : selectedStyle,
                    text: promptInput.trim(),
                    styleRefUrl: styleRefUrl || undefined,
                    ctx,
                });
                const next: StickerItem = {
                    ...activeSticker,
                    id: `st-${crypto.randomUUID()}`,
                    name: `${activeSticker.name}·重绘`,
                    cutoutUrl,
                    origin: 'restyle',
                    styleId: selectedStyle,
                    prompt: promptInput.trim(),
                    createdAt: Date.now(),
                };
                setStickers((prev) => [next, ...prev]);
                setActiveId(next.id);
                showNotice('贴纸风格重绘完成！');
            }
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // 导出单张透明 PNG（完整保留材质/边框/3D/撕角）
    const renderActivePngBlob = async (): Promise<Blob> => {
        if (!activeSticker || !shadedRef.current) throw new Error('当前贴纸尚未就绪');
        const c = document.createElement('canvas');
        c.width = 1024;
        c.height = 1024;
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('无法创建导出画布');
        renderStickerPresentation(ctx, shadedRef.current.canvas, {
            width: 1024,
            height: 1024,
            finish: activeSticker.finish,
            peelProgress,
            peelAngleDeg,
            backdrop: false,
        });
        return new Promise<Blob>((resolve, reject) => {
            c.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png');
        });
    };

    const handleDownloadSinglePng = async (sendToCanvas = false) => {
        if (!activeSticker || busyText) return;
        setBusyText(sendToCanvas ? '正在发送到主画布…' : '正在导出高清透明 PNG…');
        try {
            const blob = await renderActivePngBlob();
            if (sendToCanvas) {
                const hist = await saveStickerPngAsHistory(blob, activeSticker.name);
                setHistory((prev) => [hist, ...prev]);
                if (onSendToCanvas) await onSendToCanvas([hist]);
                showNotice(`已将贴纸「${activeSticker.name}」发送到主画布。`);
            } else {
                const res = await downloadBlobToUserFolder(blob, `贴纸-${activeSticker.name}-${Date.now()}.png`, 'image');
                showNotice(res.ok ? res.hint : res.error || '透明 PNG 已导出。');
            }
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    // 四合一导出弹窗状态
    const [exportOpen, setExportOpen] = useState(false);
    const [exportTab, setExportTab] = useState<'image' | 'sheet' | 'video' | 'gif'>('image');
    const [sheetPaper, setSheetPaper] = useState<SheetPaperId>('a4');
    const [sheetCopies, setSheetCopies] = useState<Record<string, number>>({});
    const [sheetPageIdx, setSheetPageIdx] = useState(0);

    const openExportModal = (initialTab: 'image' | 'sheet' | 'video' | 'gif' = 'image', seedIds?: string[]) => {
        const nextCopies: Record<string, number> = {};
        const targetIds = seedIds && seedIds.length > 0 ? seedIds : stickers.map((s) => s.id);
        stickers.forEach((s) => {
            nextCopies[s.id] = targetIds.includes(s.id) ? 2 : 0;
        });
        setSheetCopies(nextCopies);
        setSheetPageIdx(0);
        setExportTab(initialTab);
        setExportOpen(true);
    };

    const sheetLayout = useMemo(() => {
        const reqs = stickers.map((s) => ({
            stickerId: s.id,
            aspect: 1,
            sizeMm: s.sizeMm,
            copies: sheetCopies[s.id] ?? 0,
        }));
        return packStickerSheet(reqs, sheetPaper, 10, 4);
    }, [stickers, sheetCopies, sheetPaper]);

    const handleDownloadSheetPages = async () => {
        if (busyText || sheetLayout.placements.length === 0) return;
        setBusyText(`正在渲染 ${sheetLayout.pages} 页可打印透明拼版 PNG…`);
        try {
            for (let p = 0; p < sheetLayout.pages; p++) {
                const blob = await renderStickerSheetPageBlob(sheetPaper, p, sheetLayout.placements, stickers, 8);
                await downloadBlobToUserFolder(blob, `贴纸拼版-${sheetPaper}-第${p + 1}页-${Date.now()}.png`, 'image');
            }
            showNotice(`已导出 ${sheetLayout.pages} 页透明底打印拼版 PNG。`);
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    const handleDownloadPeelVideo = async () => {
        if (!activeSticker || !shadedRef.current || busyText) return;
        setBusyText('正在导出撕角循环 MP4 视频…');
        try {
            const { blob, ext } = await exportStickerPeelVideo(
                shadedRef.current.canvas,
                activeSticker.finish,
                peelAngleDeg,
                (p) => setBusyText(`正在渲染撕角视频 (${p}%)…`),
            );
            const res = await downloadBlobToUserFolder(blob, `贴纸撕角-${activeSticker.name}-${Date.now()}.${ext}`, 'video');
            showNotice(res.ok ? res.hint : res.error || `视频（.${ext}）已导出。`);
        } catch (err) {
            showNotice(errorText(err));
        } finally {
            setBusyText('');
        }
    };

    const handleDownloadPeelGif = async () => {
        if (!activeSticker || !shadedRef.current || busyText) return;
        setBusyText('正在编码透明背景 GIF 动图…');
        try {
            const blob = await exportStickerPeelGif(
                shadedRef.current.canvas,
                activeSticker.finish,
                peelAngleDeg,
                (p) => setBusyText(`正在编码透明 GIF (${p}%)…`),
            );
            const res = await downloadBlobToUserFolder(blob, `贴纸动图-${activeSticker.name}-${Date.now()}.gif`, 'image');
            showNotice(res.ok ? res.hint : res.error || '透明 GIF 动图已导出。');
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

    // 隐藏文件输入
    const photoInputRef = useRef<HTMLInputElement | null>(null);
    const styleRefInputRef = useRef<HTMLInputElement | null>(null);

    // 单行顶栏（注入到 #studio-tools-nav-slot）
    const navSlot = navSlotReady ? document.getElementById('studio-tools-nav-slot') : null;
    const topBarContent = (
        <div className={`sm-nav-bar${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            <div className="sm-nav-group">
                <button type="button" className="sm-btn" onClick={onBack}>
                    <ArrowLeft size={14} />
                    工具列表
                </button>
                <button type="button" className="sm-btn" onClick={() => photoInputRef.current?.click()}>
                    <Upload size={13} />
                    导入照片
                </button>
                <button type="button" className="sm-btn" onClick={() => setGalleryOpen(true)}>
                    <Images size={13} />
                    画布/历史
                </button>
            </div>

            <div className="sm-nav-group">
                <div className="sm-pill" title="文生贴纸 / 抠图 / 风格重绘使用的生图模型（支持 Flow 渠道）">
                    <span className="sm-pill-label">AI 模型</span>
                    <ChatModelDropdown
                        scopeId="studio-sticker-maker"
                        dropdownType="nav-model"
                        value={activeModelId}
                        models={imageModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(id) => {
                            setModelId(id);
                            writeStorage(STICKER_MODEL_KEY, id);
                        }}
                        showChannelBar
                        channelKind="gen"
                        logoKind="image"
                        menuPlacement="below"
                        buttonVariant="transparent"
                        className="sm-model-dd"
                    />
                    <NodeParamDropdown
                        scopeId="studio-sticker-maker"
                        dropdownType="nav-res"
                        value={activeResolution}
                        options={resolutionOptions}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        menuPlacement="below"
                        menuZIndex={90}
                        className="sm-dd"
                        onSelect={(v) => {
                            if (isFlowActive) {
                                setFlowResolution(v as FlowImageSize);
                                writeStorage(STICKER_FLOW_RES_KEY, v);
                            } else {
                                setImageResolution(v);
                            }
                        }}
                    />
                    {isFlowActive ? (
                        <>
                            {showFlowThinking ? (
                                <NodeParamDropdown
                                    scopeId="studio-sticker-maker"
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
                                    className="sm-dd"
                                    onSelect={(v) => {
                                        const lv = v as FlowThinkingLevel;
                                        setFlowThinking(lv);
                                        writeStorage(STICKER_FLOW_THINKING_KEY, lv);
                                    }}
                                />
                            ) : null}
                            <span
                                className={`sm-flow-dot${flowStatus?.ready ? ' is-ok' : ' is-warn'}`}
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

            <div className="sm-nav-group">
                <button type="button" className="sm-btn" disabled={!activeSticker || Boolean(busyText)} onClick={() => openExportModal('image')}>
                    <Download size={13} />
                    导出中心
                </button>
                {onSendToCanvas ? (
                    <button type="button" className="sm-btn sm-btn-primary" disabled={!activeSticker || Boolean(busyText)} onClick={() => handleDownloadSinglePng(true)}>
                        <Send size={13} />
                        发到画布
                    </button>
                ) : null}
            </div>
        </div>
    );

    if (!host) return null;

    const stickerMap = new Map(stickers.map((s) => [s.id, s]));
    const paperMeta = SHEET_PAPERS[sheetPaper];

    return createPortal(
        <div className={`sm-root${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            {navSlot ? createPortal(topBarContent, navSlot) : null}

            <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleImportPhotoFile(f);
                }}
            />
            <input
                ref={styleRefInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    try {
                        setStyleRefUrl(await readFileAsDataUrl(f));
                        setSelectedStyle('none');
                    } catch (err) {
                        showNotice(errorText(err));
                    }
                }}
            />

            <div className="sm-body">
                {/* 左侧：主舞台 + 底部贴纸条 */}
                <div className="sm-main-col">
                    {busyText || notice ? (
                        <div className="sm-toast">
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

                    <main className="sm-stage">
                        <canvas
                            ref={stageCanvasRef}
                            className="sm-stage-canvas"
                            width={720}
                            height={720}
                            onPointerDown={handleStagePointerDown}
                            onPointerMove={handleStagePointerMove}
                            onPointerUp={handleStagePointerUp}
                            onPointerCancel={handleStagePointerUp}
                            onDoubleClick={() => {
                                updateActive((s) => ({
                                    ...s,
                                    finish: { ...s.finish, yawDeg: -16, pitchDeg: -10 },
                                }));
                            }}
                        />

                        {activeSticker ? (
                            <div className="sm-stage-hint">
                                <span>{activeSticker.name}</span>
                                <span>·</span>
                                <span>{STICKER_MATERIALS.find((m) => m.id === activeSticker.finish.material)?.label}</span>
                                <span>·</span>
                                <span>{activeSticker.finish.view === '3d' ? '拖拽画布 3D 倾斜 / 双击复位' : '2D 平面预览'}</span>
                                {activeSticker.finish.view === '3d' ? (
                                    <button
                                        type="button"
                                        style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3, opacity: 0.8 }}
                                        onClick={() => updateActive((s) => ({ ...s, finish: { ...s.finish, yawDeg: -16, pitchDeg: -10 } }))}
                                    >
                                        <RotateCcw size={11} />
                                        复位
                                    </button>
                                ) : null}
                            </div>
                        ) : null}
                    </main>

                    {/* 底部贴纸条与批量管理 */}
                    <div className="sm-strip-bar">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flexShrink: 0 }}>
                            <button
                                type="button"
                                className={`sm-seg-btn${manageMode ? ' is-active' : ''}`}
                                style={{ padding: '0 9px', height: 26 }}
                                onClick={() => {
                                    setManageMode((v) => !v);
                                    setCheckedIds([]);
                                }}
                            >
                                <CheckSquare size={12} />
                                {manageMode ? '完成' : '管理'}
                            </button>
                            {manageMode ? (
                                <div style={{ display: 'flex', gap: 4 }}>
                                    <button
                                        type="button"
                                        className="sm-seg-btn"
                                        style={{ padding: '0 6px', height: 22, fontSize: 10.5 }}
                                        onClick={() => setCheckedIds(checkedIds.length === stickers.length ? [] : stickers.map((s) => s.id))}
                                    >
                                        全选
                                    </button>
                                    <button
                                        type="button"
                                        className="sm-seg-btn"
                                        style={{ padding: '0 6px', height: 22, fontSize: 10.5 }}
                                        disabled={checkedIds.length === 0}
                                        onClick={() => openExportModal('sheet', checkedIds)}
                                    >
                                        拼版
                                    </button>
                                </div>
                            ) : null}
                        </div>

                        <div className="sm-strip-list">
                            {stickers.map((st) => {
                                const isAct = activeSticker?.id === st.id;
                                const isChk = checkedIds.includes(st.id);
                                return (
                                    <div
                                        key={st.id}
                                        className={`sm-strip-thumb${isAct ? ' is-active' : ''}${manageMode && isChk ? ' is-checked' : ''}`}
                                        title={st.name}
                                        onClick={() => {
                                            if (manageMode) {
                                                setCheckedIds((prev) => (prev.includes(st.id) ? prev.filter((id) => id !== st.id) : [...prev, st.id]));
                                            } else {
                                                setActiveId(st.id);
                                            }
                                        }}
                                    >
                                        <img src={st.cutoutUrl} alt={st.name} />
                                        {!manageMode && stickers.length > 1 ? (
                                            <button
                                                type="button"
                                                className="sm-strip-del"
                                                title="删除贴纸"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setStickers((prev) => {
                                                        const next = prev.filter((x) => x.id !== st.id);
                                                        if (activeId === st.id && next[0]) setActiveId(next[0].id);
                                                        return next;
                                                    });
                                                }}
                                            >
                                                <X size={10} />
                                            </button>
                                        ) : null}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>

                {/* 右侧检视器（① 创作 / ② 边框与材质 / ③ 撕角动效） */}
                <aside className="sm-sidebar">
                    <div className="sm-sidebar-scroll">
                        {/* ① 创作 */}
                        <div className="sm-section">
                            <div className="sm-section-head">
                                <span>① 创作与风格重绘</span>
                            </div>
                            <div className="sm-seg-2">
                                <button
                                    type="button"
                                    className={`sm-seg-btn${createTab === 'photo' ? ' is-active' : ''}`}
                                    onClick={() => setCreateTab('photo')}
                                >
                                    照片 / 重绘
                                </button>
                                <button
                                    type="button"
                                    className={`sm-seg-btn${createTab === 'prompt' ? ' is-active' : ''}`}
                                    onClick={() => setCreateTab('prompt')}
                                >
                                    文生贴纸
                                </button>
                            </div>

                            <div className="sm-seg-3">
                                {STICKER_STYLE_PRESETS.map((p) => (
                                    <button
                                        key={p.id}
                                        type="button"
                                        className={`sm-seg-btn${selectedStyle === p.id && !styleRefUrl ? ' is-active' : ''}`}
                                        style={{ fontSize: 11 }}
                                        onClick={() => {
                                            setSelectedStyle(p.id);
                                            setStyleRefUrl('');
                                        }}
                                    >
                                        {p.label}
                                    </button>
                                ))}
                            </div>

                            <textarea
                                className="sm-textarea"
                                placeholder={createTab === 'prompt'
                                    ? '描述想生成的透明贴纸，如：戴墨镜的赛博橘猫、手绘水彩咖啡杯…'
                                    : '可选：补充风格或改动指令，如：改成复古邮票画风、加上微笑表情…'}
                                value={promptInput}
                                onChange={(e) => setPromptInput(e.target.value)}
                            />

                            {createTab === 'photo' ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <button
                                        type="button"
                                        className="sm-btn"
                                        style={{ flex: 1, height: 28 }}
                                        onClick={() => styleRefInputRef.current?.click()}
                                    >
                                        <ImagePlus size={12} />
                                        {styleRefUrl ? '已选风格参考图' : '风格参考图（可选）'}
                                    </button>
                                    {styleRefUrl ? (
                                        <button
                                            type="button"
                                            className="sm-btn"
                                            style={{ height: 28, padding: '0 8px' }}
                                            onClick={() => setStyleRefUrl('')}
                                        >
                                            <Trash2 size={12} />
                                        </button>
                                    ) : null}
                                </div>
                            ) : null}

                            <button
                                type="button"
                                className="sm-btn sm-btn-primary"
                                style={{ width: '100%' }}
                                disabled={Boolean(busyText)}
                                onClick={handleGenerateOrRestyle}
                            >
                                {createTab === 'prompt' ? <Sparkles size={13} /> : <Wand2 size={13} />}
                                {createTab === 'prompt' ? 'AI 生成透明贴纸' : '应用风格重绘'}
                            </button>
                        </div>

                        {/* ② 边框与物理材质 */}
                        {activeSticker ? (
                            <div className="sm-section">
                                <div className="sm-section-head">
                                    <span>② 模切边框与物理材质</span>
                                    <div style={{ display: 'flex', gap: 4 }}>
                                        <button
                                            type="button"
                                            className={`sm-seg-btn${!activeSticker.border.enabled ? ' is-active' : ''}`}
                                            style={{ height: 22, padding: '0 7px', fontSize: 10.5 }}
                                            onClick={() => updateActive((s) => ({ ...s, border: { ...s.border, enabled: false } }))}
                                        >
                                            无边
                                        </button>
                                        <button
                                            type="button"
                                            className={`sm-seg-btn${activeSticker.border.enabled ? ' is-active' : ''}`}
                                            style={{ height: 22, padding: '0 7px', fontSize: 10.5 }}
                                            onClick={() => updateActive((s) => ({ ...s, border: { ...s.border, enabled: true } }))}
                                        >
                                            模切边
                                        </button>
                                    </div>
                                </div>

                                {activeSticker.border.enabled ? (
                                    <>
                                        <div className="sm-slider-row">
                                            <div className="sm-slider-head">
                                                <span>边框宽度</span>
                                                <span className="sm-slider-val">{activeSticker.border.widthMm.toFixed(1)} mm</span>
                                            </div>
                                            <input
                                                type="range"
                                                className="sm-slider"
                                                min={0.5}
                                                max={10}
                                                step={0.5}
                                                value={activeSticker.border.widthMm}
                                                onChange={(e) => updateActive((s) => ({ ...s, border: { ...s.border, widthMm: Number(e.target.value) } }))}
                                            />
                                        </div>
                                        <div className="sm-slider-row">
                                            <div className="sm-slider-head">
                                                <span>外缘平滑度</span>
                                                <span className="sm-slider-val">{activeSticker.border.smoothMm.toFixed(1)} mm</span>
                                            </div>
                                            <input
                                                type="range"
                                                className="sm-slider"
                                                min={0}
                                                max={8}
                                                step={0.5}
                                                value={activeSticker.border.smoothMm}
                                                onChange={(e) => updateActive((s) => ({ ...s, border: { ...s.border, smoothMm: Number(e.target.value) } }))}
                                            />
                                        </div>
                                        <div className="sm-color-row">
                                            {BORDER_COLOR_PRESETS.map((c) => (
                                                <button
                                                    key={c.hex}
                                                    type="button"
                                                    title={c.label}
                                                    className={`sm-color-dot${activeSticker.border.color.toLowerCase() === c.hex ? ' is-active' : ''}`}
                                                    style={{ background: c.hex }}
                                                    onClick={() => updateActive((s) => ({ ...s, border: { ...s.border, color: c.hex } }))}
                                                />
                                            ))}
                                            <label className="sm-color-dot" title="自定义边框颜色" style={{ background: activeSticker.border.color }}>
                                                <input
                                                    type="color"
                                                    value={activeSticker.border.color}
                                                    style={{ opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }}
                                                    onChange={(e) => updateActive((s) => ({ ...s, border: { ...s.border, color: e.target.value } }))}
                                                />
                                            </label>
                                        </div>
                                    </>
                                ) : null}

                                <div className="sm-seg-2" style={{ marginTop: 4 }}>
                                    <button
                                        type="button"
                                        className={`sm-seg-btn${activeSticker.finish.view === '2d' ? ' is-active' : ''}`}
                                        onClick={() => updateActive((s) => ({ ...s, finish: { ...s.finish, view: '2d' } }))}
                                    >
                                        2D 平面
                                    </button>
                                    <button
                                        type="button"
                                        className={`sm-seg-btn${activeSticker.finish.view === '3d' ? ' is-active' : ''}`}
                                        onClick={() => updateActive((s) => ({ ...s, finish: { ...s.finish, view: '3d' } }))}
                                    >
                                        3D 倾斜
                                    </button>
                                </div>

                                <div className="sm-mat-grid">
                                    {STICKER_MATERIALS.map((m) => (
                                        <button
                                            key={m.id}
                                            type="button"
                                            className={`sm-mat-card${activeSticker.finish.material === m.id ? ' is-active' : ''}`}
                                            onClick={() => updateActive((s) => ({ ...s, finish: { ...s.finish, material: m.id as StickerMaterial } }))}
                                        >
                                            <span className="sm-mat-swatch" style={{ background: m.swatchCss }} />
                                            <span>{m.label}</span>
                                        </button>
                                    ))}
                                </div>

                                {/* 光照方向 & 3D 视角 XY 摇杆 */}
                                <div className="sm-xy-grid">
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                        <span style={{ fontSize: 11, opacity: 0.65 }}>光照方向</span>
                                        <div
                                            className="sm-xy-pad"
                                            onPointerDown={(e) => {
                                                e.currentTarget.setPointerCapture(e.pointerId);
                                                const r = e.currentTarget.getBoundingClientRect();
                                                const lx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
                                                const ly = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
                                                updateActive((s) => ({ ...s, finish: { ...s.finish, lightX: lx, lightY: ly } }));
                                            }}
                                            onPointerMove={(e) => {
                                                if (e.buttons !== 1) return;
                                                const r = e.currentTarget.getBoundingClientRect();
                                                const lx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
                                                const ly = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
                                                updateActive((s) => ({ ...s, finish: { ...s.finish, lightX: lx, lightY: ly } }));
                                            }}
                                        >
                                            <div
                                                className="sm-xy-dot"
                                                style={{
                                                    left: `${((activeSticker.finish.lightX + 1) / 2) * 100}%`,
                                                    top: `${((activeSticker.finish.lightY + 1) / 2) * 100}%`,
                                                }}
                                            />
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, opacity: activeSticker.finish.view === '3d' ? 1 : 0.4 }}>
                                        <span style={{ fontSize: 11, opacity: 0.65 }}>3D 倾斜角</span>
                                        <div
                                            className="sm-xy-pad"
                                            onPointerDown={(e) => {
                                                if (activeSticker.finish.view !== '3d') return;
                                                e.currentTarget.setPointerCapture(e.pointerId);
                                                const r = e.currentTarget.getBoundingClientRect();
                                                const yaw = Math.max(-35, Math.min(35, (((e.clientX - r.left) / r.width) * 2 - 1) * 35));
                                                const pitch = Math.max(-35, Math.min(35, (((e.clientY - r.top) / r.height) * 2 - 1) * 35));
                                                updateActive((s) => ({ ...s, finish: { ...s.finish, yawDeg: yaw, pitchDeg: pitch } }));
                                            }}
                                            onPointerMove={(e) => {
                                                if (e.buttons !== 1 || activeSticker.finish.view !== '3d') return;
                                                const r = e.currentTarget.getBoundingClientRect();
                                                const yaw = Math.max(-35, Math.min(35, (((e.clientX - r.left) / r.width) * 2 - 1) * 35));
                                                const pitch = Math.max(-35, Math.min(35, (((e.clientY - r.top) / r.height) * 2 - 1) * 35));
                                                updateActive((s) => ({ ...s, finish: { ...s.finish, yawDeg: yaw, pitchDeg: pitch } }));
                                            }}
                                        >
                                            <div
                                                className="sm-xy-dot"
                                                style={{
                                                    left: `${((activeSticker.finish.yawDeg / 35 + 1) / 2) * 100}%`,
                                                    top: `${((activeSticker.finish.pitchDeg / 35 + 1) / 2) * 100}%`,
                                                }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ) : null}

                        {/* ③ 撕角动效 */}
                        <div className="sm-section" style={{ borderBottom: 'none' }}>
                            <div className="sm-section-head">
                                <span>③ 3D 撕角卷曲动效</span>
                                <button
                                    type="button"
                                    className="sm-btn"
                                    style={{ height: 24, padding: '0 8px' }}
                                    onClick={() => setPeelPlaying((v) => !v)}
                                >
                                    {peelPlaying ? <Pause size={11} /> : <Play size={11} />}
                                    {peelPlaying ? '暂停' : '循环播放'}
                                </button>
                            </div>
                            <div className="sm-slider-row">
                                <div className="sm-slider-head">
                                    <span>撕开进度</span>
                                    <span className="sm-slider-val">{Math.round(peelProgress * 100)}%</span>
                                </div>
                                <input
                                    type="range"
                                    className="sm-slider"
                                    min={0}
                                    max={100}
                                    value={Math.round(peelProgress * 100)}
                                    onChange={(e) => {
                                        setPeelPlaying(false);
                                        setPeelProgress(Number(e.target.value) / 100);
                                    }}
                                />
                            </div>
                            <div className="sm-slider-row">
                                <div className="sm-slider-head">
                                    <span>撕角方向角度</span>
                                    <span className="sm-slider-val">{peelAngleDeg}°</span>
                                </div>
                                <input
                                    type="range"
                                    className="sm-slider"
                                    min={0}
                                    max={359}
                                    value={peelAngleDeg}
                                    onChange={(e) => {
                                        setPeelAngleDeg(Number(e.target.value));
                                        if (!peelPlaying && peelProgress < 0.05) setPeelProgress(0.48);
                                    }}
                                />
                            </div>
                        </div>
                    </div>
                </aside>
            </div>

            {/* 单图多主体涂抹框选弹窗 */}
            {selectModalSrc ? (
                <div className="sm-modal-backdrop" onClick={() => !busyText && setSelectModalSrc(null)}>
                    <div className="sm-modal" style={{ width: 760 }} onClick={(e) => e.stopPropagation()}>
                        <div className="sm-modal-head">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <Brush size={15} />
                                <span style={{ fontSize: 13.5, fontWeight: 600 }}>选择要做成贴纸的物体</span>
                                <span style={{ fontSize: 11.5, opacity: 0.6 }}>可直接整图抠图，或用画笔涂抹多个物体批量提取</span>
                            </div>
                            <button type="button" className="sm-btn" onClick={() => !busyText && setSelectModalSrc(null)}>
                                <X size={13} />
                                关闭
                            </button>
                        </div>
                        <div className="sm-modal-body" style={{ alignItems: 'center' }}>
                            <div style={{ position: 'relative', maxHeight: 390, borderRadius: 12, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.14)', touchAction: 'none', cursor: 'crosshair' }}>
                                <img
                                    src={selectModalSrc.url}
                                    alt={selectModalSrc.name}
                                    style={{ display: 'block', maxWidth: '100%', maxHeight: 390, objectFit: 'contain', pointerEvents: 'none' }}
                                    onLoad={(e) => {
                                        const c = selectCanvasRef.current;
                                        if (c) {
                                            c.width = e.currentTarget.naturalWidth || 600;
                                            c.height = e.currentTarget.naturalHeight || 600;
                                        }
                                    }}
                                />
                                <canvas
                                    ref={selectCanvasRef}
                                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
                                    onPointerDown={(e) => {
                                        const c = selectCanvasRef.current;
                                        if (!c) return;
                                        c.setPointerCapture(e.pointerId);
                                        const r = c.getBoundingClientRect();
                                        const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                                        const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
                                        selectDrawingRef.current = true;
                                        const st: BrushStrokeBox = { id: Date.now() + Math.random(), points: [{ x: nx, y: ny }], minX: nx, minY: ny, maxX: nx, maxY: ny };
                                        activeStrokeRef.current = st;
                                        setSelectStrokes((prev) => [...prev, st]);
                                    }}
                                    onPointerMove={(e) => {
                                        if (!selectDrawingRef.current || !activeStrokeRef.current) return;
                                        const c = selectCanvasRef.current;
                                        if (!c) return;
                                        const r = c.getBoundingClientRect();
                                        const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                                        const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
                                        const cur = activeStrokeRef.current;
                                        cur.points.push({ x: nx, y: ny });
                                        if (nx < cur.minX) cur.minX = nx;
                                        if (ny < cur.minY) cur.minY = ny;
                                        if (nx > cur.maxX) cur.maxX = nx;
                                        if (ny > cur.maxY) cur.maxY = ny;
                                        setSelectStrokes((prev) => prev.map((s) => (s.id === cur.id ? { ...cur } : s)));
                                    }}
                                    onPointerUp={() => {
                                        selectDrawingRef.current = false;
                                        activeStrokeRef.current = null;
                                    }}
                                />
                            </div>
                            <div style={{ display: 'flex', gap: 8, width: '100%', justifyContent: 'space-between' }}>
                                <button type="button" className="sm-btn" onClick={() => setSelectStrokes([])}>
                                    清空涂抹
                                </button>
                                <div style={{ display: 'flex', gap: 8 }}>
                                    <button type="button" className="sm-btn" disabled={Boolean(busyText)} onClick={() => handleRunMultiItemCutout(true)}>
                                        整图直接抠图
                                    </button>
                                    <button
                                        type="button"
                                        className="sm-btn sm-btn-primary"
                                        disabled={Boolean(busyText) || selectClusters.length === 0}
                                        onClick={() => handleRunMultiItemCutout(false)}
                                    >
                                        <Scissors size={13} />
                                        提取已涂抹的 {selectClusters.length} 个物体
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            ) : null}

            {/* 画布/历史选图弹窗 */}
            {galleryOpen ? (
                <div className="sm-modal-backdrop" onClick={() => setGalleryOpen(false)}>
                    <div className="sm-modal" style={{ width: 640 }} onClick={(e) => e.stopPropagation()}>
                        <div className="sm-modal-head">
                            <span style={{ fontSize: 13.5, fontWeight: 600 }}>从当前画布与历史记录导入照片</span>
                            <button type="button" className="sm-btn" onClick={() => setGalleryOpen(false)}>
                                <X size={13} />
                                关闭
                            </button>
                        </div>
                        <div className="sm-modal-body">
                            {galleryAssets.length === 0 ? (
                                <div style={{ padding: 36, textAlign: 'center', opacity: 0.6, fontSize: 12.5 }}>
                                    当前画布和历史记录中暂无图片，可点击顶部「导入照片」上传本地图片。
                                </div>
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
                                                    setSelectStrokes([]);
                                                    setSelectModalSrc({ url: thumb, name: (a.name || '画布贴纸').slice(0, 12) });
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

            {/* 四合一导出弹窗（透明 PNG / A4 拼版 / MP4 / 透明 GIF） */}
            {exportOpen ? (
                <div className="sm-modal-backdrop" onClick={() => !busyText && setExportOpen(false)}>
                    <div className="sm-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="sm-modal-head">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span style={{ fontSize: 13.5, fontWeight: 600, marginRight: 8 }}>导出中心</span>
                                {([
                                    { id: 'image', label: '透明 PNG' },
                                    { id: 'sheet', label: '打印拼版 (Sheet)' },
                                    { id: 'video', label: 'MP4 撕角视频' },
                                    { id: 'gif', label: '透明 GIF 动图' },
                                ] as Array<{ id: 'image' | 'sheet' | 'video' | 'gif'; label: string }>).map((t) => (
                                    <button
                                        key={t.id}
                                        type="button"
                                        className={`sm-seg-btn${exportTab === t.id ? ' is-active' : ''}`}
                                        style={{ padding: '0 10px' }}
                                        onClick={() => setExportTab(t.id)}
                                    >
                                        {t.label}
                                    </button>
                                ))}
                            </div>
                            <button type="button" className="sm-btn" onClick={() => !busyText && setExportOpen(false)}>
                                <X size={13} />
                                关闭
                            </button>
                        </div>

                        <div className="sm-modal-body">
                            {exportTab === 'image' ? (
                                <div className="sm-export-grid">
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                                        <div style={{ fontSize: 13, fontWeight: 600 }}>单张透明底 PNG</div>
                                        <div style={{ fontSize: 12, opacity: 0.7, lineHeight: 1.6 }}>
                                            完整保留当前模切白边、8 种物理材质反光、2D/3D 视角与当前撕角状态，输出 1024×1024 高清透明 PNG。
                                        </div>
                                        <button type="button" className="sm-btn sm-btn-primary" disabled={Boolean(busyText)} onClick={() => handleDownloadSinglePng(false)}>
                                            <Download size={13} />
                                            下载透明 PNG
                                        </button>
                                        {onSendToCanvas ? (
                                            <button type="button" className="sm-btn" disabled={Boolean(busyText)} onClick={() => handleDownloadSinglePng(true)}>
                                                <Send size={13} />
                                                直接发到主画布
                                            </button>
                                        ) : null}
                                    </div>
                                    <div className="sm-export-preview">
                                        {activeSticker ? (
                                            <img src={activeSticker.cutoutUrl} alt={activeSticker.name} style={{ maxWidth: '72%', maxHeight: 280, objectFit: 'contain' }} />
                                        ) : null}
                                    </div>
                                </div>
                            ) : exportTab === 'sheet' ? (
                                <div className="sm-export-grid">
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                        <div className="sm-seg-2">
                                            <button type="button" className={`sm-seg-btn${sheetPaper === 'a4' ? ' is-active' : ''}`} onClick={() => setSheetPaper('a4')}>
                                                A4 纸
                                            </button>
                                            <button type="button" className={`sm-seg-btn${sheetPaper === 'letter' ? ' is-active' : ''}`} onClick={() => setSheetPaper('letter')}>
                                                US Letter
                                            </button>
                                        </div>
                                        <div style={{ fontSize: 11.5, opacity: 0.65 }}>
                                            MaxRects 自动排布（10mm 页边距 / 4mm 间距），共 {sheetLayout.pages} 页、{sheetLayout.placements.length} 枚贴纸。
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 210, overflowY: 'auto' }}>
                                            {stickers.map((s) => (
                                                <div key={s.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 12 }}>
                                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name} ({s.sizeMm}mm)</span>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        max={30}
                                                        value={sheetCopies[s.id] ?? 0}
                                                        style={{ width: 52, borderRadius: 6, border: '1px solid rgba(255,255,255,0.16)', background: 'rgba(0,0,0,0.25)', color: 'inherit', padding: '3px 6px', fontSize: 12 }}
                                                        onChange={(e) => setSheetCopies((prev) => ({ ...prev, [s.id]: Math.max(0, Math.min(30, Number(e.target.value) || 0)) }))}
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                        <button
                                            type="button"
                                            className="sm-btn sm-btn-primary"
                                            disabled={Boolean(busyText) || sheetLayout.placements.length === 0}
                                            onClick={handleDownloadSheetPages}
                                        >
                                            <Grid size={13} />
                                            下载全部 {sheetLayout.pages} 页拼版 PNG
                                        </button>
                                    </div>
                                    <div className="sm-export-preview" style={{ flexDirection: 'column', gap: 8 }}>
                                        <div
                                            className="sm-sheet-paper"
                                            style={{
                                                width: 240,
                                                height: Math.round(240 * (paperMeta.heightMm / paperMeta.widthMm)),
                                            }}
                                        >
                                            {sheetLayout.placements
                                                .filter((p) => p.page === Math.min(sheetPageIdx, sheetLayout.pages - 1))
                                                .map((p, idx) => {
                                                    const st = stickerMap.get(p.stickerId);
                                                    if (!st) return null;
                                                    return (
                                                        <img
                                                            key={`${p.stickerId}-${idx}`}
                                                            src={st.cutoutUrl}
                                                            alt=""
                                                            style={{
                                                                position: 'absolute',
                                                                left: `${(p.xMm / paperMeta.widthMm) * 100}%`,
                                                                top: `${(p.yMm / paperMeta.heightMm) * 100}%`,
                                                                width: `${(p.wMm / paperMeta.widthMm) * 100}%`,
                                                                height: `${(p.hMm / paperMeta.heightMm) * 100}%`,
                                                                objectFit: 'contain',
                                                            }}
                                                        />
                                                    );
                                                })}
                                        </div>
                                        {sheetLayout.pages > 1 ? (
                                            <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5 }}>
                                                <button type="button" className="sm-btn" style={{ height: 24 }} disabled={sheetPageIdx <= 0} onClick={() => setSheetPageIdx((p) => p - 1)}>上一页</button>
                                                <span>第 {sheetPageIdx + 1} / {sheetLayout.pages} 页</span>
                                                <button type="button" className="sm-btn" style={{ height: 24 }} disabled={sheetPageIdx >= sheetLayout.pages - 1} onClick={() => setSheetPageIdx((p) => p + 1)}>下一页</button>
                                            </div>
                                        ) : null}
                                    </div>
                                </div>
                            ) : exportTab === 'video' ? (
                                <div className="sm-export-grid">
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                                        <div style={{ fontSize: 13, fontWeight: 600 }}>MP4 撕角循环视频</div>
                                        <div style={{ fontSize: 12, opacity: 0.7, lineHeight: 1.6 }}>
                                            以 960×960 / 30 fps 渲染 3.4 秒完整撕开并贴回的 3D 卷曲动画，优先输出 H.264 `.mp4` 视频文件。
                                        </div>
                                        <button type="button" className="sm-btn sm-btn-primary" disabled={Boolean(busyText)} onClick={handleDownloadPeelVideo}>
                                            <Film size={13} />
                                            导出 MP4 视频
                                        </button>
                                    </div>
                                    <div className="sm-export-preview">
                                        {activeSticker ? (
                                            <img src={activeSticker.cutoutUrl} alt={activeSticker.name} style={{ maxWidth: '68%', maxHeight: 260, objectFit: 'contain' }} />
                                        ) : null}
                                    </div>
                                </div>
                            ) : (
                                <div className="sm-export-grid">
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                                        <div style={{ fontSize: 13, fontWeight: 600 }}>透明背景 GIF 动图</div>
                                        <div style={{ fontSize: 12, opacity: 0.7, lineHeight: 1.6 }}>
                                            纯前端编码 480×480 / 16 fps 透明通道循环 GIF89a，适合直接用于聊天表情包、网页贴纸与社媒动图。
                                        </div>
                                        <button type="button" className="sm-btn sm-btn-primary" disabled={Boolean(busyText)} onClick={handleDownloadPeelGif}>
                                            <Download size={13} />
                                            导出透明 GIF
                                        </button>
                                    </div>
                                    <div className="sm-export-preview">
                                        {activeSticker ? (
                                            <img src={activeSticker.cutoutUrl} alt={activeSticker.name} style={{ maxWidth: '68%', maxHeight: 260, objectFit: 'contain' }} />
                                        ) : null}
                                    </div>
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

export default StickerMakerWorkspace;
