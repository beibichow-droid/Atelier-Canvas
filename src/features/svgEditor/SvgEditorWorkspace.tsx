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
    type WheelEvent as ReactWheelEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowDown,
    ArrowDownToLine,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    ArrowUpToLine,
    BookmarkPlus,
    Brush,
    Circle,
    Code2,
    Copy,
    Download,
    Eraser,
    Eye,
    EyeOff,
    FileCode2,
    GripVertical,
    History,
    Image as ImageIcon,
    KeyRound,
    Layers,
    Loader2,
    Lock,
    Maximize2,
    Paintbrush,
    Plus,
    Redo2,
    RotateCcw,
    RotateCw,
    Scissors,
    Send,
    Sparkles,
    Square,
    Trash2,
    Type,
    Undo2,
    Unlock,
    Upload,
    Wand2,
    X,
} from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { apiConfigManager } from '../../config';
import { conversationMediaModels } from '../../utils/chatAgentGenPrefs';
import { isFlowWebModel } from '../../config/flowWebModels';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { resolveLayerSplitAuth } from '../../services/layerSplitApi';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { filterDeletedHistoryItems, loadAllHistoryPages } from '../../utils/historyPersistence';
import { normalizeLayerSplitChannel, type LayerSplitChannel } from '../../utils/layerSplit';
import {
    LAYER_SPLIT_DEFAULT_KEY,
    layerSplitKeyScope,
    listLayerSplitKeys,
    readLayerSplitKeyChoices,
    writeLayerSplitKeyChoice,
} from '../../utils/layerSplitKeys';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { clampNb3LayerCount, NB3_TOOL_RESOLUTIONS, normalizeNb3ToolResolution, type Nb3ToolResolution } from '../../utils/nanoBanana3ToolsFal';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { blobToDataUrl, extractTightLayerFromBlob, loadHtmlImage } from '../imageExtract/imageExtractEngine';
import { EXTRACT_SPLIT_CHANNELS } from '../imageExtract/imageExtractTypes';
import {
    buildCssFilterString,
    compositeSvgSceneToBlob,
    ensureAlphaMaskForImage,
    exportSvgScenePsd,
    hitTestSvgLayersAtPoint,
    moveSvgLayerInVisualList,
    parseExternalSvgToLayers,
    reorderSvgLayer,
    serializeSceneToSvg,
} from './svgEditorEngine';
import {
    decomposeImageToSvgLayers,
    generateVectorSvgWithChat,
    runSvgHarmonizeOrPolish,
    runSvgLayerCutout,
    runSvgLayerQuickEdit,
    runSvgMarkedInpaint,
    saveSvgBlobsAsHistoryItems,
} from './svgEditorService';
import {
    DEFAULT_SVG_FILTERS,
    SVG_CANVAS_PRESETS,
    SVG_CHAT_GROUP_STORAGE_KEY,
    SVG_CHAT_MODEL_STORAGE_KEY,
    SVG_EDIT_GROUP_STORAGE_KEY,
    SVG_EDIT_MODEL_STORAGE_KEY,
    SVG_FONT_OPTIONS,
    SVG_LAYER_KIND_LABELS,
    SVG_SPLIT_CHANNEL_STORAGE_KEY,
    type SvgLayerNode,
    type SvgSceneState,
} from './svgEditorTypes';
import './svgEditor.css';

const MAX_UNDO = 50;

function readStorage(key: string, fallback = ''): string {
    try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}

