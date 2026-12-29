import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type Dispatch,
    type PointerEvent as ReactPointerEvent,
    type SetStateAction,
} from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowLeft,
    ArrowRight,
    Box,
    Code2,
    Copy,
    Download,
    Eye,
    EyeOff,
    History,
    Image as ImageIcon,
    Loader2,
    Lock,
    Plus,
    Redo2,
    RefreshCw,
    RotateCcw,
    RotateCw,
    ScanLine,
    Send,
    Sparkles,
    Trash2,
    Undo2,
    Unlock,
    Upload,
    X,
} from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { apiConfigManager } from '../../config';
import { conversationMediaModels } from '../../utils/chatAgentGenPrefs';
import {
    flowImageResolutions,
    flowImageThinking,
    isFlowWebModel,
    type FlowImageSize,
    type FlowThinkingLevel,
} from '../../config/flowWebModels';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { filterDeletedHistoryItems, loadAllHistoryPages } from '../../utils/historyPersistence';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { withToolVisionChatModels } from '../../utils/toolVisionModels';
import { blobToDataUrl, loadHtmlImage } from '../imageExtract/imageExtractEngine';
import {
    buildBlueprintSvgString,
    buildFurnitureCadSvgPaths,
    computeBlueprintDiff,
    render3dWireframeToCanvas,
    renderCleanPlanPngBlob,
    resolveCameraForPreset,
} from './blueprintEngine';
import {
    analyzeRoomPhotoToBlueprint,
    probeFlowChannelConnection,
    refineBlueprintRenderWithAi,
    renderBlueprintRoomWithAi,
    saveBlueprintBlobAsHistory,
} from './blueprintService';
import {
    BLUEPRINT_CAMERA_PRESETS,
    BLUEPRINT_CHAT_GROUP_KEY,
    BLUEPRINT_CHAT_MODEL_KEY,
    BLUEPRINT_FURNITURE_CATALOG,
    BLUEPRINT_IMAGE_GROUP_KEY,
    BLUEPRINT_IMAGE_MODEL_KEY,
    BLUEPRINT_PALETTES,
    STARTER_BLUEPRINT_SCENES,
    type BlueprintCameraPreset,
    type BlueprintItem,
    type BlueprintRenderVersion,
    type BlueprintScene,
    type BlueprintThemeId,
} from './blueprintTypes';
import './blueprintEditor.css';

const MAX_UNDO = 40;
const SVG_W = 1000;
const SVG_H = 760;

function readStorage(key: string, fallback = ''): string {
    try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}