function writeStorage(key: string, value: string): void {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

function errorText(error: unknown): string {
    return sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
}

export default function SvgEditorWorkspace({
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

    // 渠道与模型配置
    const [splitChannel, setSplitChannel] = useState<LayerSplitChannel>(() => normalizeLayerSplitChannel(readStorage(SVG_SPLIT_CHANNEL_STORAGE_KEY, 'nb3')));
    const [keyChoices, setKeyChoices] = useState<Record<string, string>>(readLayerSplitKeyChoices);
    const [nb3Layers, setNb3Layers] = useState<number>(4);
    const [nb3Res, setNb3Res] = useState<Nb3ToolResolution>('2K');

    const imageModels = useMemo(() => {
        const fromProps = apiConfigs.filter((item) => item.type === 'Image' && item.enabled !== false);
        const base = fromProps.length ? fromProps : apiConfigManager.getConfigsByType('Image').filter((item) => item.enabled !== false);
        return conversationMediaModels(base, 'image');
    }, [apiConfigs, modelRevision]);
    const chatModels = useMemo(() => {
        const fromProps = apiConfigs.filter((item) => item.type === 'Chat' && item.enabled !== false);
        return fromProps.length ? fromProps : apiConfigManager.getConfigsByType('Chat').filter((item) => item.enabled !== false);
    }, [apiConfigs, modelRevision]);

    const [editModelId, setEditModelId] = useState(() => readStorage(SVG_EDIT_MODEL_STORAGE_KEY));
    const [editGroup, setEditGroup] = useState(() => readStorage(SVG_EDIT_GROUP_STORAGE_KEY, PLATFORM_GROUP_AUTO));
    const [chatModelId, setChatModelId] = useState(() => readStorage(SVG_CHAT_MODEL_STORAGE_KEY));
    const [chatGroup, setChatGroup] = useState(() => readStorage(SVG_CHAT_GROUP_STORAGE_KEY, PLATFORM_GROUP_AUTO));
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);

    const activeEditModelId = useMemo(() => {
        if (imageModels.some((m) => m.id === editModelId)) return editModelId;
        return imageModels.find((m) => m.id === 'flow-web:image-3')?.id || imageModels[0]?.id || '';
    }, [imageModels, editModelId]);
    const activeEditConfig = useMemo(() => imageModels.find((m) => m.id === activeEditModelId), [imageModels, activeEditModelId]);

    const activeChatModelId = useMemo(() => {
        if (chatModels.some((m) => m.id === chatModelId)) return chatModelId;
        return chatModels[0]?.id || '';
    }, [chatModels, chatModelId]);
    const activeChatConfig = useMemo(() => chatModels.find((m) => m.id === activeChatModelId), [chatModels, activeChatModelId]);

    const globalBase = apiConfigManager.getGlobalBaseUrl();
    const showEditKey = Boolean(activeEditConfig && !isFlowWebModel(activeEditConfig.id) && shouldShowGatewayKeyPicker(activeEditConfig, globalBase));
    const showChatKey = Boolean(activeChatConfig && shouldShowGatewayKeyPicker(activeChatConfig, globalBase));

    const splitAuth = useMemo(() => resolveLayerSplitAuth(splitChannel), [splitChannel, modelRevision]);
    const splitKeyScope = useMemo(() => layerSplitKeyScope(splitChannel, splitAuth.baseUrl), [splitChannel, splitAuth.baseUrl]);
    const splitKeys = useMemo(() => listLayerSplitKeys(splitChannel, splitAuth.baseUrl, splitAuth.apiKey), [splitChannel, splitAuth.baseUrl, splitAuth.apiKey, modelRevision]);
    const activeSplitKey = keyChoices[splitKeyScope] || LAYER_SPLIT_DEFAULT_KEY;

    // 场景与历史栈
    const [scene, setScene] = useState<SvgSceneState>({
        width: 1024,
        height: 1280,
        layers: [],
        sourcePrompt: '',
        versions: [],
    });
    const [undoStack, setUndoStack] = useState<SvgLayerNode[][]>([]);
    const [redoStack, setRedoStack] = useState<SvgLayerNode[][]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [renameDraft, setRenameDraft] = useState('');
    const [draggingLayerId, setDraggingLayerId] = useState<string | null>(null);
    const [dropIndicator, setDropIndicator] = useState<{ targetId: string; placement: 'above' | 'below' } | null>(null);

    // 起始准备态（图转分层 / 文生 SVG / 导入 SVG，均先配置好再点击执行）
    const [startTab, setStartTab] = useState<'image-to-svg' | 'text-to-svg' | 'import-svg'>('image-to-svg');
    const [showStartSetup, setShowStartSetup] = useState(false);
    const [stagedImage, setStagedImage] = useState<{ url: string; name: string; width: number; height: number } | null>(null);
    const [startPrompt, setStartPrompt] = useState('');
    const [importSvgText, setImportSvgText] = useState('');

    // 视口缩放与交互
    const [zoom, setZoom] = useState(0.55);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [inpaintMode, setInpaintMode] = useState(false);
    const [inpaintBrushSize, setInpaintBrushSize] = useState(32);
    const [inpaintStrokes, setInpaintStrokes] = useState<Array<{ points: Array<{ x: number; y: number }>; size: number; color: string }>>([]);
    const [inpaintInstruction, setInpaintInstruction] = useState('');
    const [layerEditPrompt, setLayerEditPrompt] = useState('');

    // 异步状态 & 弹窗
    const [busyStage, setBusyStage] = useState<{ active: boolean; text: string; progress: number }>({ active: false, text: '', progress: 0 });
    const [notice, setNotice] = useState('');
    const [pickerMode, setPickerMode] = useState<'canvas' | 'history' | null>(null);
    const [pickerTarget, setPickerTarget] = useState<'stage' | 'add-image'>('stage');
    const [olderHistory, setOlderHistory] = useState<HistoryItem[]>([]);

    const abortRef = useRef<AbortController | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const svgFileInputRef = useRef<HTMLInputElement>(null);
    const uploadTargetRef = useRef<'stage' | 'add-image'>('stage');
    const textInputRef = useRef<HTMLTextAreaElement>(null);
    const inpaintCanvasRef = useRef<HTMLCanvasElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const drawingStrokeRef = useRef(false);
    const dragRef = useRef<
        | null
        | { kind: 'pan'; startX: number; startY: number; origX: number; origY: number }
        | { kind: 'move'; id: string; startX: number; startY: number; origX: number; origY: number }
        | { kind: 'resize'; id: string; startX: number; startY: number; origW: number; origH: number }
        | { kind: 'rotate'; id: string; cx: number; cy: number; startAngle: number; origRot: number }
    >(null);

    useEffect(() => () => { abortRef.current?.abort(); }, []);

    useEffect(() => {
        if (!pickerMode) return;
        let active = true;
        void loadAllHistoryPages({ mediaType: 'image' })
            .then((page) => { if (active) setOlderHistory(page.items); })
            .catch(() => { /* ignore */ });
        return () => { active = false; };
    }, [pickerMode]);

    // 重绘洋红涂抹画布
    useEffect(() => {
        const canvas = inpaintCanvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const stroke of inpaintStrokes) {
            if (!stroke.points.length) continue;
            ctx.strokeStyle = stroke.color;
            ctx.lineWidth = stroke.size;
            ctx.beginPath();
            ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
            for (let i = 1; i < stroke.points.length; i++) ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
            if (stroke.points.length === 1) ctx.lineTo(stroke.points[0].x + 0.5, stroke.points[0].y + 0.5);
            ctx.stroke();
        }
    }, [inpaintStrokes, inpaintMode, scene.width, scene.height]);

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

    const pushLayers = useCallback((updater: (prev: SvgLayerNode[]) => SvgLayerNode[], recordUndo = true) => {
        setScene((prev) => {
            const next = updater(prev.layers);
            if (next === prev.layers) return prev;
            if (recordUndo) {
                setUndoStack((s) => [...s.slice(-(MAX_UNDO - 1)), prev.layers]);
                setRedoStack([]);
            }
            return { ...prev, layers: next };
        });
    }, []);

    const handleUndo = useCallback(() => {
        setUndoStack((stack) => {
            if (!stack.length) return stack;
            const prevLayers = stack[stack.length - 1];
            setScene((cur) => {
                setRedoStack((r) => [...r.slice(-(MAX_UNDO - 1)), cur.layers]);
                return { ...cur, layers: prevLayers };
            });
            return stack.slice(0, -1);
        });
    }, []);

    const handleRedo = useCallback(() => {
        setRedoStack((stack) => {
            if (!stack.length) return stack;
            const nextLayers = stack[stack.length - 1];
            setScene((cur) => {
                setUndoStack((u) => [...u.slice(-(MAX_UNDO - 1)), cur.layers]);
                return { ...cur, layers: nextLayers };
            });
            return stack.slice(0, -1);
        });
    }, []);

    const selectedLayer = useMemo(() => scene.layers.find((l) => l.id === selectedId) || null, [scene.layers, selectedId]);

    const fitCanvas = useCallback((w = scene.width, h = scene.height) => {
        const vw = Math.max(420, window.innerWidth - 620);
        const vh = Math.max(360, window.innerHeight - 190);
        const nextZoom = Math.min(1, Math.max(0.18, Math.min(vw / w, vh / h) * 0.92));
        setZoom(Number(nextZoom.toFixed(3)));
        setPan({ x: 0, y: 0 });
    }, [scene.width, scene.height]);

    // 快捷键：Ctrl+Z / Ctrl+Shift+Z / 方向键微调 / Delete
    useEffect(() => {
        if (!host) return;
        const onKeyDown = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                if (e.shiftKey) handleRedo();
                else handleUndo();
            } else if (selectedLayer && !selectedLayer.locked && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
                e.preventDefault();
                const step = e.shiftKey ? 10 : 1;
                const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
                const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
                pushLayers((prev) => prev.map((l) => (l.id === selectedLayer.id ? { ...l, x: l.x + dx, y: l.y + dy } : l)));
            } else if (selectedLayer && (e.key === 'Delete' || e.key === 'Backspace')) {
                e.preventDefault();
                pushLayers((prev) => prev.filter((l) => l.id !== selectedLayer.id));
                setSelectedId(null);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [host, handleUndo, handleRedo, selectedLayer, pushLayers]);

    // 暂存待拆图片（不自动发请求）
    const stageImageForSplit = useCallback(async (url: string, name: string) => {
        try {
            const img = await loadHtmlImage(url);
            setStagedImage({
                url,
                name: name || '待拆解图片',
                width: img.naturalWidth || img.width || 0,
                height: img.naturalHeight || img.height || 0,
            });
            setStartTab('image-to-svg');
            setShowStartSetup(true);
            setNotice('图片已加载，选择好拆层渠道与参数后点击「开始拆分为 SVG 图层」。');
        } catch (error) {
            setNotice(errorText(error));
        }
    }, []);

    // 作为普通贴图层直接添加到现有画布
    const addImageLayerToScene = useCallback(async (url: string, name: string) => {
        try {
            const resp = await fetch(url);
            const blob = await resp.blob();
            const tight = await extractTightLayerFromBlob(blob, scene.width, scene.height, { isBackground: false });
            await ensureAlphaMaskForImage(tight.url);
            const node: SvgLayerNode = {
                id: `svg-img-${crypto.randomUUID()}`,
                name: name.replace(/\.[^/.]+$/, '') || '贴图图层',
                kind: 'image',
                x: Math.round((scene.width - tight.width) / 2),
                y: Math.round((scene.height - tight.height) / 2),
                width: tight.width,
                height: tight.height,
                rotation: 0,
                opacity: 1,
                visible: true,
                locked: false,
                filters: { ...DEFAULT_SVG_FILTERS },
                imageUrl: tight.url,
                hasAlpha: tight.hasAlpha,
            };
            pushLayers((prev) => [...prev, node]);
            setSelectedId(node.id);
            setNotice(`已添加贴图图层「${node.name}」。`);
        } catch (error) {
            setNotice(errorText(error));
        }
    }, [scene.width, scene.height, pushLayers]);

    const handleLocalImageFile = useCallback(async (file?: File) => {
        if (!file) return;
        if (!file.type.startsWith('image/')) { setNotice('请选择图片文件。'); return; }
        const url = await blobToDataUrl(file);
        if (uploadTargetRef.current === 'stage') await stageImageForSplit(url, file.name);
        else await addImageLayerToScene(url, file.name);
    }, [stageImageForSplit, addImageLayerToScene]);

    const handlePickMotionAsset = useCallback(async (asset: MotionAsset) => {
        setPickerMode(null);
        try {
            const file = await readMotionAssetFile(asset);
            const url = await blobToDataUrl(file);
            if (pickerTarget === 'stage') await stageImageForSplit(url, asset.name || '画布图片');
            else await addImageLayerToScene(url, asset.name || '画布贴图');
        } catch (error) {
            setNotice(errorText(error));
        }
    }, [pickerTarget, stageImageForSplit, addImageLayerToScene]);

    // 执行：图转分层 SVG
    const handleRunImageToSvg = useCallback(async () => {
        if (!stagedImage || busyStage.active) return;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setBusyStage({ active: true, text: '正在将图片拆分为可编辑 SVG 图层…', progress: 10 });
        try {
            const res = await decomposeImageToSvgLayers({
                imageUrl: stagedImage.url,
                imageName: stagedImage.name,
                channel: splitChannel,
                keyChoice: activeSplitKey,
                nb3LayerCount: nb3Layers,
                nb3Resolution: nb3Res,
                prompt: startPrompt,
                signal: controller.signal,
                onStatus: (text, progress) => setBusyStage({ active: true, text, progress }),
            });
            if (res.historyItem) setHistory((prev) => [res.historyItem!, ...prev]);
            setUndoStack([]);
            setRedoStack([]);
            setScene({ width: res.width, height: res.height, layers: res.layers, sourcePrompt: startPrompt, versions: [] });
            setSelectedId(res.layers[res.layers.length - 1]?.id || null);
            setShowStartSetup(false);
            fitCanvas(res.width, res.height);
            setNotice(`拆分完成，共生成 ${res.layers.length} 个可编辑图层（背景已自动锁定防误触）。`);
        } catch (error) {
            if (!controller.signal.aborted) setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    }, [stagedImage, busyStage.active, splitChannel, activeSplitKey, nb3Layers, nb3Res, startPrompt, fitCanvas, setHistory]);

    // 执行：文生纯矢量分层 SVG（Chat 模型）
    const handleRunTextToSvg = useCallback(async () => {
        const prompt = startPrompt.trim();
        if (!prompt || !activeChatConfig || busyStage.active) return;
        setBusyStage({ active: true, text: '正在通过对话模型生成分层 SVG 作品…', progress: 35 });
        try {
            const res = await generateVectorSvgWithChat({
                prompt,
                width: scene.width,
                height: scene.height,
                chatConfig: activeChatConfig,
                platformGroup: chatGroup,
            });
            setUndoStack([]);
            setRedoStack([]);
            setScene({ width: res.width, height: res.height, layers: res.layers, sourcePrompt: prompt, versions: [] });
            setSelectedId(res.layers[res.layers.length - 1]?.id || null);
            setShowStartSetup(false);
            fitCanvas(res.width, res.height);
            setNotice(`文生 SVG 完成，已解析出 ${res.layers.length} 个可编辑图层。`);
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    }, [startPrompt, activeChatConfig, chatGroup, busyStage.active, scene.width, scene.height, fitCanvas]);

    // 执行：导入或粘贴 .svg 源码
    const handleImportSvgMarkup = useCallback((markup: string) => {
        try {
            const parsed = parseExternalSvgToLayers(markup, scene.width, scene.height);
            setUndoStack([]);
            setRedoStack([]);
            setScene({ width: parsed.width, height: parsed.height, layers: parsed.layers, sourcePrompt: '', versions: [] });
            setSelectedId(parsed.layers[parsed.layers.length - 1]?.id || null);
            setShowStartSetup(false);
            fitCanvas(parsed.width, parsed.height);
            setNotice(`已导入 SVG 并解析为 ${parsed.layers.length} 个独立图层。`);
        } catch (error) {
            setNotice(errorText(error));
        }
    }, [scene.width, scene.height, fitCanvas]);

    // 快捷新增原生 SVG 元素（文字 / 矩形 / 圆形）
    const addPrimitive = (kind: 'text' | 'rect' | 'circle') => {
        const id = `svg-${kind}-${crypto.randomUUID()}`;
        const base: SvgLayerNode = kind === 'text'
            ? {
                id, name: '新建文字', kind: 'text',
                x: Math.round(scene.width * 0.2), y: Math.round(scene.height * 0.16),
                width: Math.round(scene.width * 0.6), height: 90, rotation: 0, opacity: 1,
                visible: true, locked: false, filters: { ...DEFAULT_SVG_FILTERS },
                text: '双击编辑标题', fontFamily: SVG_FONT_OPTIONS[0].value, fontSize: 64,
                fontWeight: 700, textAlign: 'center', lineHeight: 1.2, fill: '#ffffff', stroke: 'none', strokeWidth: 0,
            }
            : kind === 'rect'
                ? {
                    id, name: '矢量矩形', kind: 'rect',
                    x: Math.round(scene.width * 0.3), y: Math.round(scene.height * 0.35),
                    width: 260, height: 160, rotation: 0, opacity: 1,
                    visible: true, locked: false, filters: { ...DEFAULT_SVG_FILTERS },
                    fill: '#3b82f6', stroke: 'none', strokeWidth: 0, rx: 18,
                }
                : {
                    id, name: '矢量圆形', kind: 'circle',
                    x: Math.round(scene.width * 0.38), y: Math.round(scene.height * 0.38),
                    width: 200, height: 200, rotation: 0, opacity: 1,
                    visible: true, locked: false, filters: { ...DEFAULT_SVG_FILTERS },
                    fill: '#10b981', stroke: 'none', strokeWidth: 0,
                };
        pushLayers((prev) => [...prev, base]);
        setSelectedId(id);
    };

    // AI 精修：一键融合 / 一键润色
    const handleHarmonizeOrPolish = async (mode: 'harmonize' | 'polish') => {
        if (!scene.layers.length || !activeEditConfig || busyStage.active) return;
        setBusyStage({ active: true, text: mode === 'polish' ? '正在执行一键润色（保持排版与文字）…' : '正在执行光影融合…', progress: 45 });
        try {
            const topLayer = await runSvgHarmonizeOrPolish({
                mode,
                width: scene.width,
                height: scene.height,
                layers: scene.layers,
                imageConfig: activeEditConfig,
                platformGroup: editGroup,
                runEditImage,
            });
            pushLayers((prev) => [...prev, topLayer]);
            setSelectedId(topLayer.id);
            setNotice(mode === 'polish' ? '一键润色完成，已作为新顶层叠加（底层可编辑图层保留）。' : '光影融合完成，已作为新顶层叠加。');
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    };

    // AI 精修：洋红笔迹局部改图 / 消除
    const handleApplyInpaint = async () => {
        if (!inpaintStrokes.length || !activeEditConfig || busyStage.active) return;
        setBusyStage({ active: true, text: inpaintInstruction.trim() ? '正在按洋红笔迹执行局部改图…' : '正在消除洋红涂抹区域并补全背景…', progress: 45 });
        try {
            const resultLayer = await runSvgMarkedInpaint({
                instruction: inpaintInstruction,
                strokes: inpaintStrokes,
                width: scene.width,
                height: scene.height,
                layers: scene.layers,
                imageConfig: activeEditConfig,
                platformGroup: editGroup,
                runEditImage,
            });
            pushLayers((prev) => [...prev, resultLayer]);
            setSelectedId(resultLayer.id);
            setInpaintStrokes([]);
            setInpaintInstruction('');
            setInpaintMode(false);
            setNotice('局部改图完成，已作为新图层叠加在顶部。');
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    };

    // AI 精修：单层主体抠图
    const handleCutoutLayer = async () => {
        if (!selectedLayer || selectedLayer.kind !== 'image' || !activeEditConfig || busyStage.active) return;
        const targetId = selectedLayer.id;
        setBusyStage({ active: true, text: `正在对「${selectedLayer.name}」执行透明主体抠图…`, progress: 45 });
        try {
            const res = await runSvgLayerCutout({
                layer: selectedLayer,
                canvasWidth: scene.width,
                canvasHeight: scene.height,
                imageConfig: activeEditConfig,
                platformGroup: editGroup,
                runEditImage,
            });
            pushLayers((prev) => prev.map((l) => (l.id === targetId ? { ...l, ...res } : l)));
            setNotice(`已完成「${selectedLayer.name}」透明抠图。`);
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    };

    // AI 精修：单层快速改图
    const handleQuickEditLayer = async () => {
        const prompt = layerEditPrompt.trim();
        if (!selectedLayer || selectedLayer.kind !== 'image' || !prompt || !activeEditConfig || busyStage.active) return;
        const targetId = selectedLayer.id;
        setLayerEditPrompt('');
        setBusyStage({ active: true, text: `正在修改图层「${selectedLayer.name}」…`, progress: 45 });
        try {
            const res = await runSvgLayerQuickEdit({
                layer: selectedLayer,
                instruction: prompt,
                imageConfig: activeEditConfig,
                platformGroup: editGroup,
                runEditImage,
            });
            pushLayers((prev) => prev.map((l) => (l.id === targetId ? { ...l, ...res } : l)));
            setNotice(`图层「${selectedLayer.name}」修改完成。`);
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    };

    // 保存会话版本快照
    const handleSaveSnapshot = () => {
        if (!scene.layers.length) return;
        const num = String(scene.versions.length + 1).padStart(3, '0');
        setScene((prev) => ({
            ...prev,
            versions: [
                ...prev.versions,
                {
                    id: `ver-${crypto.randomUUID()}`,
                    label: `v${num}`,
                    createdAt: Date.now(),
                    note: `${prev.layers.length} 个图层`,
                    width: prev.width,
                    height: prev.height,
                    layers: prev.layers.map((l) => ({ ...l, filters: { ...l.filters } })),
                },
            ],
        }));
        setNotice(`已保存版本快照 v${num}，可在右侧栏随时回滚。`);
    };

    // 导出：独立 .svg / 多倍率 PNG / 分层 PSD / 发到画布
    const handleExportSvg = async () => {
        const svgText = serializeSceneToSvg(scene.width, scene.height, scene.layers);
        const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
        const res = await downloadBlobToUserFolder(blob, `SVG图层作品-${Date.now()}.svg`, 'image');
        setNotice(res.ok ? res.hint : res.error || 'SVG 导出完成');
    };

    const handleExportPng = async (scale: 1 | 2 = 1) => {
        try {
            const blob = await compositeSvgSceneToBlob({ width: scene.width, height: scene.height, layers: scene.layers, scale, format: 'png' });
            const res = await downloadBlobToUserFolder(blob, `SVG导出_${scale}x_${Date.now()}.png`, 'image');
            setNotice(res.ok ? res.hint : res.error || 'PNG 导出完成');
        } catch (error) {
            setNotice(errorText(error));
        }
    };

    const handleExportPsd = async () => {
        try {
            setBusyStage({ active: true, text: '正在打包分层 PSD…', progress: 60 });
            const blob = await exportSvgScenePsd(scene.width, scene.height, scene.layers);
            const res = await downloadBlobToUserFolder(blob, `SVG分层-${Date.now()}.psd`, 'image');
            setNotice(res.ok ? res.hint : res.error || 'PSD 导出完成');
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    };

    const handleSendToCanvas = async () => {
        try {
            const blob = await compositeSvgSceneToBlob({ width: scene.width, height: scene.height, layers: scene.layers, scale: 1, format: 'png' });
            const items = await saveSvgBlobsAsHistoryItems({
                blobs: [blob],
                names: ['SVG 合成作品'],
                modelName: 'SVG 图层编辑器',
            });
            setHistory((prev) => [...items, ...prev]);
            if (onSendToCanvas) {
                await onSendToCanvas(items);
                setNotice('已将当前 SVG 合成图发送到画布。');
            } else {
                setNotice('已保存到历史记录。');
            }
        } catch (error) {
            setNotice(errorText(error));
        }
    };

    // 画布坐标换算 + Alpha 像素穿透点击
    const clientToCanvasPoint = (clientX: number, clientY: number) => {
        const rect = stageRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
        return {
            x: ((clientX - rect.left) / rect.width) * scene.width,
            y: ((clientY - rect.top) / rect.height) * scene.height,
        };
    };

    const onStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
        if (inpaintMode) {
            const pt = clientToCanvasPoint(e.clientX, e.clientY);
            drawingStrokeRef.current = true;
            setInpaintStrokes((prev) => [...prev, { points: [pt], size: inpaintBrushSize, color: '#ff00ff' }]);
            return;
        }
        if (e.button === 1 || e.shiftKey) {
            dragRef.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
            return;
        }
        const pt = clientToCanvasPoint(e.clientX, e.clientY);
        const hit = hitTestSvgLayersAtPoint(scene.layers, pt.x, pt.y);
        if (!hit) {
            setSelectedId(null);
            return;
        }
        setSelectedId(hit.id);
        if (!hit.locked) {
            dragRef.current = { kind: 'move', id: hit.id, startX: e.clientX, startY: e.clientY, origX: hit.x, origY: hit.y };
        }
    };

    const onStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
        if (inpaintMode && drawingStrokeRef.current) {
            const pt = clientToCanvasPoint(e.clientX, e.clientY);
            setInpaintStrokes((prev) => {
                if (!prev.length) return prev;
                const copy = [...prev];
                const last = copy[copy.length - 1];
                copy[copy.length - 1] = { ...last, points: [...last.points, pt] };
                return copy;
            });
            return;
        }
        const drag = dragRef.current;
        if (!drag) return;
        if (drag.kind === 'pan') {
            setPan({ x: drag.origX + (e.clientX - drag.startX), y: drag.origY + (e.clientY - drag.startY) });
        } else if (drag.kind === 'move') {
            const dx = (e.clientX - drag.startX) / zoom;
            const dy = (e.clientY - drag.startY) / zoom;
            setScene((prev) => ({
                ...prev,
                layers: prev.layers.map((l) => (l.id === drag.id ? { ...l, x: Math.round(drag.origX + dx), y: Math.round(drag.origY + dy) } : l)),
            }));
        } else if (drag.kind === 'resize') {
            const dx = (e.clientX - drag.startX) / zoom;
            const dy = (e.clientY - drag.startY) / zoom;
            setScene((prev) => ({
                ...prev,
                layers: prev.layers.map((l) => (l.id === drag.id
                    ? { ...l, width: Math.max(24, Math.round(drag.origW + dx)), height: Math.max(24, Math.round(drag.origH + dy)) }
                    : l)),
            }));
        } else if (drag.kind === 'rotate') {
            const angle = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx);
            const deltaDeg = ((angle - drag.startAngle) * 180) / Math.PI;
            setScene((prev) => ({
                ...prev,
                layers: prev.layers.map((l) => (l.id === drag.id ? { ...l, rotation: Math.round(drag.origRot + deltaDeg) } : l)),
            }));
        }
    };

    const onStagePointerUp = () => {
        drawingStrokeRef.current = false;
        dragRef.current = null;
    };

    const onStageWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
        if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const factor = e.deltaY < 0 ? 1.1 : 0.9;
            setZoom((z) => Math.max(0.12, Math.min(4, Number((z * factor).toFixed(3)))));
        }
    };

    const updateSelected = (patch: Partial<SvgLayerNode>, recordUndo = false) => {
        if (!selectedLayer) return;
        pushLayers((prev) => prev.map((l) => (l.id === selectedLayer.id ? { ...l, ...patch } : l)), recordUndo);
    };

    const hasScene = scene.layers.length > 0;
    const showingStart = !hasScene || showStartSetup;
    const reversedLayers = useMemo(() => [...scene.layers].reverse(), [scene.layers]);
    const navSlot = typeof document !== 'undefined' ? document.getElementById('studio-tools-nav-slot') : null;

    const presetOptions = useMemo<NodeParamOption[]>(() => SVG_CANVAS_PRESETS.map((p) => ({ value: p.id, label: p.label })), []);
    const activePresetId = useMemo(
        () => SVG_CANVAS_PRESETS.find((p) => p.width === scene.width && p.height === scene.height)?.id || '4:5',
        [scene.width, scene.height],
    );
    const channelOptions = useMemo<NodeParamOption[]>(
        () => EXTRACT_SPLIT_CHANNELS.map((c) => ({ value: c.id, label: `${c.label}（${c.badge}）` })),
        [],
    );
    const keyOptions = useMemo<NodeParamOption[]>(() => splitKeys.map((k) => ({ value: k.value, label: k.label })), [splitKeys]);
    const fontOptions = useMemo<NodeParamOption[]>(() => SVG_FONT_OPTIONS.map((f) => ({ value: f.value, label: f.label })), []);

    if (!host) return null;

    const topControls = (
        <div className={`se-nav-bar${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            <div className="se-nav-group">
                <button type="button" className="se-btn" onClick={onBack}><ArrowLeft size={14} />工具列表</button>
                <div className="se-pill">
                    <span className="se-pill-label">画布</span>
                    <NodeParamDropdown
                        scopeId="studio-svg-editor"
                        dropdownType="nav-preset"
                        value={activePresetId}
                        options={presetOptions}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        menuPlacement="below"
                        menuZIndex={90}
                        className="se-dd"
                        onSelect={(val) => {
                            const hit = SVG_CANVAS_PRESETS.find((p) => p.id === val);
                            if (hit) {
                                setScene((prev) => ({ ...prev, width: hit.width, height: hit.height }));
                                fitCanvas(hit.width, hit.height);
                            }
                        }}
                    />
                </div>
            </div>

            <div className="se-nav-group">
                <div className="se-pill">
                    <span className="se-pill-label">拆层</span>
                    <NodeParamDropdown
                        scopeId="studio-svg-editor"
                        dropdownType="nav-channel"
                        value={splitChannel}
                        options={channelOptions}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        menuPlacement="below"
                        menuZIndex={90}
                        className="se-dd"
                        onSelect={(val) => {
                            const next = normalizeLayerSplitChannel(val);
                            setSplitChannel(next);
                            writeStorage(SVG_SPLIT_CHANNEL_STORAGE_KEY, next);
                        }}
                    />
                </div>
                {splitChannel !== 'flow' && splitKeys.length > 1 ? (
                    <div className="se-pill">
                        <KeyRound size={12} />
                        <NodeParamDropdown
                            scopeId="studio-svg-editor"
                            dropdownType="nav-key"
                            value={activeSplitKey}
                            options={keyOptions}
                            translateLabels={false}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            menuPlacement="below"
                            menuZIndex={90}
                            className="se-dd"
                            onSelect={(val) => {
                                writeLayerSplitKeyChoice(splitKeyScope, val);
                                setKeyChoices((prev) => ({ ...prev, [splitKeyScope]: val }));
                            }}
                        />
                    </div>
                ) : null}
                <div className="se-pill" title="融合、润色、局部改图与抠图使用的生图模型（支持 Flow 渠道）">
                    <span className="se-pill-label">精修</span>
                    <ChatModelDropdown
                        scopeId="studio-svg-editor"
                        dropdownType="nav-edit-model"
                        value={activeEditModelId}
                        models={imageModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(id) => { setEditModelId(id); writeStorage(SVG_EDIT_MODEL_STORAGE_KEY, id); }}
                        showChannelBar
                        channelKind="gen"
                        logoKind="image"
                        menuPlacement="below"
                        buttonVariant="transparent"
                        className="se-model-dd"
                    />
                    {showEditKey ? (
                        <PlatformGroupPicker
                            platformGroup={editGroup || PLATFORM_GROUP_AUTO}
                            modelId={activeEditModelId}
                            modelConfigId={activeEditModelId}
                            modelName={activeEditConfig?.modelName || activeEditModelId}
                            isDark={isDark}
                            compact
                            buttonVariant="bare"
                            menuPlacement="below"
                            showModelKeyOption
                            persistModelSettings={false}
                            onGroupChange={(g) => { setEditGroup(g); writeStorage(SVG_EDIT_GROUP_STORAGE_KEY, g); }}
                        />
                    ) : null}
                </div>
            </div>

            <div className="se-nav-group">
                {hasScene ? (
                    <>
                        <button type="button" className="se-btn" onClick={() => void handleExportSvg()}><Code2 size={14} />导出 SVG</button>
                        <button type="button" className="se-btn" onClick={() => void handleExportPsd()}><FileCode2 size={14} />PSD</button>
                        <button type="button" className="se-btn is-primary" onClick={() => void handleSendToCanvas()}><Send size={14} />发到画布</button>
                    </>
                ) : null}
            </div>
        </div>
    );

    return <>
        {navSlot ? createPortal(topControls, navSlot) : null}
        {createPortal(
            <section
                className={`se-workspace${isDark ? '' : ' is-light'}`}
                style={vars as CSSProperties}
                aria-label="SVG 图层编辑器"
                onContextMenu={(e) => e.preventDefault()}
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const file = e.dataTransfer.files?.[0];
                    if (!file) return;
                    if (file.name.toLowerCase().endsWith('.svg')) {
                        void file.text().then((text) => {
                            setImportSvgText(text);
                            setStartTab('import-svg');
                            setShowStartSetup(true);
                            setNotice('已读取 SVG 文件内容，点击「解析并导入画布」即可编辑。');
                        });
                    } else {
                        uploadTargetRef.current = showingStart ? 'stage' : 'add-image';
                        void handleLocalImageFile(file);
                    }
                }}
            >
                {notice ? (
                    <div className="se-notice" role="status">
                        <span>{notice}</span>
                        <button type="button" className="se-mini-btn" onClick={() => setNotice('')}><X size={13} /></button>
                    </div>
                ) : null}

                {showingStart ? (
                    <div className="se-start-wrap">
                        <div className="se-start-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                                <div>
                                    <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>SVG 图层编辑器</h2>
                                    <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--se-muted)', lineHeight: 1.6 }}>
                                        混合分层 SVG 设计工坊：支持图转透明图层 SVG、文生纯矢量 SVG 或导入外部 .svg，并在画布内结合 Flow / Fal / Soon 模型完成融合、润色与洋红笔迹局部改图。
                                    </p>
                                </div>
                                {hasScene ? (
                                    <button type="button" className="se-btn" onClick={() => setShowStartSetup(false)}>返回画布</button>
                                ) : null}
                            </div>

                            <div className="se-tabs">
                                <button type="button" className={`se-tab${startTab === 'image-to-svg' ? ' is-active' : ''}`} onClick={() => setStartTab('image-to-svg')}>图转分层 SVG</button>
                                <button type="button" className={`se-tab${startTab === 'text-to-svg' ? ' is-active' : ''}`} onClick={() => setStartTab('text-to-svg')}>文生矢量 SVG</button>
                                <button type="button" className={`se-tab${startTab === 'import-svg' ? ' is-active' : ''}`} onClick={() => setStartTab('import-svg')}>导入 / 粘贴 SVG</button>
                            </div>

                            {startTab === 'image-to-svg' ? (
                                <>
                                    {stagedImage ? (
                                        <div className="se-staged-row">
                                            <div className="se-staged-thumb"><img src={stagedImage.url} alt={stagedImage.name} /></div>
                                            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                                                <strong style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{stagedImage.name}</strong>
                                                <span style={{ fontSize: 11, color: 'var(--se-muted)' }}>{stagedImage.width} × {stagedImage.height} · 就绪待拆分</span>
                                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                                    <button type="button" className="se-btn" onClick={() => { setPickerTarget('stage'); setPickerMode('canvas'); }}><ImageIcon size={13} />换画布图</button>
                                                    <button type="button" className="se-btn" onClick={() => { setPickerTarget('stage'); setPickerMode('history'); }}><History size={13} />换历史图</button>
                                                    <button type="button" className="se-btn" onClick={() => { uploadTargetRef.current = 'stage'; fileInputRef.current?.click(); }}><Upload size={13} />换本地图</button>
                                                    <button type="button" className="se-btn" onClick={() => setStagedImage(null)}><Trash2 size={13} /></button>
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="se-dropzone">
                                            <span style={{ fontSize: 12, color: 'var(--se-muted)' }}>拖拽图片到此处，或先选择图片预览（选图后不会自动发送）</span>
                                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                                                <button type="button" className="se-btn" onClick={() => { setPickerTarget('stage'); setPickerMode('canvas'); }}><ImageIcon size={14} />从画布选图</button>
                                                <button type="button" className="se-btn" onClick={() => { setPickerTarget('stage'); setPickerMode('history'); }}><History size={14} />从历史选图</button>
                                                <button type="button" className="se-btn" onClick={() => { uploadTargetRef.current = 'stage'; fileInputRef.current?.click(); }}><Upload size={14} />上传本地图片</button>
                                            </div>
                                        </div>
                                    )}

                                    <div className="se-config-grid">
                                        <div className="se-config-box">
                                            <label>拆层渠道与模型</label>
                                            <NodeParamDropdown
                                                scopeId="studio-svg-editor"
                                                dropdownType="start-channel"
                                                value={splitChannel}
                                                options={channelOptions}
                                                translateLabels={false}
                                                isDark={isDark}
                                                activeDropdown={activeDropdown}
                                                setActiveDropdown={setActiveDropdown}
                                                menuPlacement="auto"
                                                menuZIndex={90}
                                                className="se-dd is-block"
                                                onSelect={(val) => {
                                                    const next = normalizeLayerSplitChannel(val);
                                                    setSplitChannel(next);
                                                    writeStorage(SVG_SPLIT_CHANNEL_STORAGE_KEY, next);
                                                }}
                                            />
                                        </div>
                                        {splitChannel === 'nb3' ? (
                                            <div className="se-config-box">
                                                <label>拆分层数与清晰度</label>
                                                <div style={{ display: 'flex', gap: 8 }}>
                                                    <NodeParamDropdown
                                                        scopeId="studio-svg-editor"
                                                        dropdownType="start-nb3-count"
                                                        value={String(nb3Layers)}
                                                        options={[3, 4, 5, 6].map((n) => ({ value: String(n), label: `${n} 层` }))}
                                                        translateLabels={false}
                                                        isDark={isDark}
                                                        activeDropdown={activeDropdown}
                                                        setActiveDropdown={setActiveDropdown}
                                                        menuPlacement="auto"
                                                        menuZIndex={90}
                                                        className="se-dd"
                                                        onSelect={(v) => setNb3Layers(clampNb3LayerCount(v))}
                                                    />
                                                    <NodeParamDropdown
                                                        scopeId="studio-svg-editor"
                                                        dropdownType="start-nb3-res"
                                                        value={nb3Res}
                                                        options={NB3_TOOL_RESOLUTIONS.map((r) => ({ value: r, label: r }))}
                                                        translateLabels={false}
                                                        isDark={isDark}
                                                        activeDropdown={activeDropdown}
                                                        setActiveDropdown={setActiveDropdown}
                                                        menuPlacement="auto"
                                                        menuZIndex={90}
                                                        className="se-dd"
                                                        onSelect={(v) => setNb3Res(normalizeNb3ToolResolution(v))}
                                                    />
                                                </div>
                                            </div>
                                        ) : null}
                                    </div>

                                    <textarea
                                        className="se-textarea"
                                        style={{ minHeight: 42 }}
                                        value={startPrompt}
                                        onChange={(e) => setStartPrompt(e.target.value)}
                                        placeholder="可选：补充拆层提示（留空则自动拆出干净背景 + 独立透明前景层）"
                                    />
                                    <button type="button" className="se-btn is-primary" style={{ height: 42 }} disabled={!stagedImage || busyStage.active} onClick={() => void handleRunImageToSvg()}>
                                        <Sparkles size={15} />{stagedImage ? '开始拆分为 SVG 图层' : '请先选择一张图片'}
                                    </button>
                                </>
                            ) : startTab === 'text-to-svg' ? (
                                <>
                                    <div className="se-config-grid">
                                        <div className="se-config-box">
                                            <label>文生 SVG 对话模型</label>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                <ChatModelDropdown
                                                    scopeId="studio-svg-editor"
                                                    dropdownType="start-chat-model"
                                                    value={activeChatModelId}
                                                    models={chatModels}
                                                    isDark={isDark}
                                                    activeDropdown={activeDropdown}
                                                    setActiveDropdown={setActiveDropdown}
                                                    onSelect={(id) => { setChatModelId(id); writeStorage(SVG_CHAT_MODEL_STORAGE_KEY, id); }}
                                                    showChannelBar
                                                    channelKind="chat"
                                                    logoKind="chat"
                                                    menuPlacement="auto"
                                                    buttonVariant="transparent"
                                                    className="se-model-dd"
                                                />
                                                {showChatKey ? (
                                                    <PlatformGroupPicker
                                                        platformGroup={chatGroup || PLATFORM_GROUP_AUTO}
                                                        modelId={activeChatModelId}
                                                        modelConfigId={activeChatModelId}
                                                        modelName={activeChatConfig?.modelName || activeChatModelId}
                                                        isDark={isDark}
                                                        compact
                                                        buttonVariant="bare"
                                                        menuPlacement="auto"
                                                        showModelKeyOption
                                                        persistModelSettings={false}
                                                        onGroupChange={(g) => { setChatGroup(g); writeStorage(SVG_CHAT_GROUP_STORAGE_KEY, g); }}
                                                    />
                                                ) : null}
                                            </div>
                                        </div>
                                        <div className="se-config-box">
                                            <label>目标画布尺寸</label>
                                            <NodeParamDropdown
                                                scopeId="studio-svg-editor"
                                                dropdownType="start-preset"
                                                value={activePresetId}
                                                options={presetOptions}
                                                translateLabels={false}
                                                isDark={isDark}
                                                activeDropdown={activeDropdown}
                                                setActiveDropdown={setActiveDropdown}
                                                menuPlacement="auto"
                                                menuZIndex={90}
                                                className="se-dd is-block"
                                                onSelect={(val) => {
                                                    const hit = SVG_CANVAS_PRESETS.find((p) => p.id === val);
                                                    if (hit) setScene((prev) => ({ ...prev, width: hit.width, height: hit.height }));
                                                }}
                                            />
                                        </div>
                                    </div>
                                    <textarea
                                        className="se-textarea"
                                        style={{ minHeight: 88 }}
                                        value={startPrompt}
                                        onChange={(e) => setStartPrompt(e.target.value)}
                                        placeholder="描述你想设计的海报或矢量图形，例如：一张日落沙漠音乐节海报，暖橙渐变天空、几何仙人掌剪影与粗体英文主标题 DESERT WAVES…"
                                    />
                                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                        {['沙漠日落音乐节复古海报', '极简植物系手冲咖啡菜单卡片', '瑞士现代主义滑雪场几何海报'].map((sample) => (
                                            <button key={sample} type="button" className="se-btn" onClick={() => setStartPrompt(sample)}>{sample}</button>
                                        ))}
                                    </div>
                                    <button type="button" className="se-btn is-primary" style={{ height: 42 }} disabled={!startPrompt.trim() || !activeChatConfig || busyStage.active} onClick={() => void handleRunTextToSvg()}>
                                        <Sparkles size={15} />生成可编辑分层 SVG
                                    </button>
                                </>
                            ) : (
                                <>
                                    <div style={{ display: 'flex', gap: 8 }}>
                                        <button type="button" className="se-btn" onClick={() => svgFileInputRef.current?.click()}><Upload size={14} />选择本地 .svg 文件</button>
                                        <button type="button" className="se-btn" onClick={() => setImportSvgText('')}><Eraser size={14} />清空</button>
                                    </div>
                                    <textarea
                                        className="se-textarea"
                                        style={{ minHeight: 140, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
                                        value={importSvgText}
                                        onChange={(e) => setImportSvgText(e.target.value)}
                                        placeholder="在此粘贴 <svg ...>...</svg> 源码，或点击上方上传本地 .svg 文件…"
                                    />
                                    <button type="button" className="se-btn is-primary" style={{ height: 42 }} disabled={!importSvgText.includes('<svg')} onClick={() => handleImportSvgMarkup(importSvgText)}>
                                        <Code2 size={15} />解析并导入画布
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="se-main">
                        {/* 左栏：新增元素 + PS 式拖拽图层列表 */}
                        <aside className="se-left">
                            <div className="se-panel-head">
                                <span className="se-panel-title">图层（{scene.layers.length}）</span>
                                <div style={{ display: 'flex', gap: 2 }}>
                                    <button type="button" className="se-mini-btn" disabled={!undoStack.length} onClick={handleUndo} title="撤销 (Ctrl+Z)"><Undo2 size={13} /></button>
                                    <button type="button" className="se-mini-btn" disabled={!redoStack.length} onClick={handleRedo} title="重做 (Ctrl+Shift+Z)"><Redo2 size={13} /></button>
                                    <button type="button" className="se-mini-btn" onClick={handleSaveSnapshot} title="保存当前版本快照"><BookmarkPlus size={13} /></button>
                                </div>
                            </div>

                            <div className="se-add-bar">
                                <button type="button" className="se-add-chip" onClick={() => addPrimitive('text')} title="添加实时可编辑 SVG 文字"><Type size={12} />文字</button>
                                <button type="button" className="se-add-chip" onClick={() => addPrimitive('rect')} title="添加矢量矩形"><Square size={12} />矩形</button>
                                <button type="button" className="se-add-chip" onClick={() => addPrimitive('circle')} title="添加矢量圆形"><Circle size={12} />圆形</button>
                                <button type="button" className="se-add-chip" onClick={() => { uploadTargetRef.current = 'add-image'; fileInputRef.current?.click(); }} title="添加贴图图层"><ImageIcon size={12} />贴图</button>
                                <button type="button" className="se-add-chip" onClick={() => { setStartTab('import-svg'); setShowStartSetup(true); }} title="导入或粘贴 SVG"><Plus size={12} />SVG</button>
                            </div>

                            <div className="se-layers">
                                {reversedLayers.map((layer) => {
                                    const selected = selectedId === layer.id;
                                    const isDragging = draggingLayerId === layer.id;
                                    const dropPos = dropIndicator?.targetId === layer.id ? dropIndicator.placement : null;
                                    return (
                                        <div
                                            key={layer.id}
                                            draggable={renamingId !== layer.id}
                                            className={`se-layer-row${selected ? ' is-selected' : ''}${!layer.visible ? ' is-hidden' : ''}${isDragging ? ' is-dragging' : ''}${dropPos === 'above' ? ' is-drop-above' : ''}${dropPos === 'below' ? ' is-drop-below' : ''}`}
                                            onDragStart={(e) => {
                                                setDraggingLayerId(layer.id);
                                                e.dataTransfer.effectAllowed = 'move';
                                                e.dataTransfer.setData('text/plain', layer.id);
                                            }}
                                            onDragOver={(e) => {
                                                if (!draggingLayerId || draggingLayerId === layer.id) return;
                                                e.preventDefault();
                                                const rect = e.currentTarget.getBoundingClientRect();
                                                const placement: 'above' | 'below' = e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
                                                setDropIndicator((p) => (p?.targetId === layer.id && p.placement === placement ? p : { targetId: layer.id, placement }));
                                            }}
                                            onDragLeave={() => setDropIndicator((p) => (p?.targetId === layer.id ? null : p))}
                                            onDrop={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                const srcId = draggingLayerId || e.dataTransfer.getData('text/plain');
                                                if (srcId && srcId !== layer.id) {
                                                    const rect = e.currentTarget.getBoundingClientRect();
                                                    const placement: 'above' | 'below' = e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
                                                    pushLayers((prev) => moveSvgLayerInVisualList(prev, srcId, layer.id, placement));
                                                }
                                                setDraggingLayerId(null);
                                                setDropIndicator(null);
                                            }}
                                            onDragEnd={() => { setDraggingLayerId(null); setDropIndicator(null); }}
                                            onClick={() => setSelectedId(layer.id)}
                                        >
                                            <GripVertical size={12} style={{ color: 'var(--se-muted)', opacity: 0.55, flexShrink: 0 }} />
                                            <div className="se-layer-thumb">
                                                {layer.kind === 'image' && layer.imageUrl ? <img src={layer.imageUrl} alt={layer.name} />
                                                    : layer.kind === 'text' ? <Type size={13} />
                                                        : layer.kind === 'rect' ? <Square size={13} />
                                                            : layer.kind === 'circle' ? <Circle size={13} />
                                                                : <Layers size={13} />}
                                            </div>
                                            <div className="se-layer-info">
                                                {renamingId === layer.id ? (
                                                    <input
                                                        className="se-layer-rename"
                                                        value={renameDraft}
                                                        autoFocus
                                                        onClick={(e) => e.stopPropagation()}
                                                        onChange={(e) => setRenameDraft(e.target.value)}
                                                        onBlur={() => {
                                                            const t = renameDraft.trim();
                                                            if (t) pushLayers((prev) => prev.map((l) => (l.id === layer.id ? { ...l, name: t } : l)));
                                                            setRenamingId(null);
                                                        }}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                                                            if (e.key === 'Escape') setRenamingId(null);
                                                        }}
                                                    />
                                                ) : (
                                                    <span
                                                        className="se-layer-name"
                                                        title="双击重命名"
                                                        onDoubleClick={(e) => { e.stopPropagation(); setRenamingId(layer.id); setRenameDraft(layer.name); }}
                                                    >
                                                        {layer.name}
                                                    </span>
                                                )}
                                                <span className="se-layer-sub">{SVG_LAYER_KIND_LABELS[layer.kind]} · {Math.round(layer.width)}×{Math.round(layer.height)}</span>
                                            </div>
                                            <div style={{ display: 'flex', gap: 1 }} onClick={(e) => e.stopPropagation()}>
                                                <button type="button" className="se-mini-btn" title={layer.locked ? '解锁' : '锁定'} onClick={() => pushLayers((prev) => prev.map((l) => (l.id === layer.id ? { ...l, locked: !l.locked } : l)))}>
                                                    {layer.locked ? <Lock size={12} /> : <Unlock size={12} />}
                                                </button>
                                                <button type="button" className="se-mini-btn" title={layer.visible ? '隐藏' : '显示'} onClick={() => pushLayers((prev) => prev.map((l) => (l.id === layer.id ? { ...l, visible: !l.visible } : l)))}>
                                                    {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="se-left-foot">
                                <button type="button" className="se-btn" style={{ flex: 1 }} onClick={() => setShowStartSetup(true)}>
                                    <Upload size={13} />换图 / 新建
                                </button>
                                <button type="button" className="se-btn" onClick={() => { setPickerTarget('add-image'); setPickerMode('canvas'); }} title="从画布追加贴图">
                                    <ImageIcon size={13} />+画布图
                                </button>
                            </div>
                        </aside>

                        {/* 中间主画布舞台 */}
                        <div className="se-center" onWheel={onStageWheel} onPointerMove={onStagePointerMove} onPointerUp={onStagePointerUp} onPointerLeave={onStagePointerUp}>
                            <div
                                ref={stageRef}
                                className="se-stage-wrap"
                                style={{
                                    width: scene.width,
                                    height: scene.height,
                                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                                }}
                                onPointerDown={onStagePointerDown}
                                onDoubleClick={() => {
                                    if (selectedLayer?.kind === 'text') textInputRef.current?.focus();
                                }}
                            >
                                {scene.layers.map((layer) => {
                                    if (!layer.visible) return null;
                                    const filter = buildCssFilterString(layer.filters);
                                    return (
                                        <div
                                            key={layer.id}
                                            className="se-layer-box"
                                            style={{
                                                left: layer.x,
                                                top: layer.y,
                                                width: layer.width,
                                                height: layer.height,
                                                opacity: layer.opacity,
                                                transform: layer.rotation ? `rotate(${layer.rotation}deg)` : undefined,
                                                filter: filter !== 'none' ? filter : undefined,
                                            }}
                                        >
                                            {layer.kind === 'image' && layer.imageUrl ? (
                                                <img src={layer.imageUrl} alt={layer.name} draggable={false} />
                                            ) : layer.kind === 'rect' ? (
                                                <svg viewBox={`0 0 ${layer.width} ${layer.height}`}>
                                                    <rect
                                                        x={0} y={0} width={layer.width} height={layer.height} rx={layer.rx || 0}
                                                        fill={layer.fill || '#3b82f6'}
                                                        stroke={layer.stroke && layer.stroke !== 'none' ? layer.stroke : undefined}
                                                        strokeWidth={layer.strokeWidth || 0}
                                                    />
                                                </svg>
                                            ) : layer.kind === 'circle' ? (
                                                <svg viewBox={`0 0 ${layer.width} ${layer.height}`}>
                                                    <ellipse
                                                        cx={layer.width / 2} cy={layer.height / 2}
                                                        rx={layer.width / 2} ry={layer.height / 2}
                                                        fill={layer.fill || '#10b981'}
                                                        stroke={layer.stroke && layer.stroke !== 'none' ? layer.stroke : undefined}
                                                        strokeWidth={layer.strokeWidth || 0}
                                                    />
                                                </svg>
                                            ) : layer.kind === 'text' ? (
                                                <div
                                                    style={{
                                                        width: '100%',
                                                        height: '100%',
                                                        fontFamily: layer.fontFamily,
                                                        fontSize: layer.fontSize || 48,
                                                        fontWeight: layer.fontWeight || 700,
                                                        lineHeight: layer.lineHeight || 1.2,
                                                        textAlign: layer.textAlign || 'left',
                                                        color: layer.fill || '#ffffff',
                                                        WebkitTextStroke: layer.stroke && layer.stroke !== 'none' && (layer.strokeWidth || 0) > 0
                                                            ? `${layer.strokeWidth}px ${layer.stroke}`
                                                            : undefined,
                                                        whiteSpace: 'pre-wrap',
                                                        wordBreak: 'break-word',
                                                    }}
                                                >
                                                    {layer.text}
                                                </div>
                                            ) : layer.kind === 'raw-svg' && layer.rawSvgMarkup ? (
                                                <div style={{ width: '100%', height: '100%' }} dangerouslySetInnerHTML={{ __html: layer.rawSvgMarkup }} />
                                            ) : null}
                                        </div>
                                    );
                                })}

                                {/* 选中控制框（拖拽缩放 + 顶部旋转手柄） */}
                                {selectedLayer && selectedLayer.visible && !inpaintMode ? (
                                    <div
                                        className="se-selection-box"
                                        style={{
                                            left: selectedLayer.x,
                                            top: selectedLayer.y,
                                            width: selectedLayer.width,
                                            height: selectedLayer.height,
                                            transform: selectedLayer.rotation ? `rotate(${selectedLayer.rotation}deg)` : undefined,
                                        }}
                                    >
                                        {!selectedLayer.locked ? (
                                            <>
                                                <div
                                                    className="se-rotate-handle"
                                                    title="拖动旋转图层"
                                                    onPointerDown={(e) => {
                                                        e.stopPropagation();
                                                        const rect = stageRef.current?.getBoundingClientRect();
                                                        if (!rect) return;
                                                        const cx = rect.left + ((selectedLayer.x + selectedLayer.width / 2) / scene.width) * rect.width;
                                                        const cy = rect.top + ((selectedLayer.y + selectedLayer.height / 2) / scene.height) * rect.height;
                                                        dragRef.current = {
                                                            kind: 'rotate',
                                                            id: selectedLayer.id,
                                                            cx,
                                                            cy,
                                                            startAngle: Math.atan2(e.clientY - cy, e.clientX - cx),
                                                            origRot: selectedLayer.rotation,
                                                        };
                                                    }}
                                                >
                                                    <RotateCw size={10} />
                                                </div>
                                                <div
                                                    className="se-resize-handle"
                                                    title="拖动缩放尺寸"
                                                    onPointerDown={(e) => {
                                                        e.stopPropagation();
                                                        dragRef.current = {
                                                            kind: 'resize',
                                                            id: selectedLayer.id,
                                                            startX: e.clientX,
                                                            startY: e.clientY,
                                                            origW: selectedLayer.width,
                                                            origH: selectedLayer.height,
                                                        };
                                                    }}
                                                />
                                            </>
                                        ) : null}
                                    </div>
                                ) : null}

                                {/* 洋红笔迹局部改图/消除叠加层 */}
                                {inpaintMode ? (
                                    <canvas
                                        ref={inpaintCanvasRef}
                                        className="se-inpaint-canvas"
                                        width={scene.width}
                                        height={scene.height}
                                    />
                                ) : null}
                            </div>

                            {/* 洋红涂抹指令栏 */}
                            {inpaintMode ? (
                                <div className="se-inpaint-bar" onPointerDown={(e) => e.stopPropagation()}>
                                    <Brush size={14} style={{ color: '#ff00ff', flexShrink: 0 }} />
                                    <input
                                        type="range"
                                        className="se-range"
                                        style={{ width: 64 }}
                                        min={8}
                                        max={120}
                                        value={inpaintBrushSize}
                                        title={`笔刷粗细 ${inpaintBrushSize}px`}
                                        onChange={(e) => setInpaintBrushSize(Number(e.target.value))}
                                    />
                                    <input
                                        type="text"
                                        value={inpaintInstruction}
                                        placeholder="输入修改内容（留空直接点执行 = 消除涂抹物体）"
                                        onChange={(e) => setInpaintInstruction(e.target.value)}
                                        onKeyDown={(e) => { if (e.key === 'Enter') void handleApplyInpaint(); }}
                                    />
                                    <button type="button" className="se-btn" onClick={() => setInpaintStrokes([])}>清空</button>
                                    <button type="button" className="se-btn is-primary" disabled={!inpaintStrokes.length || busyStage.active} onClick={() => void handleApplyInpaint()}>
                                        执行
                                    </button>
                                    <button type="button" className="se-mini-btn" onClick={() => { setInpaintMode(false); setInpaintStrokes([]); }}><X size={14} /></button>
                                </div>
                            ) : null}

                            {/* 底部悬浮 AI 精修与缩放条 */}
                            <div className="se-bottom-bar" onPointerDown={(e) => e.stopPropagation()}>
                                <button type="button" className="se-btn" disabled={!activeEditConfig || busyStage.active} onClick={() => void handleHarmonizeOrPolish('harmonize')} title="统一多层光影、投影与材质，非破坏叠加">
                                    <Wand2 size={13} />一键融合
                                </button>
                                <button type="button" className="se-btn" disabled={!activeEditConfig || busyStage.active} onClick={() => void handleHarmonizeOrPolish('polish')} title="整体画质润色与边缘去白边，保持文字和布局不变">
                                    <Sparkles size={13} />一键润色
                                </button>
                                <button
                                    type="button"
                                    className={`se-btn${inpaintMode ? ' is-active' : ''}`}
                                    disabled={!activeEditConfig || busyStage.active}
                                    onClick={() => { setInpaintMode((v) => !v); setInpaintStrokes([]); }}
                                    title="用洋红画笔涂抹画面，局部替换或消除物体"
                                >
                                    <Paintbrush size={13} />洋红涂抹改图
                                </button>
                                <span style={{ fontSize: 11, color: 'var(--se-muted)', padding: '0 4px' }}>{Math.round(zoom * 100)}%</span>
                                <button type="button" className="se-mini-btn" onClick={() => fitCanvas()} title="适配居中"><Maximize2 size={13} /></button>
                            </div>
                        </div>

                        {/* 右栏：属性检查器 & 版本快照 & 导出 */}
                        <aside className="se-right">
                            <div className="se-panel-head">
                                <span className="se-panel-title">{selectedLayer ? `${selectedLayer.name} · 属性` : '画布与导出'}</span>
                                {selectedLayer ? (
                                    <div style={{ display: 'flex', gap: 2 }}>
                                        <button
                                            type="button"
                                            className="se-mini-btn"
                                            title="复制图层"
                                            onClick={() => {
                                                const copy: SvgLayerNode = {
                                                    ...selectedLayer,
                                                    id: `svg-copy-${crypto.randomUUID()}`,
                                                    name: `${selectedLayer.name} 副本`,
                                                    x: selectedLayer.x + 20,
                                                    y: selectedLayer.y + 20,
                                                    locked: false,
                                                    filters: { ...selectedLayer.filters },
                                                };
                                                pushLayers((prev) => [...prev, copy]);
                                                setSelectedId(copy.id);
                                            }}
                                        >
                                            <Copy size={13} />
                                        </button>
                                        <button
                                            type="button"
                                            className="se-mini-btn"
                                            title="删除图层"
                                            onClick={() => {
                                                pushLayers((prev) => prev.filter((l) => l.id !== selectedLayer.id));
                                                setSelectedId(null);
                                            }}
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    </div>
                                ) : null}
                            </div>

                            <div className="se-inspector">
                                {selectedLayer ? (
                                    <>
                                        {/* 文字层专属属性 */}
                                        {selectedLayer.kind === 'text' ? (
                                            <div>
                                                <div className="se-sec-label"><span>实时文字内容</span></div>
                                                <textarea
                                                    ref={textInputRef}
                                                    className="se-textarea"
                                                    value={selectedLayer.text || ''}
                                                    onChange={(e) => updateSelected({ text: e.target.value })}
                                                />
                                                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                                                    <div className="se-config-box">
                                                        <label>字体</label>
                                                        <NodeParamDropdown
                                                            scopeId="studio-svg-editor"
                                                            dropdownType="prop-font"
                                                            value={selectedLayer.fontFamily || SVG_FONT_OPTIONS[0].value}
                                                            options={fontOptions}
                                                            translateLabels={false}
                                                            isDark={isDark}
                                                            activeDropdown={activeDropdown}
                                                            setActiveDropdown={setActiveDropdown}
                                                            menuPlacement="auto"
                                                            menuZIndex={90}
                                                            className="se-dd is-block"
                                                            onSelect={(v) => updateSelected({ fontFamily: v }, true)}
                                                        />
                                                    </div>
                                                    <div className="se-grid-2">
                                                        <label className="se-num-pill"><span>字号</span><input type="number" value={selectedLayer.fontSize || 48} onChange={(e) => updateSelected({ fontSize: Math.max(8, Number(e.target.value) || 48) })} /></label>
                                                        <label className="se-num-pill"><span>字重</span><input type="number" step={100} min={300} max={900} value={selectedLayer.fontWeight || 700} onChange={(e) => updateSelected({ fontWeight: Number(e.target.value) || 700 })} /></label>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                        <label className="se-color-pill">
                                                            <input type="color" value={selectedLayer.fill || '#ffffff'} onChange={(e) => updateSelected({ fill: e.target.value })} />
                                                            <span>填充</span>
                                                        </label>
                                                        <label className="se-color-pill">
                                                            <input type="color" value={selectedLayer.stroke && selectedLayer.stroke !== 'none' ? selectedLayer.stroke : '#000000'} onChange={(e) => updateSelected({ stroke: e.target.value, strokeWidth: selectedLayer.strokeWidth || 2 })} />
                                                            <span>描边</span>
                                                        </label>
                                                        <label className="se-num-pill" style={{ width: 68 }}>
                                                            <span>宽</span>
                                                            <input type="number" min={0} max={24} value={selectedLayer.strokeWidth || 0} onChange={(e) => updateSelected({ strokeWidth: Math.max(0, Number(e.target.value) || 0) })} />
                                                        </label>
                                                    </div>
                                                </div>
                                            </div>
                                        ) : null}

                                        {/* 矩形 / 圆形专属样式 */}
                                        {(selectedLayer.kind === 'rect' || selectedLayer.kind === 'circle') ? (
                                            <div>
                                                <div className="se-sec-label"><span>矢量填充与描边</span></div>
                                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                                    <label className="se-color-pill">
                                                        <input type="color" value={selectedLayer.fill || '#3b82f6'} onChange={(e) => updateSelected({ fill: e.target.value })} />
                                                        <span>填充</span>
                                                    </label>
                                                    <label className="se-color-pill">
                                                        <input type="color" value={selectedLayer.stroke && selectedLayer.stroke !== 'none' ? selectedLayer.stroke : '#ffffff'} onChange={(e) => updateSelected({ stroke: e.target.value, strokeWidth: selectedLayer.strokeWidth || 2 })} />
                                                        <span>描边</span>
                                                    </label>
                                                    <label className="se-num-pill" style={{ width: 70 }}>
                                                        <span>边宽</span>
                                                        <input type="number" min={0} max={32} value={selectedLayer.strokeWidth || 0} onChange={(e) => updateSelected({ strokeWidth: Math.max(0, Number(e.target.value) || 0) })} />
                                                    </label>
                                                </div>
                                                {selectedLayer.kind === 'rect' ? (
                                                    <div className="se-slider-row" style={{ marginTop: 10 }}>
                                                        <div className="se-slider-head"><span>圆角半径</span><strong>{selectedLayer.rx || 0}px</strong></div>
                                                        <input type="range" className="se-range" min={0} max={120} value={selectedLayer.rx || 0} onChange={(e) => updateSelected({ rx: Number(e.target.value) })} />
                                                    </div>
                                                ) : null}
                                            </div>
                                        ) : null}

                                        {/* 贴图层专属 AI 能力 */}
                                        {selectedLayer.kind === 'image' ? (
                                            <div>
                                                <div className="se-sec-label"><span>AI 图层精修</span></div>
                                                <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                                                    <input
                                                        className="se-textarea"
                                                        style={{ minHeight: 32, height: 32, padding: '4px 10px' }}
                                                        value={layerEditPrompt}
                                                        placeholder={`指令修改「${selectedLayer.name}」…`}
                                                        onChange={(e) => setLayerEditPrompt(e.target.value)}
                                                        onKeyDown={(e) => { if (e.key === 'Enter') void handleQuickEditLayer(); }}
                                                    />
                                                    <button type="button" className="se-btn is-primary" disabled={!layerEditPrompt.trim() || !activeEditConfig || busyStage.active} onClick={() => void handleQuickEditLayer()}>
                                                        <ArrowRight size={13} />
                                                    </button>
                                                </div>
                                                <button type="button" className="se-btn" style={{ width: '100%' }} disabled={!activeEditConfig || busyStage.active} onClick={() => void handleCutoutLayer()}>
                                                    <Scissors size={13} />一键透明主体抠图
                                                </button>
                                            </div>
                                        ) : null}

                                        {/* 通用位置、尺寸、旋转与透明度 */}
                                        <div>
                                            <div className="se-sec-label">
                                                <span>位置与变换</span>
                                                <div style={{ display: 'flex', gap: 2 }}>
                                                    <button type="button" className="se-mini-btn" title="置顶" onClick={() => pushLayers((p) => reorderSvgLayer(p, selectedLayer.id, 'front'))}><ArrowUpToLine size={12} /></button>
                                                    <button type="button" className="se-mini-btn" title="上移" onClick={() => pushLayers((p) => reorderSvgLayer(p, selectedLayer.id, 'forward'))}><ArrowUp size={12} /></button>
                                                    <button type="button" className="se-mini-btn" title="下移" onClick={() => pushLayers((p) => reorderSvgLayer(p, selectedLayer.id, 'backward'))}><ArrowDown size={12} /></button>
                                                    <button type="button" className="se-mini-btn" title="置底" onClick={() => pushLayers((p) => reorderSvgLayer(p, selectedLayer.id, 'back'))}><ArrowDownToLine size={12} /></button>
                                                </div>
                                            </div>
                                            <div className="se-grid-2">
                                                <label className="se-num-pill"><span>X</span><input type="number" value={Math.round(selectedLayer.x)} onChange={(e) => updateSelected({ x: Number(e.target.value) || 0 })} /></label>
                                                <label className="se-num-pill"><span>Y</span><input type="number" value={Math.round(selectedLayer.y)} onChange={(e) => updateSelected({ y: Number(e.target.value) || 0 })} /></label>
                                                <label className="se-num-pill"><span>W</span><input type="number" value={Math.round(selectedLayer.width)} onChange={(e) => updateSelected({ width: Math.max(16, Number(e.target.value) || 16) })} /></label>
                                                <label className="se-num-pill"><span>H</span><input type="number" value={Math.round(selectedLayer.height)} onChange={(e) => updateSelected({ height: Math.max(16, Number(e.target.value) || 16) })} /></label>
                                            </div>
                                            <div className="se-slider-row" style={{ marginTop: 10 }}>
                                                <div className="se-slider-head"><span>旋转</span><strong>{selectedLayer.rotation}°</strong></div>
                                                <input type="range" className="se-range" min={-180} max={180} value={selectedLayer.rotation} onChange={(e) => updateSelected({ rotation: Number(e.target.value) })} />
                                            </div>
                                            <div className="se-slider-row" style={{ marginTop: 8 }}>
                                                <div className="se-slider-head"><span>不透明度</span><strong>{Math.round(selectedLayer.opacity * 100)}%</strong></div>
                                                <input type="range" className="se-range" min={0} max={100} value={Math.round(selectedLayer.opacity * 100)} onChange={(e) => updateSelected({ opacity: Number(e.target.value) / 100 })} />
                                            </div>
                                        </div>

                                        {/* CSS 实时调色与模糊滤镜 */}
                                        <div>
                                            <div className="se-sec-label">
                                                <span>调色与滤镜</span>
                                                <button type="button" className="se-link-btn" onClick={() => updateSelected({ filters: { ...DEFAULT_SVG_FILTERS } }, true)}>
                                                    <RotateCcw size={11} />复位
                                                </button>
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                                <div className="se-slider-row">
                                                    <div className="se-slider-head"><span>亮度</span><strong>{selectedLayer.filters.brightness}%</strong></div>
                                                    <input type="range" className="se-range" min={20} max={200} value={selectedLayer.filters.brightness} onChange={(e) => updateSelected({ filters: { ...selectedLayer.filters, brightness: Number(e.target.value) } })} />
                                                </div>
                                                <div className="se-slider-row">
                                                    <div className="se-slider-head"><span>对比度</span><strong>{selectedLayer.filters.contrast}%</strong></div>
                                                    <input type="range" className="se-range" min={20} max={200} value={selectedLayer.filters.contrast} onChange={(e) => updateSelected({ filters: { ...selectedLayer.filters, contrast: Number(e.target.value) } })} />
                                                </div>
                                                <div className="se-slider-row">
                                                    <div className="se-slider-head"><span>饱和度</span><strong>{selectedLayer.filters.saturate}%</strong></div>
                                                    <input type="range" className="se-range" min={0} max={200} value={selectedLayer.filters.saturate} onChange={(e) => updateSelected({ filters: { ...selectedLayer.filters, saturate: Number(e.target.value) } })} />
                                                </div>
                                                <div className="se-slider-row">
                                                    <div className="se-slider-head"><span>模糊</span><strong>{selectedLayer.filters.blur}px</strong></div>
                                                    <input type="range" className="se-range" min={0} max={24} value={selectedLayer.filters.blur} onChange={(e) => updateSelected({ filters: { ...selectedLayer.filters, blur: Number(e.target.value) } })} />
                                                </div>
                                            </div>
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div>
                                            <div className="se-sec-label"><span>画布导出</span></div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                                <button type="button" className="se-btn is-primary" onClick={() => void handleExportSvg()}><Code2 size={14} />导出独立 .svg 源文件</button>
                                                <div className="se-grid-2">
                                                    <button type="button" className="se-btn" onClick={() => void handleExportPng(1)}><Download size={13} />PNG 1x</button>
                                                    <button type="button" className="se-btn" onClick={() => void handleExportPng(2)}><Download size={13} />PNG 2x</button>
                                                </div>
                                                <button type="button" className="se-btn" onClick={() => void handleExportPsd()}><FileCode2 size={14} />导出分层 PSD</button>
                                                <button type="button" className="se-btn" onClick={() => void handleSendToCanvas()}><Send size={14} />发送合成图到画布</button>
                                            </div>
                                        </div>

                                        {scene.versions.length ? (
                                            <div>
                                                <div className="se-sec-label"><span>版本快照（点击回滚）</span></div>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                                    {[...scene.versions].reverse().map((v) => (
                                                        <button
                                                            key={v.id}
                                                            type="button"
                                                            className="se-btn"
                                                            style={{ justifyContent: 'space-between' }}
                                                            onClick={() => {
                                                                pushLayers(() => v.layers.map((l) => ({ ...l, filters: { ...l.filters } })));
                                                                setNotice(`已恢复版本快照 ${v.label}。`);
                                                            }}
                                                        >
                                                            <strong>{v.label}</strong>
                                                            <span style={{ color: 'var(--se-muted)', fontSize: 11 }}>{v.note}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : null}
                                    </>
                                )}
                            </div>
                        </aside>
                    </div>
                )}

                <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void handleLocalImageFile(f); }} />
                <input
                    ref={svgFileInputRef}
                    type="file"
                    accept=".svg,image/svg+xml"
                    hidden
                    onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void f.text().then((text) => setImportSvgText(text));
                    }}
                />

                {busyStage.active ? (
                    <div className="se-overlay">
                        <div style={{ width: 'min(380px, 92%)', padding: 22, borderRadius: 18, background: 'var(--se-panel)', border: '1px solid var(--se-line)', display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'center' }}>
                            <Loader2 size={24} className="se-spin" style={{ margin: '0 auto' }} />
                            <strong style={{ fontSize: 13 }}>{busyStage.text}</strong>
                            <button type="button" className="se-btn" style={{ alignSelf: 'center' }} onClick={() => { abortRef.current?.abort(); setBusyStage({ active: false, text: '', progress: 0 }); }}>取消</button>
                        </div>
                    </div>
                ) : null}

                {pickerMode ? (
                    <div className="se-overlay" onClick={() => setPickerMode(null)}>
                        <div className="se-modal" onClick={(e) => e.stopPropagation()}>
                            <div className="se-modal-head">
                                <span>{pickerMode === 'canvas' ? '从当前画布选择图片' : '从生成历史选择图片'}</span>
                                <div style={{ display: 'flex', gap: 6 }}>
                                    <button type="button" className="se-btn" onClick={() => setPickerMode(pickerMode === 'canvas' ? 'history' : 'canvas')}>
                                        切换到{pickerMode === 'canvas' ? '历史记录' : '画布图片'}
                                    </button>
                                    <button type="button" className="se-mini-btn" onClick={() => setPickerMode(null)}><X size={15} /></button>
                                </div>
                            </div>
                            <div className="se-modal-body">
                                {pickerAssets.length ? (
                                    <div className="se-asset-grid">
                                        {pickerAssets.slice(0, 60).map((asset) => {
                                            const h = pickerMode === 'history' ? historyRecords.find((item) => item.id === asset.id) : undefined;
                                            return (
                                                <button key={asset.id} type="button" className="se-asset-card" onClick={() => void handlePickMotionAsset(asset)}>
                                                    {h ? <StudioGenerationMedia entry={studioHistoryImageEntry(h)} /> : <img src={asset.thumbnail || ''} alt={asset.name} />}
                                                    <span>{asset.name || '未命名图片'}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p style={{ textAlign: 'center', color: 'var(--se-muted)', margin: '24px 0' }}>暂无可选图片。</p>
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