function writeStorage(key: string, value: string): void {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

function errorText(error: unknown): string {
    return sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
}

function cloneScene(s: BlueprintScene): BlueprintScene {
    return {
        room: { ...s.room, openings: s.room.openings.map((o) => ({ ...o })) },
        camera: { ...s.camera },
        items: s.items.map((i) => ({ ...i })),
    };
}

export default function BlueprintEditorWorkspace({
    host,
    apiConfigs,
    runEditImage,
    history,
    setHistory,
    getCanvasNodes,
    onBack,
    onSendToCanvas,
}: {
    host: HTMLElement | null;
    apiConfigs: ApiConfig[];
    runEditImage: EditImageRunner;
    history: HistoryItem[];
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[];
    onBack: () => void;
    onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    const { isDark, vars } = useStudioContentTheme();
    const [modelRevision, setModelRevision] = useState(0);
    useEffect(() => apiConfigManager.subscribe(() => setModelRevision((v) => v + 1)), []);

    // 看图模型（识图建蓝图）& 生图模型（支持 Flow 渠道 + 画布全部生图模型）
    const [chatModelId, setChatModelId] = useState(() => readStorage(BLUEPRINT_CHAT_MODEL_KEY));
    const [chatGroup, setChatGroup] = useState(() => readStorage(BLUEPRINT_CHAT_GROUP_KEY, PLATFORM_GROUP_AUTO));
    const [imageModelId, setImageModelId] = useState(() => readStorage(BLUEPRINT_IMAGE_MODEL_KEY));
    const [imageGroup, setImageGroup] = useState(() => readStorage(BLUEPRINT_IMAGE_GROUP_KEY, PLATFORM_GROUP_AUTO));
    const [flowResolution, setFlowResolution] = useState<FlowImageSize>('2K');
    const [flowThinking, setFlowThinking] = useState<FlowThinkingLevel>('high');
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);

    const chatModels = useMemo(() => withToolVisionChatModels(
        apiConfigManager.getConfigsByType('Chat').filter((item) => item.enabled !== false),
        [chatModelId],
        { requireImages: true },
    ), [modelRevision, chatModelId]);

    const imageModels = useMemo(() => {
        const fromProps = apiConfigs.filter((item) => item.type === 'Image' && item.enabled !== false);
        const base = fromProps.length ? fromProps : apiConfigManager.getConfigsByType('Image').filter((item) => item.enabled !== false);
        return conversationMediaModels(base, 'image');
    }, [apiConfigs, modelRevision]);

    const activeChatId = useMemo(
        () => (chatModels.some((m) => m.id === chatModelId) ? chatModelId : chatModels[0]?.id || ''),
        [chatModels, chatModelId],
    );
    const activeChatConfig = useMemo(() => chatModels.find((m) => m.id === activeChatId), [chatModels, activeChatId]);

    const activeImageId = useMemo(() => {
        if (imageModels.some((m) => m.id === imageModelId)) return imageModelId;
        return imageModels.find((m) => m.id === 'flow-web:image-3')?.id || imageModels[0]?.id || '';
    }, [imageModels, imageModelId]);
    const activeImageConfig = useMemo(() => imageModels.find((m) => m.id === activeImageId), [imageModels, activeImageId]);

    const isFlowActive = Boolean(activeImageConfig && isFlowWebModel(activeImageConfig.id));
    const flowStatus = useMemo(() => (isFlowActive ? probeFlowChannelConnection() : null), [isFlowActive, modelRevision]);
    const flowResOptions = useMemo<NodeParamOption[]>(
        () => (activeImageConfig ? flowImageResolutions(activeImageConfig.id) : ['1K', '2K', '4K']).map((r) => ({ value: r, label: r })),
        [activeImageConfig],
    );
    const showFlowThinking = Boolean(activeImageConfig && flowImageThinking(activeImageConfig.id));

    const globalBase = apiConfigManager.getGlobalBaseUrl();
    const showChatKey = Boolean(activeChatConfig && shouldShowGatewayKeyPicker(activeChatConfig, globalBase));
    const showImageKey = Boolean(activeImageConfig && !isFlowActive && shouldShowGatewayKeyPicker(activeImageConfig, globalBase));

    // 原实景照 + 蓝图场景状态
    const [photo, setPhoto] = useState<{ url: string; name: string; width: number; height: number } | null>(null);
    const [stagedPhoto, setStagedPhoto] = useState<{ url: string; name: string; width: number; height: number } | null>(null);
    const [scene, setScene] = useState<BlueprintScene | null>(null);
    const [baselineScene, setBaselineScene] = useState<BlueprintScene | null>(null);
    const [undoStack, setUndoStack] = useState<BlueprintScene[]>([]);
    const [redoStack, setRedoStack] = useState<BlueprintScene[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [showStartSetup, setShowStartSetup] = useState(false);

    // 蓝图视图模式 & 配色主题
    const [stageView, setStageView] = useState<'2d' | '3d'>('2d');
    const [themeId, setThemeId] = useState<BlueprintThemeId>('dark-cad');
    const [cameraPreset, setCameraPreset] = useState<BlueprintCameraPreset>('photo');

    // 右侧重绘结果 & 对比
    const [renderInstruction, setRenderInstruction] = useState('');
    const [refineInstruction, setRefineInstruction] = useState('');
    const [renders, setRenders] = useState<BlueprintRenderVersion[]>([]);
    const [activeRenderId, setActiveRenderId] = useState<string | null>(null);
    const [comparePos, setComparePos] = useState(50);

    // 异步状态 & 选图弹窗
    const [busyText, setBusyText] = useState('');
    const [notice, setNotice] = useState('');
    const [pickerMode, setPickerMode] = useState<'canvas' | 'history' | null>(null);
    const [olderHistory, setOlderHistory] = useState<HistoryItem[]>([]);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const svgRef = useRef<SVGSVGElement>(null);
    const canvas3dRef = useRef<HTMLCanvasElement>(null);
    const dragRef = useRef<
        | null
        | { kind: 'item'; id: string; startX: number; startY: number; origX: number; origZ: number }
        | { kind: 'camera'; startX: number; startY: number; origX: number; origZ: number }
    >(null);

    useEffect(() => {
        if (!pickerMode) return;
        let active = true;
        void loadAllHistoryPages({ mediaType: 'image' })
            .then((page) => { if (active) setOlderHistory(page.items); })
            .catch(() => { /* ignore */ });
        return () => { active = false; };
    }, [pickerMode]);

    const historyRecords = useMemo(() => {
        const merged = new Map(olderHistory.map((item) => [item.id, item]));
        history.forEach((item) => merged.set(item.id, item));
        return filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...merged.values()]))
            .filter((item) => item.type === 'image' && item.status === 'completed' && Boolean(item.url || item.thumbnailUrl))
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    }, [olderHistory, history]);

    const pickerAssets = useMemo<MotionAsset[]>(() => {
        if (pickerMode === 'canvas') return motionCanvasAssets(getCanvasNodes(), 'image');
        if (pickerMode === 'history') return historyRecords.map(motionHistoryAsset);
        return [];
    }, [pickerMode, getCanvasNodes, historyRecords]);

    const palette = BLUEPRINT_PALETTES[themeId];
    const hasScene = Boolean(scene);
    const showingStart = !hasScene || showStartSetup;

    // 同步 3D 线框视图渲染
    useEffect(() => {
        if (stageView !== '3d' || !scene || !canvas3dRef.current) return;
        render3dWireframeToCanvas(canvas3dRef.current, scene, cameraPreset, palette, selectedId);
    }, [stageView, scene, cameraPreset, palette, selectedId]);

    const pushScene = useCallback((updater: (prev: BlueprintScene) => BlueprintScene, recordUndo = true) => {
        setScene((prev) => {
            if (!prev) return prev;
            const next = updater(prev);
            if (next === prev) return prev;
            if (recordUndo) {
                setUndoStack((s) => [...s.slice(-(MAX_UNDO - 1)), cloneScene(prev)]);
                setRedoStack([]);
            }
            return next;
        });
    }, []);

    const handleUndo = useCallback(() => {
        setUndoStack((stack) => {
            if (!stack.length) return stack;
            const prev = stack[stack.length - 1];
            setScene((cur) => {
                if (cur) setRedoStack((r) => [...r.slice(-(MAX_UNDO - 1)), cloneScene(cur)]);
                return prev;
            });
            return stack.slice(0, -1);
        });
    }, []);

    const handleRedo = useCallback(() => {
        setRedoStack((stack) => {
            if (!stack.length) return stack;
            const next = stack[stack.length - 1];
            setScene((cur) => {
                if (cur) setUndoStack((u) => [...u.slice(-(MAX_UNDO - 1)), cloneScene(cur)]);
                return next;
            });
            return stack.slice(0, -1);
        });
    }, []);

    // 快捷键 Ctrl+Z / Ctrl+Shift+Z / Delete / R 旋转 45°
    useEffect(() => {
        if (!host || showingStart) return;
        const onKeyDown = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                if (e.shiftKey) handleRedo();
                else handleUndo();
            } else if (selectedId && (e.key === 'Delete' || e.key === 'Backspace')) {
                e.preventDefault();
                pushScene((prev) => ({ ...prev, items: prev.items.filter((i) => i.id !== selectedId) }));
                setSelectedId(null);
            } else if (selectedId && e.key.toLowerCase() === 'r') {
                e.preventDefault();
                pushScene((prev) => ({
                    ...prev,
                    items: prev.items.map((i) => (i.id === selectedId ? { ...i, rotation: (i.rotation + 45) % 360 } : i)),
                }));
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [host, showingStart, handleUndo, handleRedo, selectedId, pushScene]);

    const stageRoomPhoto = useCallback(async (url: string, name: string) => {
        try {
            const img = await loadHtmlImage(url);
            setStagedPhoto({
                url,
                name: name || '室内实景照',
                width: img.naturalWidth || img.width || 1280,
                height: img.naturalHeight || img.height || 960,
            });
            setShowStartSetup(true);
            setNotice('照片已载入，确认好视觉分析模型和生图模型后点击「AI 识别生成平面蓝图」。');
        } catch (error) {
            setNotice(errorText(error));
        }
    }, []);

    const handleLocalFile = useCallback(async (file?: File) => {
        if (!file) return;
        if (!file.type.startsWith('image/')) { setNotice('请选择室内照片图片文件。'); return; }
        await stageRoomPhoto(await blobToDataUrl(file), file.name);
    }, [stageRoomPhoto]);

    const handlePickAsset = useCallback(async (asset: MotionAsset) => {
        setPickerMode(null);
        try {
            const file = await readMotionAssetFile(asset);
            await stageRoomPhoto(await blobToDataUrl(file), asset.name || '画布室内图');
        } catch (error) {
            setNotice(errorText(error));
        }
    }, [stageRoomPhoto]);

    // 执行视觉识图生成蓝图
    const handleAnalyzePhoto = useCallback(async (target = stagedPhoto || photo) => {
        if (!target || !activeChatConfig || busyText) return;
        setBusyText('正在通过视觉模型识别房间尺寸、门窗与家具布局…');
        try {
            const analyzed = await analyzeRoomPhotoToBlueprint({
                photoUrl: target.url,
                chatConfig: activeChatConfig,
                platformGroup: chatGroup,
            });
            setPhoto(target);
            setScene(analyzed);
            setBaselineScene(cloneScene(analyzed));
            setUndoStack([]);
            setRedoStack([]);
            setRenders([]);
            setActiveRenderId(null);
            setSelectedId(analyzed.items[0]?.id || null);
            setCameraPreset('photo');
            setShowStartSetup(false);
            setNotice(`识别完成：房间 ${analyzed.room.width}m × ${analyzed.room.depth}m，共识别出 ${analyzed.items.length} 件可编辑家具。`);
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyText('');
        }
    }, [stagedPhoto, photo, activeChatConfig, chatGroup, busyText]);

    // 加载离线示例房间（零消耗体验）
    const handleLoadStarter = (starterId: string) => {
        const hit = STARTER_BLUEPRINT_SCENES.find((s) => s.id === starterId);
        if (!hit) return;
        const cloned = cloneScene(hit.scene);
        setPhoto(null);
        setScene(cloned);
        setBaselineScene(cloneScene(cloned));
        setUndoStack([]);
        setRedoStack([]);
        setRenders([]);
        setActiveRenderId(null);
        setSelectedId(cloned.items[0]?.id || null);
        setCameraPreset('photo');
        setShowStartSetup(false);
        setNotice(`已加载「${hit.label}」，可直接拖拽家具与相机视锥，或在左侧导入室内照片进行实景重绘。`);
    };

    // 按当前蓝图重绘室内实景（完整支持 Flow 渠道三图条件 + 思考等级 + 清晰度）
    const handleRenderRoom = useCallback(async () => {
        if (!scene || !activeImageConfig || busyText) return;
        if (!photo) {
            setNotice('示例蓝图没有原始室内照片，请先点左上角「换图」导入一张室内实景照片后再执行重绘。');
            return;
        }
        setBusyText(isFlowActive ? '正在准备三图条件并通过 Flow 渠道重绘实景…' : '正在提交三图条件重绘室内实景…');
        try {
            const res = await renderBlueprintRoomWithAi({
                originalPhotoUrl: photo.url,
                photoWidth: photo.width,
                photoHeight: photo.height,
                baselineScene,
                currentScene: scene,
                cameraPreset,
                instruction: renderInstruction,
                imageConfig: activeImageConfig,
                platformGroup: imageGroup,
                flowResolution,
                flowThinking,
                runEditImage,
                onStage: (s) => setBusyText(s),
            });
            const ver: BlueprintRenderVersion = {
                id: `bp-ver-${crypto.randomUUID()}`,
                label: `v${renders.length + 1}`,
                url: res.url,
                kind: 'render',
                cameraPreset,
                diffSummary: res.diffSummary,
                instruction: renderInstruction,
                createdAt: Date.now(),
            };
            setRenders((prev) => [ver, ...prev].slice(0, 24));
            setActiveRenderId(ver.id);
            setNotice(`重绘完成（${ver.label}），可拖动滑块对比改造前后效果。`);
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyText('');
        }
    }, [scene, photo, baselineScene, cameraPreset, renderInstruction, activeImageConfig, imageGroup, isFlowActive, flowResolution, flowThinking, runEditImage, busyText, renders.length]);

    const activeRender = useMemo(() => renders.find((r) => r.id === activeRenderId) || renders[0] || null, [renders, activeRenderId]);

    // 整图微调（Refine）
    const handleRefineRender = useCallback(async () => {
        const inst = refineInstruction.trim();
        if (!activeRender || !photo || !activeImageConfig || !inst || busyText) return;
        setRefineInstruction('');
        setBusyText(isFlowActive ? '正在通过 Flow 渠道执行整图风格/光影微调…' : '正在执行整图风格/光影微调…');
        try {
            const url = await refineBlueprintRenderWithAi({
                currentRenderUrl: activeRender.url,
                originalPhotoUrl: photo.url,
                photoWidth: photo.width,
                photoHeight: photo.height,
                instruction: inst,
                imageConfig: activeImageConfig,
                platformGroup: imageGroup,
                flowResolution,
                flowThinking,
                runEditImage,
            });
            const ver: BlueprintRenderVersion = {
                id: `bp-ver-${crypto.randomUUID()}`,
                label: `v${renders.length + 1}`,
                url,
                kind: 'refine',
                cameraPreset: activeRender.cameraPreset,
                diffSummary: activeRender.diffSummary,
                instruction: inst,
                createdAt: Date.now(),
            };
            setRenders((prev) => [ver, ...prev].slice(0, 24));
            setActiveRenderId(ver.id);
            setNotice(`微调完成（${ver.label}）。`);
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyText('');
        }
    }, [refineInstruction, activeRender, photo, activeImageConfig, imageGroup, isFlowActive, flowResolution, flowThinking, runEditImage, busyText, renders.length]);

    // 导出蓝图 SVG / 蓝图 PNG 发画布 / 重绘图下载或发画布
    const handleExportBlueprintSvg = async () => {
        if (!scene) return;
        const svg = buildBlueprintSvgString(scene, palette, { width: 1280, height: 960, includeGrid: true, includeCamera: true, includeLabels: true });
        const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
        const res = await downloadBlobToUserFolder(blob, `平面蓝图-${Date.now()}.svg`, 'image');
        setNotice(res.ok ? res.hint : res.error || '蓝图 SVG 已导出。');
    };

    const handleSendToCanvas = async (target: 'render' | 'blueprint') => {
        try {
            let blob: Blob;
            let name: string;
            if (target === 'render' && activeRender) {
                const resp = await fetch(activeRender.url);
                blob = await resp.blob();
                name = `实景重绘_${activeRender.label}`;
            } else if (scene) {
                blob = await renderCleanPlanPngBlob(scene);
                name = '2D平面蓝图';
            } else {
                return;
            }
            const items = await saveBlueprintBlobAsHistory(blob, name, activeImageConfig?.modelName || '平面蓝图重绘');
            setHistory((prev) => [...items, ...prev]);
            if (onSendToCanvas) {
                await onSendToCanvas(items);
                setNotice(`已将「${name}」发送到画布。`);
            } else {
                setNotice(`已将「${name}」保存到历史记录。`);
            }
        } catch (error) {
            setNotice(errorText(error));
        }
    };

    // 2D SVG 坐标映射与拖拽交互
    const layout2d = useMemo(() => {
        if (!scene) return { ppm: 100, ox: 100, oy: 100, roomW: 400, roomD: 400, wallT: 12 };
        const pad = 90;
        const ppm = Math.min((SVG_W - pad * 2) / Math.max(1, scene.room.width), (SVG_H - pad * 2) / Math.max(1, scene.room.depth));
        const roomW = scene.room.width * ppm;
        const roomD = scene.room.depth * ppm;
        return { ppm, ox: (SVG_W - roomW) / 2, oy: (SVG_H - roomD) / 2, roomW, roomD, wallT: Math.max(8, Math.min(15, ppm * 0.14)) };
    }, [scene]);

    const clientToSvgDelta = (dxPx: number, dyPx: number) => {
        const rect = svgRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return { dx: 0, dy: 0 };
        return { dx: (dxPx / rect.width) * SVG_W, dy: (dyPx / rect.height) * SVG_H };
    };

    const onSvgPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
        const drag = dragRef.current;
        if (!drag || !scene) return;
        const { dx, dy } = clientToSvgDelta(e.clientX - drag.startX, e.clientY - drag.startY);
        const dmX = dx / layout2d.ppm;
        const dmZ = dy / layout2d.ppm;
        if (drag.kind === 'item') {
            setScene((prev) => {
                if (!prev) return prev;
                return {
                    ...prev,
                    items: prev.items.map((item) => {
                        if (item.id !== drag.id) return item;
                        const nx = Math.max(item.width / 2, Math.min(prev.room.width - item.width / 2, drag.origX + dmX));
                        const nz = Math.max(item.depth / 2, Math.min(prev.room.depth - item.depth / 2, drag.origZ + dmZ));
                        return { ...item, x: Number(nx.toFixed(2)), z: Number(nz.toFixed(2)) };
                    }),
                };
            });
        } else if (drag.kind === 'camera') {
            setScene((prev) => {
                if (!prev) return prev;
                const nx = Math.max(0.25, Math.min(prev.room.width - 0.25, drag.origX + dmX));
                const nz = Math.max(0.25, Math.min(prev.room.depth - 0.25, drag.origZ + dmZ));
                return { ...prev, camera: { ...prev.camera, x: Number(nx.toFixed(2)), z: Number(nz.toFixed(2)) } };
            });
        }
    };

    const onSvgPointerUp = () => { dragRef.current = null; };

    const selectedItem = useMemo(() => scene?.items.find((i) => i.id === selectedId) || null, [scene, selectedId]);
    const diffInfo = useMemo(
        () => (scene ? computeBlueprintDiff(baselineScene, scene, cameraPreset) : { lines: [], hasChanges: false, summary: '' }),
        [baselineScene, scene, cameraPreset],
    );

    const addCatalogItem = (categoryValue: string) => {
        const tpl = BLUEPRINT_FURNITURE_CATALOG.find((c) => c.category === categoryValue);
        if (!tpl || !scene) return;
        const item: BlueprintItem = {
            id: `item-${crypto.randomUUID().slice(0, 8)}`,
            name: tpl.name,
            category: tpl.category,
            x: Number((scene.room.width / 2).toFixed(2)),
            z: Number((scene.room.depth / 2).toFixed(2)),
            width: tpl.width,
            depth: tpl.depth,
            height: tpl.height,
            elevation: tpl.elevation ?? 0,
            rotation: 0,
            visible: true,
            locked: false,
        };
        pushScene((prev) => ({ ...prev, items: [...prev.items, item] }));
        setSelectedId(item.id);
    };

    const navSlot = typeof document !== 'undefined' ? document.getElementById('studio-tools-nav-slot') : null;
    if (!host) return null;

    const topControls = (
        <div className={`bp-nav-bar${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            <div className="bp-nav-group">
                <button type="button" className="bp-btn" onClick={onBack}><ArrowLeft size={14} />工具列表</button>
            </div>
            <div className="bp-nav-group">
                <div className="bp-pill" title="用于分析室内实景照片、提取空间与家具 JSON 的视觉模型">
                    <span className="bp-pill-label">识图</span>
                    <ChatModelDropdown
                        scopeId="studio-blueprint-editor"
                        dropdownType="nav-chat"
                        value={activeChatId}
                        models={chatModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(id) => { setChatModelId(id); writeStorage(BLUEPRINT_CHAT_MODEL_KEY, id); }}
                        showChannelBar
                        channelKind="chat"
                        logoKind="chat"
                        menuPlacement="below"
                        buttonVariant="transparent"
                        className="bp-model-dd"
                    />
                    {showChatKey ? (
                        <PlatformGroupPicker
                            platformGroup={chatGroup || PLATFORM_GROUP_AUTO}
                            modelId={activeChatId}
                            modelConfigId={activeChatId}
                            modelName={activeChatConfig?.modelName || activeChatId}
                            isDark={isDark}
                            compact
                            buttonVariant="bare"
                            menuPlacement="below"
                            showModelKeyOption
                            persistModelSettings={false}
                            onGroupChange={(g) => { setChatGroup(g); writeStorage(BLUEPRINT_CHAT_GROUP_KEY, g); }}
                        />
                    ) : null}
                </div>

                <div className="bp-pill" title="用于按平面蓝图三图条件重绘室内实景的生图模型（支持 Flow 渠道）">
                    <span className="bp-pill-label">重绘</span>
                    <ChatModelDropdown
                        scopeId="studio-blueprint-editor"
                        dropdownType="nav-image"
                        value={activeImageId}
                        models={imageModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(id) => { setImageModelId(id); writeStorage(BLUEPRINT_IMAGE_MODEL_KEY, id); }}
                        showChannelBar
                        channelKind="gen"
                        logoKind="image"
                        menuPlacement="below"
                        buttonVariant="transparent"
                        className="bp-model-dd"
                    />
                    {isFlowActive ? (
                        <>
                            <NodeParamDropdown
                                scopeId="studio-blueprint-editor"
                                dropdownType="nav-flow-res"
                                value={flowResolution}
                                options={flowResOptions}
                                translateLabels={false}
                                isDark={isDark}
                                activeDropdown={activeDropdown}
                                setActiveDropdown={setActiveDropdown}
                                menuPlacement="below"
                                menuZIndex={90}
                                className="bp-dd"
                                onSelect={(v) => setFlowResolution(v as FlowImageSize)}
                            />
                            {showFlowThinking ? (
                                <NodeParamDropdown
                                    scopeId="studio-blueprint-editor"
                                    dropdownType="nav-flow-think"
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
                                    className="bp-dd"
                                    onSelect={(v) => setFlowThinking(v as FlowThinkingLevel)}
                                />
                            ) : null}
                            <span
                                className="bp-flow-dot"
                                style={{ background: flowStatus?.ready ? '#22c55e' : '#f59e0b' }}
                                title={flowStatus?.label}
                            />
                        </>
                    ) : showImageKey ? (
                        <PlatformGroupPicker
                            platformGroup={imageGroup || PLATFORM_GROUP_AUTO}
                            modelId={activeImageId}
                            modelConfigId={activeImageId}
                            modelName={activeImageConfig?.modelName || activeImageId}
                            isDark={isDark}
                            compact
                            buttonVariant="bare"
                            menuPlacement="below"
                            showModelKeyOption
                            persistModelSettings={false}
                            onGroupChange={(g) => { setImageGroup(g); writeStorage(BLUEPRINT_IMAGE_GROUP_KEY, g); }}
                        />
                    ) : null}
                </div>
            </div>

            <div className="bp-nav-group">
                {hasScene ? (
                    <>
                        <button type="button" className="bp-btn" onClick={() => setShowStartSetup((v) => !v)}>
                            <Upload size={14} />{showStartSetup ? '返回蓝图' : '换图'}
                        </button>
                        <button type="button" className="bp-btn" onClick={() => void handleExportBlueprintSvg()}><Code2 size={14} />导出蓝图 SVG</button>
                        <button type="button" className="bp-btn is-primary" onClick={() => void handleSendToCanvas(activeRender ? 'render' : 'blueprint')}>
                            <Send size={14} />{activeRender ? '重绘图发画布' : '蓝图发画布'}
                        </button>
                    </>
                ) : null}
            </div>
        </div>
    );

    return <>
        {navSlot ? createPortal(topControls, navSlot) : null}
        {createPortal(
            <section
                className={`bp-workspace${isDark ? '' : ' is-light'}`}
                style={vars as CSSProperties}
                aria-label="平面蓝图重绘"
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleLocalFile(file);
                }}
            >
                {notice ? (
                    <div className="bp-notice" role="status">
                        <span>{notice}</span>
                        <button type="button" className="bp-mini-btn" onClick={() => setNotice('')}><X size={13} /></button>
                    </div>
                ) : null}

                {showingStart ? (
                    <div className="bp-start-wrap">
                        <div className="bp-start-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                                <div>
                                    <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>平面蓝图重绘</h2>
                                    <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--bp-muted)', lineHeight: 1.6 }}>
                                        上传室内实景照片，先由视觉模型提取房间与家具平面蓝图；自由拖拽修改布局或切换相机机位后，通过 <strong>Flow 渠道（Nano Banana 3 等）</strong> 或画布任意生图模型按三图条件重绘室内实景。
                                    </p>
                                </div>
                                {hasScene ? <button type="button" className="bp-btn" onClick={() => setShowStartSetup(false)}>返回蓝图</button> : null}
                            </div>

                            {stagedPhoto ? (
                                <div className="bp-staged-row">
                                    <div className="bp-staged-thumb"><img src={stagedPhoto.url} alt={stagedPhoto.name} /></div>
                                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                                        <strong style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{stagedPhoto.name}</strong>
                                        <span style={{ fontSize: 11, color: 'var(--bp-muted)' }}>{stagedPhoto.width} × {stagedPhoto.height} · 就绪待识图</span>
                                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                            <button type="button" className="bp-btn" onClick={() => setPickerMode('canvas')}><ImageIcon size={13} />换画布图</button>
                                            <button type="button" className="bp-btn" onClick={() => setPickerMode('history')}><History size={13} />换历史图</button>
                                            <button type="button" className="bp-btn" onClick={() => fileInputRef.current?.click()}><Upload size={13} />换本地图</button>
                                            <button type="button" className="bp-btn" onClick={() => setStagedPhoto(null)}><Trash2 size={13} /></button>
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="bp-dropzone">
                                    <span style={{ fontSize: 12, color: 'var(--bp-muted)' }}>拖拽室内照片到此处，或先选择图片预览（选图后不会自动发送）</span>
                                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                                        <button type="button" className="bp-btn" onClick={() => setPickerMode('canvas')}><ImageIcon size={14} />从画布选图</button>
                                        <button type="button" className="bp-btn" onClick={() => setPickerMode('history')}><History size={14} />从历史选图</button>
                                        <button type="button" className="bp-btn" onClick={() => fileInputRef.current?.click()}><Upload size={14} />上传本地照片</button>
                                    </div>
                                </div>
                            )}

                            {isFlowActive && flowStatus ? (
                                <div style={{ fontSize: 11, color: flowStatus.ready ? '#4ade80' : '#fbbf24', background: 'var(--bp-bg)', border: '1px solid var(--bp-line)', borderRadius: 12, padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <span className="bp-flow-dot" style={{ background: flowStatus.ready ? '#22c55e' : '#f59e0b' }} />
                                    <span>当前重绘已选 Flow 渠道：{flowStatus.label}</span>
                                </div>
                            ) : null}

                            <button type="button" className="bp-btn is-primary" style={{ height: 42 }} disabled={!stagedPhoto || !activeChatConfig || Boolean(busyText)} onClick={() => void handleAnalyzePhoto(stagedPhoto)}>
                                <ScanLine size={15} />{stagedPhoto ? 'AI 识别并生成平面蓝图' : '请先选择一张室内实景照片'}
                            </button>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 4, borderTop: '1px solid var(--bp-line)' }}>
                                <span style={{ fontSize: 11, color: 'var(--bp-muted)' }}>想先免费体验蓝图拖拽与 3D 线框？</span>
                                <div style={{ display: 'flex', gap: 6 }}>
                                    {STARTER_BLUEPRINT_SCENES.map((s) => (
                                        <button key={s.id} type="button" className="bp-btn" onClick={() => handleLoadStarter(s.id)}>{s.label}</button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                ) : scene ? (
                    <div className="bp-main">
                        {/* 左栏：原实景 + 物体框联动 + 房间尺寸 + 家具列表 */}
                        <aside className="bp-left">
                            <div className="bp-panel-head">
                                <span className="bp-panel-title">实景与家具（{scene.items.length}）</span>
                                {photo ? (
                                    <button type="button" className="bp-mini-btn" title="重新识别原图蓝图" onClick={() => void handleAnalyzePhoto(photo)}>
                                        <RefreshCw size={13} />
                                    </button>
                                ) : null}
                            </div>

                            <div className="bp-scroll">
                                {photo ? (
                                    <div className="bp-photo-box">
                                        <img src={photo.url} alt={photo.name} />
                                        {scene.items.map((item) => {
                                            if (!item.photoBbox || !item.visible) return null;
                                            const [x1, y1, x2, y2] = item.photoBbox;
                                            return (
                                                <div
                                                    key={item.id}
                                                    className={`bp-photo-bbox${selectedId === item.id ? ' is-selected' : ''}`}
                                                    style={{
                                                        left: `${x1 / 10}%`,
                                                        top: `${y1 / 10}%`,
                                                        width: `${Math.max(2, (x2 - x1) / 10)}%`,
                                                        height: `${Math.max(2, (y2 - y1) / 10)}%`,
                                                    }}
                                                    title={item.name}
                                                    onClick={() => setSelectedId(item.id)}
                                                />
                                            );
                                        })}
                                    </div>
                                ) : null}

                                <div>
                                    <div className="bp-sec-label"><span>房间三维尺寸（米）</span></div>
                                    <div className="bp-grid-3">
                                        <label className="bp-num-pill"><span>宽</span><input type="number" step={0.2} min={2} max={14} value={scene.room.width} onChange={(e) => pushScene((p) => ({ ...p, room: { ...p.room, width: Math.max(2, Number(e.target.value) || 4) } }), false)} /></label>
                                        <label className="bp-num-pill"><span>深</span><input type="number" step={0.2} min={2} max={14} value={scene.room.depth} onChange={(e) => pushScene((p) => ({ ...p, room: { ...p.room, depth: Math.max(2, Number(e.target.value) || 4) } }), false)} /></label>
                                        <label className="bp-num-pill"><span>高</span><input type="number" step={0.1} min={2} max={6} value={scene.room.height} onChange={(e) => pushScene((p) => ({ ...p, room: { ...p.room, height: Math.max(2, Number(e.target.value) || 2.8) } }), false)} /></label>
                                    </div>
                                </div>

                                <div className="bp-config-box">
                                    <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Plus size={11} />添加标准家具到蓝图</label>
                                    <NodeParamDropdown
                                        scopeId="studio-blueprint-editor"
                                        dropdownType="add-furniture"
                                        value=""
                                        unmatchedLabel="选择家具类型插入…"
                                        options={BLUEPRINT_FURNITURE_CATALOG.map((c) => ({ value: c.category, label: `${c.name}（${c.width}×${c.depth}m）` }))}
                                        translateLabels={false}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        menuPlacement="auto"
                                        menuZIndex={90}
                                        className="bp-dd is-block"
                                        onSelect={addCatalogItem}
                                    />
                                </div>

                                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                    {scene.items.map((item) => (
                                        <div
                                            key={item.id}
                                            className={`bp-item-row${selectedId === item.id ? ' is-selected' : ''}${!item.visible ? ' is-hidden' : ''}`}
                                            onClick={() => setSelectedId(item.id)}
                                        >
                                            <div style={{ flex: 1, minWidth: 0 }}>
                                                <div style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</div>
                                                <div style={{ fontSize: 10, color: 'var(--bp-muted)' }}>{item.width}×{item.depth}m · {Math.round(item.rotation)}°</div>
                                            </div>
                                            <div style={{ display: 'flex', gap: 1 }} onClick={(e) => e.stopPropagation()}>
                                                <button type="button" className="bp-mini-btn" onClick={() => pushScene((p) => ({ ...p, items: p.items.map((x) => (x.id === item.id ? { ...x, locked: !x.locked } : x)) }))}>
                                                    {item.locked ? <Lock size={12} /> : <Unlock size={12} />}
                                                </button>
                                                <button type="button" className="bp-mini-btn" onClick={() => pushScene((p) => ({ ...p, items: p.items.map((x) => (x.id === item.id ? { ...x, visible: !x.visible } : x)) }))}>
                                                    {item.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </aside>

                        {/* 中央舞台：2D 矢量 CAD 蓝图 / 3D 线框视角 */}
                        <div className="bp-center">
                            <div className="bp-stage-toolbar">
                                <button type="button" className={`bp-btn${stageView === '2d' ? ' is-primary' : ''}`} style={{ height: 26 }} onClick={() => setStageView('2d')}>2D 平面蓝图</button>
                                <button type="button" className={`bp-btn${stageView === '3d' ? ' is-primary' : ''}`} style={{ height: 26 }} onClick={() => setStageView('3d')}><Box size={13} />3D 线框引导</button>
                                <NodeParamDropdown
                                    scopeId="studio-blueprint-editor"
                                    dropdownType="bp-theme"
                                    value={themeId}
                                    options={Object.values(BLUEPRINT_PALETTES).map((p) => ({ value: p.id, label: p.label }))}
                                    translateLabels={false}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    menuPlacement="below"
                                    menuZIndex={90}
                                    className="bp-dd"
                                    onSelect={(v) => setThemeId(v as BlueprintThemeId)}
                                />
                                <button type="button" className="bp-mini-btn" disabled={!undoStack.length} onClick={handleUndo} title="撤销 (Ctrl+Z)"><Undo2 size={13} /></button>
                                <button type="button" className="bp-mini-btn" disabled={!redoStack.length} onClick={handleRedo} title="重做 (Ctrl+Shift+Z)"><Redo2 size={13} /></button>
                                <button type="button" className="bp-mini-btn" disabled={!baselineScene} onClick={() => { if (baselineScene) pushScene(() => cloneScene(baselineScene)); }} title="复位全部家具到初始布局"><RotateCcw size={13} /></button>
                            </div>

                            <div className="bp-stage-canvas-wrap" style={{ background: palette.bg }}>
                                {stageView === '2d' ? (
                                    <svg
                                        ref={svgRef}
                                        className="bp-svg-stage"
                                        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                                        onPointerMove={onSvgPointerMove}
                                        onPointerUp={onSvgPointerUp}
                                        onPointerLeave={onSvgPointerUp}
                                        onPointerDown={() => setSelectedId(null)}
                                    >
                                        <rect x={0} y={0} width={SVG_W} height={SVG_H} fill={palette.bg} />
                                        {/* 0.5m 辅助网格 */}
                                        {Array.from({ length: Math.ceil(SVG_W / (layout2d.ppm * 0.5)) + 1 }, (_, i) => {
                                            const x = (layout2d.ox % (layout2d.ppm * 0.5)) + i * layout2d.ppm * 0.5;
                                            return <line key={`gx-${i}`} x1={x} y1={0} x2={x} y2={SVG_H} stroke={palette.gridMinor} strokeWidth={1} />;
                                        })}
                                        {Array.from({ length: Math.ceil(SVG_H / (layout2d.ppm * 0.5)) + 1 }, (_, i) => {
                                            const y = (layout2d.oy % (layout2d.ppm * 0.5)) + i * layout2d.ppm * 0.5;
                                            return <line key={`gy-${i}`} x1={0} y1={y} x2={SVG_W} y2={y} stroke={palette.gridMinor} strokeWidth={1} />;
                                        })}

                                        {/* 平行双线建筑墙体 */}
                                        <rect x={layout2d.ox - layout2d.wallT} y={layout2d.oy - layout2d.wallT} width={layout2d.roomW + layout2d.wallT * 2} height={layout2d.roomD + layout2d.wallT * 2} fill="none" stroke={palette.line} strokeWidth={2} />
                                        <rect x={layout2d.ox} y={layout2d.oy} width={layout2d.roomW} height={layout2d.roomD} fill={palette.bg} stroke={palette.line} strokeWidth={1.5} />

                                        {/* 尺寸标注 */}
                                        <text x={layout2d.ox + layout2d.roomW / 2} y={layout2d.oy - layout2d.wallT - 12} textAnchor="middle" fontSize={12} fill={palette.muted}>
                                            {scene.room.width.toFixed(1)} m
                                        </text>
                                        <text x={layout2d.ox - layout2d.wallT - 16} y={layout2d.oy + layout2d.roomD / 2} textAnchor="middle" fontSize={12} fill={palette.muted} transform={`rotate(-90 ${layout2d.ox - layout2d.wallT - 16} ${layout2d.oy + layout2d.roomD / 2})`}>
                                            {scene.room.depth.toFixed(1)} m
                                        </text>

                                        {/* 门窗开口 */}
                                        {scene.room.openings.map((op) => {
                                            const ow = op.width * layout2d.ppm;
                                            if (op.wall === 'north' || op.wall === 'south') {
                                                const cx = layout2d.ox + op.offset * layout2d.roomW;
                                                const y = op.wall === 'north' ? layout2d.oy - layout2d.wallT : layout2d.oy + layout2d.roomD;
                                                return <rect key={op.id} x={cx - ow / 2} y={y} width={ow} height={layout2d.wallT} fill={palette.bg} stroke={palette.line} strokeWidth={1.5} />;
                                            }
                                            const cy = layout2d.oy + op.offset * layout2d.roomD;
                                            const x = op.wall === 'west' ? layout2d.ox - layout2d.wallT : layout2d.ox + layout2d.roomW;
                                            return <rect key={op.id} x={x} y={cy - ow / 2} width={layout2d.wallT} height={ow} fill={palette.bg} stroke={palette.line} strokeWidth={1.5} />;
                                        })}

                                        {/* 家具图元（支持直接拖拽） */}
                                        {[...scene.items]
                                            .filter((i) => i.visible)
                                            .sort((a, b) => (a.category === 'rug' ? -1 : b.category === 'rug' ? 1 : a.elevation - b.elevation))
                                            .map((item) => {
                                                const cx = layout2d.ox + item.x * layout2d.ppm;
                                                const cy = layout2d.oy + item.z * layout2d.ppm;
                                                const iw = Math.max(14, item.width * layout2d.ppm);
                                                const id = Math.max(14, item.depth * layout2d.ppm);
                                                const isSel = selectedId === item.id;
                                                return (
                                                    <g
                                                        key={item.id}
                                                        transform={`translate(${cx} ${cy}) rotate(${item.rotation})`}
                                                        style={{ cursor: item.locked ? 'default' : 'move' }}
                                                        onPointerDown={(e) => {
                                                            e.stopPropagation();
                                                            setSelectedId(item.id);
                                                            if (!item.locked) {
                                                                dragRef.current = { kind: 'item', id: item.id, startX: e.clientX, startY: e.clientY, origX: item.x, origZ: item.z };
                                                            }
                                                        }}
                                                    >
                                                        <g dangerouslySetInnerHTML={{ __html: buildFurnitureCadSvgPaths(item, iw, id, isSel ? palette.accent : palette.line, palette.fill) }} />
                                                        {isSel ? (
                                                            <rect x={-iw / 2 - 4} y={-id / 2 - 4} width={iw + 8} height={id + 8} rx={4} fill="none" stroke={palette.accent} strokeWidth={1.5} strokeDasharray="4 3" />
                                                        ) : null}
                                                        <text x={0} y={4} textAnchor="middle" fontSize={10} fill={isSel ? palette.accent : palette.muted} pointerEvents="none">
                                                            {item.name}
                                                        </text>
                                                    </g>
                                                );
                                            })}

                                        {/* 可拖拽 2D 相机视锥 */}
                                        {(() => {
                                            const cam = resolveCameraForPreset(scene, cameraPreset);
                                            const cx = layout2d.ox + cam.x * layout2d.ppm;
                                            const cy = layout2d.oy + cam.z * layout2d.ppm;
                                            const rad = ((cam.yawDeg - 90) * Math.PI) / 180;
                                            const len = Math.min(layout2d.roomW, layout2d.roomD) * 0.28;
                                            const half = ((cam.fovDeg * 0.5) * Math.PI) / 180;
                                            const x1 = cx + Math.cos(rad - half) * len;
                                            const y1 = cy + Math.sin(rad - half) * len;
                                            const x2 = cx + Math.cos(rad + half) * len;
                                            const y2 = cy + Math.sin(rad + half) * len;
                                            return (
                                                <g
                                                    style={{ cursor: 'grab' }}
                                                    onPointerDown={(e) => {
                                                        e.stopPropagation();
                                                        setCameraPreset('photo');
                                                        dragRef.current = { kind: 'camera', startX: e.clientX, startY: e.clientY, origX: scene.camera.x, origZ: scene.camera.z };
                                                    }}
                                                >
                                                    <path d={`M ${cx} ${cy} L ${x1} ${y1} A ${len} ${len} 0 0 1 ${x2} ${y2} Z`} fill={palette.accent} fillOpacity={0.18} stroke={palette.accent} strokeWidth={1.2} strokeDasharray="4 3" />
                                                    <circle cx={cx} cy={cy} r={7} fill={palette.accent} stroke={palette.bg} strokeWidth={2} />
                                                </g>
                                            );
                                        })()}
                                    </svg>
                                ) : (
                                    <canvas ref={canvas3dRef} width={960} height={720} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                                )}
                            </div>

                            {/* 选中家具浮动快捷条 */}
                            {selectedItem ? (
                                <div className="bp-selected-bar">
                                    <strong style={{ fontSize: 12, padding: '0 6px' }}>{selectedItem.name}</strong>
                                    <button type="button" className="bp-mini-btn" title="顺时针旋转 45° (R)" onClick={() => pushScene((p) => ({ ...p, items: p.items.map((x) => (x.id === selectedItem.id ? { ...x, rotation: (x.rotation + 45) % 360 } : x)) }))}>
                                        <RotateCw size={13} />
                                    </button>
                                    <label className="bp-num-pill" style={{ width: 66 }}><span>W</span><input type="number" step={0.1} min={0.2} max={6} value={selectedItem.width} onChange={(e) => pushScene((p) => ({ ...p, items: p.items.map((x) => (x.id === selectedItem.id ? { ...x, width: Math.max(0.2, Number(e.target.value) || 0.5) } : x)) }), false)} /></label>
                                    <label className="bp-num-pill" style={{ width: 66 }}><span>D</span><input type="number" step={0.1} min={0.2} max={6} value={selectedItem.depth} onChange={(e) => pushScene((p) => ({ ...p, items: p.items.map((x) => (x.id === selectedItem.id ? { ...x, depth: Math.max(0.2, Number(e.target.value) || 0.5) } : x)) }), false)} /></label>
                                    <button
                                        type="button"
                                        className="bp-mini-btn"
                                        title="复制家具"
                                        onClick={() => {
                                            const copy: BlueprintItem = { ...selectedItem, id: `item-${crypto.randomUUID().slice(0, 8)}`, name: `${selectedItem.name} 副本`, x: Math.min(scene.room.width - 0.3, selectedItem.x + 0.35), z: Math.min(scene.room.depth - 0.3, selectedItem.z + 0.35), photoBbox: undefined };
                                            pushScene((p) => ({ ...p, items: [...p.items, copy] }));
                                            setSelectedId(copy.id);
                                        }}
                                    >
                                        <Copy size={13} />
                                    </button>
                                    <button type="button" className="bp-mini-btn" title="删除家具" onClick={() => { pushScene((p) => ({ ...p, items: p.items.filter((x) => x.id !== selectedItem.id) })); setSelectedId(null); }}>
                                        <Trash2 size={13} />
                                    </button>
                                </div>
                            ) : null}
                        </div>

                        {/* 右栏：空间 Diff + AI 实景重绘 + Before/After 对比 */}
                        <aside className="bp-right">
                            <div className="bp-panel-head">
                                <span className="bp-panel-title">空间重绘与对比</span>
                            </div>

                            <div className="bp-scroll">
                                <div>
                                    <div className="bp-sec-label"><span>实时布局改动 Diff</span></div>
                                    <div className="bp-diff-box">{diffInfo.summary}</div>
                                </div>

                                <div className="bp-config-box">
                                    <label>目标机位视角（同步生成 3D 线框引导图）</label>
                                    <NodeParamDropdown
                                        scopeId="studio-blueprint-editor"
                                        dropdownType="render-cam"
                                        value={cameraPreset}
                                        options={BLUEPRINT_CAMERA_PRESETS}
                                        translateLabels={false}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        menuPlacement="auto"
                                        menuZIndex={90}
                                        className="bp-dd is-block"
                                        onSelect={(v) => setCameraPreset(v as BlueprintCameraPreset)}
                                    />
                                </div>

                                <textarea
                                    className="bp-textarea"
                                    value={renderInstruction}
                                    onChange={(e) => setRenderInstruction(e.target.value)}
                                    placeholder="可选：风格、材质或光照说明（如：暖黄夕阳光线、换为浅橡木地板）"
                                />

                                <button type="button" className="bp-btn is-primary" style={{ height: 38 }} disabled={!activeImageConfig || Boolean(busyText)} onClick={() => void handleRenderRoom()}>
                                    <Sparkles size={14} />{isFlowActive ? '通过 Flow 渠道按蓝图重绘实景' : '按蓝图重绘室内实景'}
                                </button>

                                {activeRender && photo ? (
                                    <>
                                        <div>
                                            <div className="bp-sec-label">
                                                <span>前后效果对比（{activeRender.label}）</span>
                                                <span>{comparePos}%</span>
                                            </div>
                                            <div className="bp-compare-box">
                                                <img src={photo.url} alt="改造前" />
                                                <img src={activeRender.url} alt="改造后" style={{ clipPath: `inset(0 ${100 - comparePos}% 0 0)` }} />
                                                <div className="bp-compare-divider" style={{ left: `${comparePos}%` }} />
                                            </div>
                                            <input type="range" className="bp-range" style={{ marginTop: 8 }} min={0} max={100} value={comparePos} onChange={(e) => setComparePos(Number(e.target.value))} />
                                        </div>

                                        <div>
                                            <div className="bp-sec-label"><span>整图微调（Refine）</span></div>
                                            <div style={{ display: 'flex', gap: 6 }}>
                                                <input
                                                    className="bp-textarea"
                                                    style={{ minHeight: 32, height: 32, padding: '4px 10px' }}
                                                    value={refineInstruction}
                                                    placeholder="微调光影、材质或细节…"
                                                    onChange={(e) => setRefineInstruction(e.target.value)}
                                                    onKeyDown={(e) => { if (e.key === 'Enter') void handleRefineRender(); }}
                                                />
                                                <button type="button" className="bp-btn is-primary" disabled={!refineInstruction.trim() || Boolean(busyText)} onClick={() => void handleRefineRender()}>
                                                    <ArrowRight size={13} />
                                                </button>
                                            </div>
                                        </div>

                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                                            <button
                                                type="button"
                                                className="bp-btn"
                                                onClick={async () => {
                                                    const resp = await fetch(activeRender.url);
                                                    const blob = await resp.blob();
                                                    const res = await downloadBlobToUserFolder(blob, `蓝图重绘_${activeRender.label}_${Date.now()}.png`, 'image');
                                                    setNotice(res.ok ? res.hint : res.error || '已下载');
                                                }}
                                            >
                                                <Download size={13} />下载重绘图
                                            </button>
                                            <button type="button" className="bp-btn is-primary" onClick={() => void handleSendToCanvas('render')}>
                                                <Send size={13} />发送到画布
                                            </button>
                                        </div>

                                        {renders.length > 1 ? (
                                            <div>
                                                <div className="bp-sec-label"><span>渲染历史版本（{renders.length}）</span></div>
                                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                                    {renders.map((r) => (
                                                        <button key={r.id} type="button" className={`bp-btn${r.id === activeRender.id ? ' is-active' : ''}`} style={{ height: 26 }} onClick={() => setActiveRenderId(r.id)}>
                                                            {r.label}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : null}
                                    </>
                                ) : null}
                            </div>
                        </aside>
                    </div>
                ) : null}

                <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void handleLocalFile(f); }} />

                {busyText ? (
                    <div className="bp-overlay">
                        <div style={{ width: 'min(400px, 92%)', padding: 22, borderRadius: 18, background: 'var(--bp-panel)', border: '1px solid var(--bp-line)', display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'center' }}>
                            <Loader2 size={24} className="bp-spin" style={{ margin: '0 auto' }} />
                            <strong style={{ fontSize: 13 }}>{busyText}</strong>
                        </div>
                    </div>
                ) : null}

                {pickerMode ? (
                    <div className="bp-overlay" onClick={() => setPickerMode(null)}>
                        <div className="bp-modal" onClick={(e) => e.stopPropagation()}>
                            <div className="bp-modal-head">
                                <span>{pickerMode === 'canvas' ? '从当前画布选择室内照片' : '从生成历史选择室内照片'}</span>
                                <div style={{ display: 'flex', gap: 6 }}>
                                    <button type="button" className="bp-btn" onClick={() => setPickerMode(pickerMode === 'canvas' ? 'history' : 'canvas')}>
                                        切换到{pickerMode === 'canvas' ? '历史记录' : '画布图片'}
                                    </button>
                                    <button type="button" className="bp-mini-btn" onClick={() => setPickerMode(null)}><X size={15} /></button>
                                </div>
                            </div>
                            <div className="bp-modal-body">
                                {pickerAssets.length ? (
                                    <div className="bp-asset-grid">
                                        {pickerAssets.slice(0, 60).map((asset) => {
                                            const h = pickerMode === 'history' ? historyRecords.find((item) => item.id === asset.id) : undefined;
                                            return (
                                                <button key={asset.id} type="button" className="bp-asset-card" onClick={() => void handlePickAsset(asset)}>
                                                    {h ? <StudioGenerationMedia entry={studioHistoryImageEntry(h)} /> : <img src={asset.thumbnail || ''} alt={asset.name} />}
                                                    <span>{asset.name || '未命名图片'}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p style={{ textAlign: 'center', color: 'var(--bp-muted)', margin: '24px 0' }}>暂无可选图片。</p>
                                )}
                            </div>
                        </div>
                    </div>
                ) : null}
            </section>,
            host,
        )}
    </>;
}
