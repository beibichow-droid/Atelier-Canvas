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
    AlignCenterHorizontal,
    AlignCenterVertical,
    ArrowDown,
    ArrowDownToLine,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    ArrowUpToLine,
    Combine,
    Download,
    Eye,
    EyeOff,
    FileCode2,
    FolderPlus,
    GripVertical,
    History,
    Image as ImageIcon,
    KeyRound,
    Layers,
    Loader2,
    Lock,
    Maximize2,
    Plus,
    Redo2,
    RotateCcw,
    Scissors,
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
import { isFlowWebModel } from '../../config/flowWebModels';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { resolveLayerSplitAuth } from '../../services/layerSplitApi';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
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
import { clampNb3LayerCount, NB3_TOOL_RESOLUTIONS, normalizeNb3ToolResolution, type Nb3ToolResolution } from '../../utils/nanoBanana3ToolsFal';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import {
    appendLayerVersion,
    applyLayerFeatherToCanvas,
    blobToDataUrl,
    canvasToBlob,
    compositeExtractScene,
    exportExtractScenePsd,
    extractTightLayerFromBlob,
    loadHtmlImage,
    mergeExtractLayers,
    moveExtractLayerInVisualList,
    reorderExtractLayer,
    switchLayerVersion,
} from './imageExtractEngine';
import {
    runImageExtractLayerEdit,
    runImageExtractLayerUpscale,
    runImageExtractSlice,
    saveExtractBlobsAsHistoryItems,
} from './imageExtractService';
import {
    DEFAULT_EXTRACT_CAMERA,
    EXTRACT_EDIT_GROUP_STORAGE_KEY,
    EXTRACT_EDIT_MODEL_STORAGE_KEY,
    EXTRACT_LAYER_KIND_LABELS,
    EXTRACT_NB3_LAYERS_STORAGE_KEY,
    EXTRACT_NB3_RES_STORAGE_KEY,
    EXTRACT_SPLIT_CHANNEL_STORAGE_KEY,
    EXTRACT_SPLIT_CHANNELS,
    type ExtractCamera,
    type ExtractExportSpec,
    type ExtractLayer,
    type ExtractSceneSnapshot,
} from './imageExtractTypes';
import './imageExtract.css';

const MAX_UNDO_STEPS = 40;

function readStorage(key: string, fallback = ''): string {
    try {
        return localStorage.getItem(key) || fallback;
    } catch {
        return fallback;
    }
}

function writeStorage(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        /* ignore */
    }
}

function errorText(error: unknown): string {
    return sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
}

function FeatheredLayerImage({ url, feather, alt }: { url: string; feather: number; alt: string }) {
    const [displayUrl, setDisplayUrl] = useState(url);
    useEffect(() => {
        if (feather <= 0.5) {
            setDisplayUrl(url);
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const img = await loadHtmlImage(url);
                const canvas = await applyLayerFeatherToCanvas(img, img.naturalWidth || img.width || 1, img.naturalHeight || img.height || 1, feather);
                const blob = await canvasToBlob(canvas, 'image/png');
                const next = await blobToDataUrl(blob);
                if (!cancelled) setDisplayUrl(next);
            } catch {
                if (!cancelled) setDisplayUrl(url);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [url, feather]);
    return <img src={displayUrl} alt={alt} draggable={false} />;
}

export default function ImageExtractWorkspace({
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

    // 拆层渠道与参数
    const [splitChannel, setSplitChannel] = useState<LayerSplitChannel>(() => {
        const stored = readStorage(EXTRACT_SPLIT_CHANNEL_STORAGE_KEY, 'nb3');
        return normalizeLayerSplitChannel(stored || 'nb3');
    });
    const [keyChoices, setKeyChoices] = useState<Record<string, string>>(readLayerSplitKeyChoices);
    const [nb3LayerCount, setNb3LayerCount] = useState<number>(() => clampNb3LayerCount(readStorage(EXTRACT_NB3_LAYERS_STORAGE_KEY, '4')));
    const [nb3Resolution, setNb3Resolution] = useState<Nb3ToolResolution>(() => normalizeNb3ToolResolution(readStorage(EXTRACT_NB3_RES_STORAGE_KEY, '2K')));
    const [startPrompt, setStartPrompt] = useState('');
    /** 待拆解原图：先上传/选图预览，选好渠道和参数后再手动点击「开始 3D 拆解」 */
    const [stagedSource, setStagedSource] = useState<{ url: string; name: string; width: number; height: number } | null>(null);
    const [showStartSetup, setShowStartSetup] = useState(false);

    // 单层 AI 编辑/超分模型（支持 Flow 渠道 + 全部画布生图模型）
    const imageModels = useMemo(() => {
        const fromProps = apiConfigs.filter((item) => item.type === 'Image' && item.enabled !== false);
        const base = fromProps.length ? fromProps : apiConfigManager.getConfigsByType('Image').filter((item) => item.enabled !== false);
        return conversationMediaModels(base, 'image');
    }, [apiConfigs, modelRevision]);

    const [editModelId, setEditModelId] = useState<string>(() => readStorage(EXTRACT_EDIT_MODEL_STORAGE_KEY));
    const [editGroup, setEditGroup] = useState<string>(() => readStorage(EXTRACT_EDIT_GROUP_STORAGE_KEY, PLATFORM_GROUP_AUTO));
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);

    const activeEditModelId = useMemo(() => {
        if (imageModels.some((m) => m.id === editModelId)) return editModelId;
        const flowNb3 = imageModels.find((m) => m.id === 'flow-web:image-3');
        return flowNb3?.id || imageModels[0]?.id || '';
    }, [imageModels, editModelId]);
    const activeEditConfig = useMemo(() => imageModels.find((m) => m.id === activeEditModelId), [imageModels, activeEditModelId]);
    const globalBase = apiConfigManager.getGlobalBaseUrl();
    const showEditKeyPicker = Boolean(
        activeEditConfig && !isFlowWebModel(activeEditConfig.id) && shouldShowGatewayKeyPicker(activeEditConfig, globalBase),
    );

    // 拆层渠道 Key 列表
    const splitAuth = useMemo(() => resolveLayerSplitAuth(splitChannel), [splitChannel, modelRevision]);
    const splitKeyScope = useMemo(() => layerSplitKeyScope(splitChannel, splitAuth.baseUrl), [splitChannel, splitAuth.baseUrl]);
    const splitKeys = useMemo(
        () => listLayerSplitKeys(splitChannel, splitAuth.baseUrl, splitAuth.apiKey),
        [splitChannel, splitAuth.baseUrl, splitAuth.apiKey, modelRevision],
    );
    const activeSplitKey = keyChoices[splitKeyScope] || LAYER_SPLIT_DEFAULT_KEY;

    // 场景状态 + Undo / Redo 栈
    const [scene, setScene] = useState<ExtractSceneSnapshot>({
        canvasWidth: 1024,
        canvasHeight: 1024,
        sourceUrl: '',
        sourceName: '',
        layers: [],
        groups: [],
    });
    const [undoStack, setUndoStack] = useState<ExtractSceneSnapshot[]>([]);
    const [redoStack, setRedoStack] = useState<ExtractSceneSnapshot[]>([]);
    const [initialLayers, setInitialLayers] = useState<ExtractLayer[]>([]);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [renameDraft, setRenameDraft] = useState('');
    const [draggingLayerId, setDraggingLayerId] = useState<string | null>(null);
    const [dropIndicator, setDropIndicator] = useState<{ targetId: string; placement: 'above' | 'below' } | null>(null);

    // 相机状态
    const [camera, setCamera] = useState<ExtractCamera>(DEFAULT_EXTRACT_CAMERA);
    const [isPanning, setIsPanning] = useState(false);

    // 属性栏指令
    const [layerPrompt, setLayerPrompt] = useState('');
    const [layerPromptMode, setLayerPromptMode] = useState<'edit' | 'reslice'>('edit');
    const [slicing, setSlicing] = useState<{ active: boolean; stage: string; progress: number }>({
        active: false,
        stage: '',
        progress: 0,
    });
    const [notice, setNotice] = useState('');
    const [pickerMode, setPickerMode] = useState<'canvas' | 'history' | null>(null);
    const [pickerTarget, setPickerTarget] = useState<'source' | 'add-layer' | 'replace-layer'>('source');
    const [olderHistory, setOlderHistory] = useState<HistoryItem[]>([]);
    const [exportOpen, setExportOpen] = useState(false);
    const [exportSpecs, setExportSpecs] = useState<ExtractExportSpec[]>([
        { id: 'spec-1', scale: 1, format: 'png' },
    ]);
    const [exportBusy, setExportBusy] = useState(false);

    const abortRef = useRef<AbortController | null>(null);
    const uploadInputRef = useRef<HTMLInputElement>(null);
    const uploadTargetRef = useRef<'source' | 'add-layer' | 'replace-layer'>('source');
    const dragStateRef = useRef<
        | null
        | { kind: 'camera'; startX: number; startY: number; startYaw: number; startPitch: number; startPanX: number; startPanY: number; rotate: boolean }
        | { kind: 'move-layer'; layerId: string; startX: number; startY: number; origX: number; origY: number }
        | { kind: 'scale-layer'; layerId: string; startX: number; startScale: number }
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

    const pushScene = useCallback((updater: (prev: ExtractSceneSnapshot) => ExtractSceneSnapshot, recordUndo = true) => {
        setScene((prev) => {
            const next = updater(prev);
            if (next === prev) return prev;
            if (recordUndo) {
                setUndoStack((stack) => [...stack.slice(-(MAX_UNDO_STEPS - 1)), prev]);
                setRedoStack([]);
            }
            return next;
        });
    }, []);

    const handleUndo = useCallback(() => {
        setUndoStack((stack) => {
            if (!stack.length) return stack;
            const previous = stack[stack.length - 1];
            setScene((current) => {
                setRedoStack((redo) => [...redo.slice(-(MAX_UNDO_STEPS - 1)), current]);
                return previous;
            });
            return stack.slice(0, -1);
        });
    }, []);

    const handleRedo = useCallback(() => {
        setRedoStack((stack) => {
            if (!stack.length) return stack;
            const next = stack[stack.length - 1];
            setScene((current) => {
                setUndoStack((undo) => [...undo.slice(-(MAX_UNDO_STEPS - 1)), current]);
                return next;
            });
            return stack.slice(0, -1);
        });
    }, []);

    const fitCamera = useCallback(() => {
        setCamera((prev) => ({
            ...prev,
            zoom: 0.72,
            panX: 0,
            panY: 0,
            yaw: prev.mode === 'explode' ? 38 : 0,
            pitch: prev.mode === 'explode' ? -8 : 0,
        }));
    }, []);

    const primarySelectedLayer = useMemo(() => {
        if (!selectedIds.length) return null;
        return scene.layers.find((l) => l.id === selectedIds[selectedIds.length - 1]) || null;
    }, [scene.layers, selectedIds]);

    const selectedLayers = useMemo(() => {
        const set = new Set(selectedIds);
        return scene.layers.filter((l) => set.has(l.id));
    }, [scene.layers, selectedIds]);

    // 快捷键：Ctrl+Z / Ctrl+Shift+Z / 0 适配视角 / Delete 删除图层
    useEffect(() => {
        if (!host) return;
        const onKeyDown = (event: KeyboardEvent) => {
            const tag = (event.target as HTMLElement | null)?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
                event.preventDefault();
                if (event.shiftKey) handleRedo();
                else handleUndo();
            } else if (event.key === '0') {
                event.preventDefault();
                fitCamera();
            } else if ((event.key === 'Delete' || event.key === 'Backspace') && selectedIds.length) {
                event.preventDefault();
                const delSet = new Set(selectedIds);
                pushScene((prev) => ({ ...prev, layers: prev.layers.filter((l) => !delSet.has(l.id)) }));
                setSelectedIds([]);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [host, handleUndo, handleRedo, fitCamera, selectedIds, pushScene]);

    const runSliceFromImage = useCallback(async (imageUrl: string, imageName: string) => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setNotice('');
        setSlicing({ active: true, stage: '正在准备拆层任务…', progress: 5 });
        try {
            const result = await runImageExtractSlice({
                imageUrl,
                imageName,
                channel: splitChannel,
                keyChoice: activeSplitKey,
                nb3LayerCount,
                nb3Resolution,
                prompt: startPrompt,
                signal: controller.signal,
                onStatus: (stage, progress) => setSlicing({ active: true, stage, progress }),
            });
            setUndoStack([]);
            setRedoStack([]);
            setScene({
                canvasWidth: result.canvasWidth,
                canvasHeight: result.canvasHeight,
                sourceUrl: result.preparedSourceUrl,
                sourceName: imageName || '未命名图片',
                layers: result.layers,
                groups: [],
            });
            if (result.historyItem) {
                const item = result.historyItem;
                setHistory((prev) => [item, ...prev.filter((h) => h.id !== item.id)]);
            }
            setInitialLayers(result.layers);
            setSelectedIds(result.layers.length ? [result.layers[result.layers.length - 1].id] : []);
            setCamera({ ...DEFAULT_EXTRACT_CAMERA });
            setShowStartSetup(false);
            setNotice(`拆解完成，共得到 ${result.layers.length} 个独立图层。`);
        } catch (error) {
            if (!controller.signal.aborted) {
                setNotice(errorText(error));
            }
        } finally {
            setSlicing({ active: false, stage: '', progress: 0 });
        }
    }, [splitChannel, activeSplitKey, nb3LayerCount, nb3Resolution, startPrompt, setHistory]);

    const addExternalImageAsLayer = useCallback(async (url: string, name: string) => {
        try {
            const resp = await fetch(url);
            const blob = await resp.blob();
            const tight = await extractTightLayerFromBlob(blob, scene.canvasWidth, scene.canvasHeight, { isBackground: false });
            const versionId = `v-${crypto.randomUUID()}`;
            const newLayer: ExtractLayer = {
                id: `layer-${crypto.randomUUID()}`,
                name: name.replace(/\.[^/.]+$/, '') || `导入图层 ${scene.layers.length + 1}`,
                kind: 'custom',
                x: Math.round((scene.canvasWidth - tight.width) / 2),
                y: Math.round((scene.canvasHeight - tight.height) / 2),
                width: tight.width,
                height: tight.height,
                naturalWidth: tight.naturalWidth,
                naturalHeight: tight.naturalHeight,
                scale: 1,
                opacity: 1,
                feather: 0,
                visible: true,
                locked: false,
                hasAlpha: tight.hasAlpha,
                url: tight.url,
                versions: [{
                    id: versionId,
                    label: 'v1',
                    url: tight.url,
                    width: tight.naturalWidth,
                    height: tight.naturalHeight,
                    hasAlpha: tight.hasAlpha,
                    createdAt: Date.now(),
                    note: '外部导入',
                }],
                activeVersionId: versionId,
            };
            pushScene((prev) => ({ ...prev, layers: [...prev.layers, newLayer] }));
            setSelectedIds([newLayer.id]);
            setNotice(`已添加图层「${newLayer.name}」。`);
        } catch (error) {
            setNotice(errorText(error));
        }
    }, [scene.canvasWidth, scene.canvasHeight, scene.layers.length, pushScene]);

    const replaceSelectedLayerImage = useCallback(async (url: string, name: string) => {
        if (!primarySelectedLayer) return;
        try {
            const resp = await fetch(url);
            const blob = await resp.blob();
            const tight = await extractTightLayerFromBlob(blob, scene.canvasWidth, scene.canvasHeight, {
                isBackground: primarySelectedLayer.kind === 'background',
            });
            pushScene((prev) => ({
                ...prev,
                layers: prev.layers.map((item) => item.id === primarySelectedLayer.id
                    ? appendLayerVersion(item, {
                        url: tight.url,
                        width: tight.naturalWidth,
                        height: tight.naturalHeight,
                        hasAlpha: tight.hasAlpha,
                        note: `替换图片（${name || '本地'}）`,
                    })
                    : item),
            }));
            setNotice(`已替换「${primarySelectedLayer.name}」的图像并记录新版本。`);
        } catch (error) {
            setNotice(errorText(error));
        }
    }, [primarySelectedLayer, scene.canvasWidth, scene.canvasHeight, pushScene]);

    const stageSourceImage = useCallback(async (url: string, name: string) => {
        try {
            const img = await loadHtmlImage(url);
            setStagedSource({
                url,
                name: name || '待拆解图片',
                width: img.naturalWidth || img.width || 0,
                height: img.naturalHeight || img.height || 0,
            });
            setShowStartSetup(true);
            setNotice('图片已就绪，选择好拆层渠道与参数后点击「开始 3D 拆解」。');
        } catch (error) {
            setNotice(errorText(error));
        }
    }, []);

    const handlePickedFile = useCallback(async (file?: File) => {
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            setNotice('请选择图片文件。');
            return;
        }
        const dataUrl = await blobToDataUrl(file);
        const target = uploadTargetRef.current;
        if (target === 'source') await stageSourceImage(dataUrl, file.name);
        else if (target === 'add-layer') await addExternalImageAsLayer(dataUrl, file.name);
        else await replaceSelectedLayerImage(dataUrl, file.name);
    }, [stageSourceImage, addExternalImageAsLayer, replaceSelectedLayerImage]);

    const handlePickMotionAsset = useCallback(async (asset: MotionAsset) => {
        setPickerMode(null);
        try {
            const file = await readMotionAssetFile(asset);
            const dataUrl = await blobToDataUrl(file);
            if (pickerTarget === 'source') await stageSourceImage(dataUrl, asset.name || '画布图片');
            else if (pickerTarget === 'add-layer') await addExternalImageAsLayer(dataUrl, asset.name || '图层');
            else await replaceSelectedLayerImage(dataUrl, asset.name || '替换图');
        } catch (error) {
            setNotice(errorText(error));
        }
    }, [pickerTarget, stageSourceImage, addExternalImageAsLayer, replaceSelectedLayerImage]);

    // 再拆分当前选中图层（支持自定义拆层要求，直接发送到顶部所选 Flow / Fal / Soon 拆层渠道）
    const handleSubSliceLayer = useCallback(async (customPrompt?: string) => {
        if (!primarySelectedLayer || slicing.active) return;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        const trimmedPrompt = (customPrompt ?? '').trim();
        setSlicing({ active: true, stage: `正在通过当前拆层渠道二次拆分「${primarySelectedLayer.name}」…`, progress: 12 });
        try {
            const result = await runImageExtractSlice({
                imageUrl: primarySelectedLayer.url,
                imageName: primarySelectedLayer.name,
                channel: splitChannel,
                keyChoice: activeSplitKey,
                nb3LayerCount: 3,
                nb3Resolution,
                prompt: trimmedPrompt || undefined,
                subSliceParent: primarySelectedLayer,
                signal: controller.signal,
                onStatus: (stage, progress) => setSlicing({ active: true, stage, progress }),
            });
            pushScene((prev) => {
                const idx = prev.layers.findIndex((l) => l.id === primarySelectedLayer.id);
                if (idx < 0) return prev;
                const nextLayers = [...prev.layers];
                nextLayers.splice(idx, 1, ...result.layers);
                return { ...prev, layers: nextLayers };
            });
            if (result.historyItem) {
                const item = result.historyItem;
                setHistory((prev) => [item, ...prev.filter((h) => h.id !== item.id)]);
            }
            setSelectedIds(result.layers.map((l) => l.id));
            setNotice(`已将「${primarySelectedLayer.name}」拆分为 ${result.layers.length} 个子图层。`);
        } catch (error) {
            if (!controller.signal.aborted) setNotice(errorText(error));
        } finally {
            setSlicing({ active: false, stage: '', progress: 0 });
        }
    }, [primarySelectedLayer, slicing.active, splitChannel, activeSplitKey, nb3Resolution, pushScene, setHistory]);

    // 合并选中图层
    const handleMergeSelected = useCallback(async () => {
        if (selectedLayers.length < 2) {
            setNotice('按住 Ctrl/Shift 选择至少 2 个图层后即可合并。');
            return;
        }
        try {
            const merged = await mergeExtractLayers(selectedLayers, scene.canvasWidth, scene.canvasHeight);
            const versionId = `v-${crypto.randomUUID()}`;
            const mergedLayer: ExtractLayer = {
                id: `layer-${crypto.randomUUID()}`,
                name: `合并图层（${selectedLayers.length}层）`,
                kind: 'custom',
                x: merged.x,
                y: merged.y,
                width: merged.width,
                height: merged.height,
                naturalWidth: merged.naturalWidth,
                naturalHeight: merged.naturalHeight,
                scale: 1,
                opacity: 1,
                feather: 0,
                visible: true,
                locked: false,
                hasAlpha: merged.hasAlpha,
                url: merged.url,
                versions: [{
                    id: versionId,
                    label: 'v1',
                    url: merged.url,
                    width: merged.naturalWidth,
                    height: merged.naturalHeight,
                    hasAlpha: merged.hasAlpha,
                    createdAt: Date.now(),
                    note: '合并生成',
                }],
                activeVersionId: versionId,
            };
            const selectedSet = new Set(selectedIds);
            pushScene((prev) => {
                const topIndex = prev.layers.reduce((acc, item, idx) => (selectedSet.has(item.id) ? idx : acc), 0);
                const remaining = prev.layers.filter((l) => !selectedSet.has(l.id));
                remaining.splice(Math.min(remaining.length, topIndex), 0, mergedLayer);
                return { ...prev, layers: remaining };
            });
            setSelectedIds([mergedLayer.id]);
            setNotice(`已合并 ${selectedLayers.length} 个图层。`);
        } catch (error) {
            setNotice(errorText(error));
        }
    }, [selectedLayers, selectedIds, scene.canvasWidth, scene.canvasHeight, pushScene]);

    // 单层 AI 指令改图（支持 Flow 渠道及画布全生图模型）
    const handleAiEditLayer = useCallback(async () => {
        const prompt = layerPrompt.trim();
        if (!primarySelectedLayer || !prompt || !activeEditConfig) return;
        const targetId = primarySelectedLayer.id;
        setLayerPrompt('');
        setScene((prev) => ({
            ...prev,
            layers: prev.layers.map((l) => (l.id === targetId ? { ...l, pendingLabel: 'AI 改图中…' } : l)),
        }));
        try {
            const edited = await runImageExtractLayerEdit({
                layer: primarySelectedLayer,
                userPrompt: prompt,
                imageConfig: activeEditConfig,
                platformGroup: editGroup,
                runEditImage,
            });
            pushScene((prev) => ({
                ...prev,
                layers: prev.layers.map((l) => (l.id === targetId
                    ? appendLayerVersion(l, { ...edited, note: `AI 改图：${prompt.slice(0, 18)}` })
                    : l)),
            }));
            setNotice(`图层「${primarySelectedLayer.name}」AI 改图完成，已保留旧版本。`);
        } catch (error) {
            setScene((prev) => ({
                ...prev,
                layers: prev.layers.map((l) => (l.id === targetId ? { ...l, pendingLabel: undefined } : l)),
            }));
            setNotice(errorText(error));
        }
    }, [layerPrompt, primarySelectedLayer, activeEditConfig, editGroup, runEditImage, pushScene]);

    // 单层 AI 高清放大
    const handleAiUpscaleLayer = useCallback(async () => {
        if (!primarySelectedLayer || !activeEditConfig) return;
        const targetId = primarySelectedLayer.id;
        setScene((prev) => ({
            ...prev,
            layers: prev.layers.map((l) => (l.id === targetId ? { ...l, pendingLabel: 'AI 超分中…' } : l)),
        }));
        try {
            const upscaled = await runImageExtractLayerUpscale({
                layer: primarySelectedLayer,
                imageConfig: activeEditConfig,
                platformGroup: editGroup,
                runEditImage,
            });
            pushScene((prev) => ({
                ...prev,
                layers: prev.layers.map((l) => (l.id === targetId
                    ? appendLayerVersion(l, { ...upscaled, note: 'AI 高清放大' })
                    : l)),
            }));
            setNotice(`图层「${primarySelectedLayer.name}」高清放大完成。`);
        } catch (error) {
            setScene((prev) => ({
                ...prev,
                layers: prev.layers.map((l) => (l.id === targetId ? { ...l, pendingLabel: undefined } : l)),
            }));
            setNotice(errorText(error));
        }
    }, [primarySelectedLayer, activeEditConfig, editGroup, runEditImage, pushScene]);

    // 导出单层 PNG / 发单层到画布
    const handleDownloadSingleLayer = useCallback(async (layer: ExtractLayer) => {
        try {
            const img = await loadHtmlImage(layer.url);
            const canvas = await applyLayerFeatherToCanvas(img, layer.naturalWidth, layer.naturalHeight, layer.feather);
            const blob = await canvasToBlob(canvas, 'image/png');
            const res = await downloadBlobToUserFolder(blob, `3D拆层-${layer.name}-${Date.now()}.png`, 'image');
            setNotice(res.ok ? res.hint : res.error || '下载未完成');
        } catch (error) {
            setNotice(errorText(error));
        }
    }, []);

    const handleSendSingleLayerToCanvas = useCallback(async (layer: ExtractLayer) => {
        try {
            const img = await loadHtmlImage(layer.url);
            const canvas = await applyLayerFeatherToCanvas(img, layer.naturalWidth, layer.naturalHeight, layer.feather);
            const blob = await canvasToBlob(canvas, 'image/png');
            const items = await saveExtractBlobsAsHistoryItems({
                blobs: [blob],
                names: [layer.name],
                modelName: `3D 图层拆解 · ${EXTRACT_SPLIT_CHANNELS.find((c) => c.id === splitChannel)?.label || splitChannel}`,
            });
            setHistory((prev) => [...items, ...prev]);
            if (onSendToCanvas) {
                await onSendToCanvas(items);
                setNotice(`已将图层「${layer.name}」发送到画布。`);
            } else {
                setNotice(`已将图层「${layer.name}」保存到历史记录。`);
            }
        } catch (error) {
            setNotice(errorText(error));
        }
    }, [splitChannel, setHistory, onSendToCanvas]);

    // 一键发送全部可见图层到画布
    const handleSendAllLayersToCanvas = useCallback(async () => {
        const visible = scene.layers.filter((l) => l.visible);
        if (!visible.length) return;
        setExportBusy(true);
        try {
            const blobs: Blob[] = [];
            const names: string[] = [];
            for (const layer of visible) {
                const img = await loadHtmlImage(layer.url);
                const canvas = await applyLayerFeatherToCanvas(img, layer.naturalWidth, layer.naturalHeight, layer.feather);
                blobs.push(await canvasToBlob(canvas, 'image/png'));
                names.push(layer.name);
            }
            const items = await saveExtractBlobsAsHistoryItems({
                blobs,
                names,
                modelName: `3D 图层拆解 · ${EXTRACT_SPLIT_CHANNELS.find((c) => c.id === splitChannel)?.label || splitChannel}`,
            });
            setHistory((prev) => [...items, ...prev]);
            if (onSendToCanvas) {
                await onSendToCanvas(items);
                setNotice(`已将全部 ${items.length} 个可见图层发送到画布。`);
            } else {
                setNotice(`已将 ${items.length} 个图层保存到历史记录。`);
            }
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setExportBusy(false);
        }
    }, [scene.layers, splitChannel, setHistory, onSendToCanvas]);

    // 导出分层 PSD
    const handleExportPsd = useCallback(async () => {
        if (!scene.layers.length) return;
        setExportBusy(true);
        try {
            const psdBlob = await exportExtractScenePsd(scene.layers, scene.canvasWidth, scene.canvasHeight);
            const base = (scene.sourceName || '3D拆层').replace(/\.[^/.]+$/, '');
            const res = await downloadBlobToUserFolder(psdBlob, `${base}-分层-${Date.now()}.psd`, 'image');
            setNotice(res.ok ? res.hint : res.error || 'PSD 导出未完成');
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setExportBusy(false);
        }
    }, [scene.layers, scene.canvasWidth, scene.canvasHeight, scene.sourceName]);

    // 导出合成图（支持多组规格 1x–4x PNG/JPG，下载或发到画布）
    const handleExportFlattened = useCallback(async (dest: 'download' | 'canvas') => {
        if (!scene.layers.length || !exportSpecs.length) return;
        setExportBusy(true);
        try {
            const blobs: Blob[] = [];
            const names: string[] = [];
            const base = (scene.sourceName || '3D拆层合成').replace(/\.[^/.]+$/, '');
            for (const spec of exportSpecs) {
                const blob = await compositeExtractScene({
                    layers: scene.layers,
                    canvasWidth: scene.canvasWidth,
                    canvasHeight: scene.canvasHeight,
                    scale: spec.scale,
                    format: spec.format,
                    bgColor: camera.bgColor,
                });
                blobs.push(blob);
                names.push(`${base}_${spec.scale}x`);
                if (dest === 'download') {
                    await downloadBlobToUserFolder(blob, `${base}_${spec.scale}x.${spec.format}`, 'image');
                }
            }
            if (dest === 'canvas') {
                const items = await saveExtractBlobsAsHistoryItems({
                    blobs,
                    names,
                    modelName: '3D 图层拆解 · 合成图',
                });
                setHistory((prev) => [...items, ...prev]);
                if (onSendToCanvas) await onSendToCanvas(items);
                setNotice(`已将 ${items.length} 张合成图发送到画布。`);
            } else {
                setNotice(`已导出 ${blobs.length} 份合成图到本地下载目录。`);
            }
            setExportOpen(false);
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setExportBusy(false);
        }
    }, [scene, exportSpecs, camera.bgColor, setHistory, onSendToCanvas]);

    // 视口指针交互（旋转 3D / 平移 / 移动图层 / 缩放图层）
    const onViewportPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 && event.button !== 1) return;
        const rotate = camera.mode === 'explode' && !event.shiftKey && event.button === 0;
        dragStateRef.current = {
            kind: 'camera',
            startX: event.clientX,
            startY: event.clientY,
            startYaw: camera.yaw,
            startPitch: camera.pitch,
            startPanX: camera.panX,
            startPanY: camera.panY,
            rotate,
        };
        setIsPanning(true);
    };

    const onLayerPointerDown = (event: ReactPointerEvent<HTMLDivElement>, layer: ExtractLayer) => {
        event.stopPropagation();
        if (event.ctrlKey || event.metaKey || event.shiftKey) {
            setSelectedIds((prev) => (prev.includes(layer.id) ? prev.filter((id) => id !== layer.id) : [...prev, layer.id]));
            return;
        }
        setSelectedIds([layer.id]);
        if (layer.locked) return;
        dragStateRef.current = {
            kind: 'move-layer',
            layerId: layer.id,
            startX: event.clientX,
            startY: event.clientY,
            origX: layer.x,
            origY: layer.y,
        };
    };

    const onResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>, layer: ExtractLayer) => {
        event.stopPropagation();
        if (layer.locked) return;
        dragStateRef.current = {
            kind: 'scale-layer',
            layerId: layer.id,
            startX: event.clientX,
            startScale: layer.scale,
        };
    };

    const onViewportPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const drag = dragStateRef.current;
        if (!drag) return;
        if (drag.kind === 'camera') {
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            if (drag.rotate) {
                setCamera((prev) => ({
                    ...prev,
                    yaw: Math.max(-80, Math.min(80, drag.startYaw + dx * 0.28)),
                    pitch: Math.max(-55, Math.min(55, drag.startPitch - dy * 0.22)),
                }));
            } else {
                setCamera((prev) => ({ ...prev, panX: drag.startPanX + dx, panY: drag.startPanY + dy }));
            }
        } else if (drag.kind === 'move-layer') {
            const dx = (event.clientX - drag.startX) / Math.max(0.2, camera.zoom);
            const dy = (event.clientY - drag.startY) / Math.max(0.2, camera.zoom);
            setScene((prev) => ({
                ...prev,
                layers: prev.layers.map((item) => (item.id === drag.layerId
                    ? { ...item, x: Math.round(drag.origX + dx), y: Math.round(drag.origY + dy) }
                    : item)),
            }));
        } else if (drag.kind === 'scale-layer') {
            const dx = event.clientX - drag.startX;
            const nextScale = Math.max(0.25, Math.min(2.2, Number((drag.startScale + dx / 220).toFixed(2))));
            setScene((prev) => ({
                ...prev,
                layers: prev.layers.map((item) => (item.id === drag.layerId ? { ...item, scale: nextScale } : item)),
            }));
        }
    };

    const onViewportPointerUp = () => {
        dragStateRef.current = null;
        setIsPanning(false);
    };

    const onViewportWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
        event.preventDefault();
        const factor = event.deltaY < 0 ? 1.08 : 0.92;
        setCamera((prev) => ({ ...prev, zoom: Math.max(0.2, Math.min(2.6, Number((prev.zoom * factor).toFixed(3)))) }));
    };

    const updateSelectedLayer = (patch: Partial<ExtractLayer>, recordUndo = false) => {
        if (!primarySelectedLayer) return;
        pushScene((prev) => ({
            ...prev,
            layers: prev.layers.map((l) => (l.id === primarySelectedLayer.id ? { ...l, ...patch } : l)),
        }), recordUndo);
    };

    const hasScene = scene.layers.length > 0;
    const showingStartView = !hasScene || showStartSetup;
    const channelMeta = EXTRACT_SPLIT_CHANNELS.find((c) => c.id === splitChannel);
    const reversedLayers = useMemo(() => [...scene.layers].reverse(), [scene.layers]);
    const navSlot = typeof document !== 'undefined' ? document.getElementById('studio-tools-nav-slot') : null;

    const channelOptions = useMemo<NodeParamOption[]>(
        () => EXTRACT_SPLIT_CHANNELS.map((item) => ({ value: item.id, label: `${item.label}（${item.badge}）` })),
        [],
    );
    const keyOptions = useMemo<NodeParamOption[]>(
        () => splitKeys.map((opt) => ({ value: opt.value, label: opt.label })),
        [splitKeys],
    );
    const nb3CountOptions = useMemo<NodeParamOption[]>(
        () => [3, 4, 5, 6].map((n) => ({ value: String(n), label: `${n} 层` })),
        [],
    );
    const nb3ResOptions = useMemo<NodeParamOption[]>(
        () => NB3_TOOL_RESOLUTIONS.map((r) => ({ value: r, label: r })),
        [],
    );
    const exportFormatOptions = useMemo<NodeParamOption[]>(
        () => [
            { value: 'png', label: 'PNG（保留透明）' },
            { value: 'jpg', label: 'JPG（带画布底色）' },
        ],
        [],
    );

    if (!host) return null;

    const topControls = (
        <div className={`ie-nav-bar${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            <div className="ie-header-left">
                <button type="button" className="ie-icon-btn" onClick={onBack} title="返回工具列表">
                    <ArrowLeft size={14} />工具列表
                </button>
                {scene.sourceName ? <span className="ie-subtitle-chip" title={scene.sourceName}>{scene.sourceName}</span> : null}
            </div>

            <div className="ie-header-center">
                <div className="ie-control-pill" title={channelMeta?.hint}>
                    <span className="ie-control-label">拆层</span>
                    <NodeParamDropdown
                        scopeId="studio-image-extract"
                        dropdownType="nav-split-channel"
                        value={splitChannel}
                        options={channelOptions}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        disabled={slicing.active}
                        ariaLabel="拆层渠道"
                        menuPlacement="below"
                        menuZIndex={90}
                        className="ie-param-dd"
                        onSelect={(val) => {
                            const next = normalizeLayerSplitChannel(val);
                            setSplitChannel(next);
                            writeStorage(EXTRACT_SPLIT_CHANNEL_STORAGE_KEY, next);
                        }}
                    />
                </div>

                {splitChannel !== 'flow' && splitKeys.length > 1 ? (
                    <div className="ie-control-pill" title="选择当前拆层渠道的 API Key">
                        <KeyRound size={12} />
                        <NodeParamDropdown
                            scopeId="studio-image-extract"
                            dropdownType="nav-split-key"
                            value={activeSplitKey}
                            options={keyOptions}
                            translateLabels={false}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            disabled={slicing.active}
                            ariaLabel="拆层 Key"
                            menuPlacement="below"
                            menuZIndex={90}
                            className="ie-param-dd"
                            onSelect={(val) => {
                                writeLayerSplitKeyChoice(splitKeyScope, val);
                                setKeyChoices((prev) => ({ ...prev, [splitKeyScope]: val }));
                            }}
                        />
                    </div>
                ) : null}

                {splitChannel === 'nb3' ? (
                    <div className="ie-control-pill">
                        <span className="ie-control-label">层数</span>
                        <NodeParamDropdown
                            scopeId="studio-image-extract"
                            dropdownType="nav-nb3-count"
                            value={String(nb3LayerCount)}
                            options={nb3CountOptions}
                            translateLabels={false}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            disabled={slicing.active}
                            ariaLabel="拆分层数"
                            menuPlacement="below"
                            menuZIndex={90}
                            className="ie-param-dd"
                            onSelect={(val) => {
                                const n = clampNb3LayerCount(val);
                                setNb3LayerCount(n);
                                writeStorage(EXTRACT_NB3_LAYERS_STORAGE_KEY, String(n));
                            }}
                        />
                        <span className="ie-control-label">清晰度</span>
                        <NodeParamDropdown
                            scopeId="studio-image-extract"
                            dropdownType="nav-nb3-res"
                            value={nb3Resolution}
                            options={nb3ResOptions}
                            translateLabels={false}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            disabled={slicing.active}
                            ariaLabel="拆分清晰度"
                            menuPlacement="below"
                            menuZIndex={90}
                            className="ie-param-dd"
                            onSelect={(val) => {
                                const r = normalizeNb3ToolResolution(val);
                                setNb3Resolution(r);
                                writeStorage(EXTRACT_NB3_RES_STORAGE_KEY, r);
                            }}
                        />
                    </div>
                ) : null}

                <div className="ie-control-pill" title="单层指令改图与 AI 高清放大所使用的模型（支持 Flow 渠道与全部画布模型）">
                    <span className="ie-control-label">改图/超分</span>
                    <ChatModelDropdown
                        scopeId="studio-image-extract"
                        dropdownType="extract-image"
                        value={activeEditModelId}
                        models={imageModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(id) => {
                            setEditModelId(id);
                            writeStorage(EXTRACT_EDIT_MODEL_STORAGE_KEY, id);
                        }}
                        showChannelBar
                        channelKind="gen"
                        logoKind="image"
                        menuPlacement="below"
                        buttonVariant="transparent"
                        buttonTitle="选择单层 AI 改图与超分模型"
                        className="ie-model-dd"
                    />
                    {showEditKeyPicker ? (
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
                            onGroupChange={(group) => {
                                setEditGroup(group);
                                writeStorage(EXTRACT_EDIT_GROUP_STORAGE_KEY, group);
                            }}
                        />
                    ) : null}
                </div>
            </div>

            <div className="ie-header-right">
                {hasScene ? (
                    <>
                        <button
                            type="button"
                            className="ie-icon-btn"
                            disabled={slicing.active}
                            onClick={() => setShowStartSetup((prev) => !prev)}
                        >
                            <Upload size={14} />{showStartSetup ? '返回图层' : '换图重拆'}
                        </button>
                        <button type="button" className="ie-icon-btn" disabled={exportBusy} onClick={() => void handleExportPsd()}>
                            <FileCode2 size={14} />导出 PSD
                        </button>
                        <button type="button" className="ie-icon-btn is-primary" disabled={exportBusy} onClick={() => void handleSendAllLayersToCanvas()}>
                            <Send size={14} />全部发画布
                        </button>
                        <button
                            type="button"
                            className="ie-icon-btn"
                            title="清空当前拆层并重新开始"
                            onClick={() => {
                                setScene({ canvasWidth: 1024, canvasHeight: 1024, sourceUrl: '', sourceName: '', layers: [], groups: [] });
                                setStagedSource(null);
                                setShowStartSetup(false);
                                setSelectedIds([]);
                                setUndoStack([]);
                                setRedoStack([]);
                            }}
                        >
                            <RotateCcw size={14} />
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
            className={`ie-workspace${isDark ? '' : ' is-light'}`}
            style={vars as CSSProperties}
            aria-label="3D 图层拆解"
            onContextMenu={(e) => e.preventDefault()}
            onDragOver={(event) => { event.preventDefault(); event.stopPropagation(); }}
            onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                const file = event.dataTransfer.files?.[0];
                if (file) {
                    uploadTargetRef.current = showingStartView ? 'source' : 'add-layer';
                    void handlePickedFile(file);
                }
            }}
        >
            {!navSlot ? <header className="ie-header">{topControls}</header> : null}

            {notice ? (
                <div className="ie-notice-bar" role="status">
                    <span>{notice}</span>
                    <button type="button" className="ie-mini-btn" onClick={() => setNotice('')} aria-label="关闭提示">
                        <X size={13} />
                    </button>
                </div>
            ) : null}

            <div className={`ie-body${!showingStartView ? ' has-scene' : ''}`}>
                {showingStartView ? (
                    <div className="ie-viewport is-start">
                        <div className="ie-start-card">
                            <div className="ie-start-head">
                                <div>
                                    <h2>3D 图层拆解</h2>
                                    <p>
                                        先上传或选择图片预览，自由切换 <strong>Fal（Nano Banana 3 / Seedream 5.5）</strong> 或 <strong>Soon（Seedream 5.5）</strong> 等拆层渠道与参数，确认后再点击开始拆解。
                                    </p>
                                </div>
                                {hasScene ? (
                                    <button type="button" className="ie-icon-btn" onClick={() => setShowStartSetup(false)}>
                                        返回当前图层
                                    </button>
                                ) : null}
                            </div>

                            {stagedSource ? (
                                <div className="ie-staged-preview">
                                    <div className="ie-staged-thumb">
                                        <img src={stagedSource.url} alt={stagedSource.name} />
                                    </div>
                                    <div className="ie-staged-info">
                                        <span className="ie-staged-name" title={stagedSource.name}>{stagedSource.name}</span>
                                        <span className="ie-staged-meta">
                                            {stagedSource.width && stagedSource.height ? `${stagedSource.width} × ${stagedSource.height}` : '已加载图片'} · 就绪待拆解
                                        </span>
                                        <div className="ie-staged-actions">
                                            <button type="button" className="ie-icon-btn" onClick={() => { setPickerTarget('source'); setPickerMode('canvas'); }}>
                                                <ImageIcon size={13} />换画布图
                                            </button>
                                            <button type="button" className="ie-icon-btn" onClick={() => { setPickerTarget('source'); setPickerMode('history'); }}>
                                                <History size={13} />换历史图
                                            </button>
                                            <button type="button" className="ie-icon-btn" onClick={() => { uploadTargetRef.current = 'source'; uploadInputRef.current?.click(); }}>
                                                <Upload size={13} />换本地图
                                            </button>
                                            <button type="button" className="ie-icon-btn" onClick={() => setStagedSource(null)} title="移除当前待拆图片">
                                                <Trash2 size={13} />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="ie-dropzone">
                                    <div className="ie-dropzone-text">拖拽图片到此处，或通过下方任意方式选图（选图后不会自动发送）</div>
                                    <div className="ie-start-actions">
                                        <button type="button" className="ie-start-btn" onClick={() => { setPickerTarget('source'); setPickerMode('canvas'); }}>
                                            <ImageIcon size={15} />从画布选图
                                        </button>
                                        <button type="button" className="ie-start-btn" onClick={() => { setPickerTarget('source'); setPickerMode('history'); }}>
                                            <History size={15} />从历史选图
                                        </button>
                                        <button type="button" className="ie-start-btn" onClick={() => { uploadTargetRef.current = 'source'; uploadInputRef.current?.click(); }}>
                                            <Upload size={15} />上传本地图片
                                        </button>
                                    </div>
                                </div>
                            )}

                            <div className="ie-start-config-grid">
                                <div className="ie-config-field">
                                    <label>拆层渠道与模型</label>
                                    <NodeParamDropdown
                                        scopeId="studio-image-extract"
                                        dropdownType="start-split-channel"
                                        value={splitChannel}
                                        options={channelOptions}
                                        translateLabels={false}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        disabled={slicing.active}
                                        ariaLabel="拆层渠道与模型"
                                        menuPlacement="auto"
                                        menuZIndex={90}
                                        className="ie-param-dd is-block"
                                        onSelect={(val) => {
                                            const next = normalizeLayerSplitChannel(val);
                                            setSplitChannel(next);
                                            writeStorage(EXTRACT_SPLIT_CHANNEL_STORAGE_KEY, next);
                                        }}
                                    />
                                </div>

                                {splitChannel !== 'flow' && splitKeys.length > 1 ? (
                                    <div className="ie-config-field">
                                        <label>渠道 Key / 分组</label>
                                        <NodeParamDropdown
                                            scopeId="studio-image-extract"
                                            dropdownType="start-split-key"
                                            value={activeSplitKey}
                                            options={keyOptions}
                                            translateLabels={false}
                                            isDark={isDark}
                                            activeDropdown={activeDropdown}
                                            setActiveDropdown={setActiveDropdown}
                                            disabled={slicing.active}
                                            ariaLabel="渠道 Key 分组"
                                            menuPlacement="auto"
                                            menuZIndex={90}
                                            className="ie-param-dd is-block"
                                            onSelect={(val) => {
                                                writeLayerSplitKeyChoice(splitKeyScope, val);
                                                setKeyChoices((prev) => ({ ...prev, [splitKeyScope]: val }));
                                            }}
                                        />
                                    </div>
                                ) : null}

                                {splitChannel === 'nb3' ? (
                                    <div className="ie-config-field">
                                        <label>拆分层数与清晰度</label>
                                        <div style={{ display: 'flex', gap: 8 }}>
                                            <NodeParamDropdown
                                                scopeId="studio-image-extract"
                                                dropdownType="start-nb3-count"
                                                value={String(nb3LayerCount)}
                                                options={nb3CountOptions}
                                                translateLabels={false}
                                                isDark={isDark}
                                                activeDropdown={activeDropdown}
                                                setActiveDropdown={setActiveDropdown}
                                                disabled={slicing.active}
                                                ariaLabel="拆分层数"
                                                menuPlacement="auto"
                                                menuZIndex={90}
                                                className="ie-param-dd"
                                                onSelect={(val) => {
                                                    const n = clampNb3LayerCount(val);
                                                    setNb3LayerCount(n);
                                                    writeStorage(EXTRACT_NB3_LAYERS_STORAGE_KEY, String(n));
                                                }}
                                            />
                                            <NodeParamDropdown
                                                scopeId="studio-image-extract"
                                                dropdownType="start-nb3-res"
                                                value={nb3Resolution}
                                                options={nb3ResOptions}
                                                translateLabels={false}
                                                isDark={isDark}
                                                activeDropdown={activeDropdown}
                                                setActiveDropdown={setActiveDropdown}
                                                disabled={slicing.active}
                                                ariaLabel="拆分清晰度"
                                                menuPlacement="auto"
                                                menuZIndex={90}
                                                className="ie-param-dd"
                                                onSelect={(val) => {
                                                    const r = normalizeNb3ToolResolution(val);
                                                    setNb3Resolution(r);
                                                    writeStorage(EXTRACT_NB3_RES_STORAGE_KEY, r);
                                                }}
                                            />
                                        </div>
                                    </div>
                                ) : null}
                            </div>

                            <input
                                className="ie-start-prompt"
                                value={startPrompt}
                                onChange={(e) => setStartPrompt(e.target.value)}
                                placeholder="可选：补充希望重点拆出的元素或拆层要求（留空则全自动拆解）"
                            />

                            <div className="ie-channel-hint">
                                <strong>{channelMeta?.label}</strong>：{channelMeta?.hint}。拆解完成后，单层指令改图与 AI 放大支持使用 <strong>Flow 渠道</strong> 及全部画布模型。
                            </div>

                            <button
                                type="button"
                                className="ie-start-submit"
                                disabled={!stagedSource || slicing.active}
                                onClick={() => {
                                    if (stagedSource) void runSliceFromImage(stagedSource.url, stagedSource.name);
                                }}
                            >
                                <Sparkles size={15} />
                                {stagedSource ? '开始 3D 拆解' : '请先上传或选择一张图片'}
                            </button>
                        </div>
                    </div>
                ) : (
                    <>
                        {/* 左侧浮层：图层列表 + 属性检查器 + 导出 */}
                        <aside className="ie-sidebar">
                            <div className="ie-panel-head">
                                <span className="ie-panel-title">图层（{scene.layers.length}）</span>
                                <div className="ie-toolbar-icons">
                                    <button type="button" className="ie-mini-btn" disabled={!undoStack.length} onClick={handleUndo} title="撤销 (Ctrl+Z)"><Undo2 size={13} /></button>
                                    <button type="button" className="ie-mini-btn" disabled={!redoStack.length} onClick={handleRedo} title="重做 (Ctrl+Shift+Z)"><Redo2 size={13} /></button>
                                    <button
                                        type="button"
                                        className="ie-mini-btn"
                                        title="添加图片层"
                                        onClick={() => {
                                            uploadTargetRef.current = 'add-layer';
                                            uploadInputRef.current?.click();
                                        }}
                                    >
                                        <Plus size={14} />
                                    </button>
                                    <button type="button" className="ie-mini-btn" disabled={!primarySelectedLayer || slicing.active} onClick={() => void handleSubSliceLayer()} title="再次拆分当前图层"><Scissors size={13} /></button>
                                    <button type="button" className="ie-mini-btn" disabled={selectedLayers.length < 2} onClick={() => void handleMergeSelected()} title="合并选中的多个图层（Ctrl 多选）"><Combine size={13} /></button>
                                    <button
                                        type="button"
                                        className="ie-mini-btn"
                                        title="全部复位到初始位置"
                                        disabled={!initialLayers.length}
                                        onClick={() => pushScene((prev) => ({ ...prev, layers: initialLayers }))}
                                    >
                                        <RotateCcw size={13} />
                                    </button>
                                    <button
                                        type="button"
                                        className="ie-mini-btn"
                                        disabled={!selectedIds.length}
                                        title="删除选中图层"
                                        onClick={() => {
                                            const del = new Set(selectedIds);
                                            pushScene((prev) => ({ ...prev, layers: prev.layers.filter((l) => !del.has(l.id)) }));
                                            setSelectedIds([]);
                                        }}
                                    >
                                        <Trash2 size={13} />
                                    </button>
                                </div>
                            </div>

                            <div className="ie-layers-list">
                                {reversedLayers.map((layer) => {
                                    const selected = selectedIds.includes(layer.id);
                                    const isDragging = draggingLayerId === layer.id;
                                    const dropPos = dropIndicator?.targetId === layer.id ? dropIndicator.placement : null;
                                    return (
                                        <div
                                            key={layer.id}
                                            draggable={renamingId !== layer.id}
                                            className={`ie-layer-row${selected ? ' is-selected' : ''}${!layer.visible ? ' is-hidden' : ''}${isDragging ? ' is-dragging' : ''}${dropPos === 'above' ? ' is-drop-above' : ''}${dropPos === 'below' ? ' is-drop-below' : ''}`}
                                            onDragStart={(e) => {
                                                setDraggingLayerId(layer.id);
                                                e.dataTransfer.effectAllowed = 'move';
                                                e.dataTransfer.setData('text/plain', layer.id);
                                            }}
                                            onDragOver={(e) => {
                                                if (!draggingLayerId || draggingLayerId === layer.id) return;
                                                e.preventDefault();
                                                e.dataTransfer.dropEffect = 'move';
                                                const rect = e.currentTarget.getBoundingClientRect();
                                                const placement: 'above' | 'below' = e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
                                                setDropIndicator((prev) => (prev?.targetId === layer.id && prev.placement === placement ? prev : { targetId: layer.id, placement }));
                                            }}
                                            onDragLeave={() => {
                                                setDropIndicator((prev) => (prev?.targetId === layer.id ? null : prev));
                                            }}
                                            onDrop={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                const sourceId = draggingLayerId || e.dataTransfer.getData('text/plain');
                                                if (sourceId && sourceId !== layer.id) {
                                                    const rect = e.currentTarget.getBoundingClientRect();
                                                    const placement: 'above' | 'below' = e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
                                                    pushScene((prev) => ({
                                                        ...prev,
                                                        layers: moveExtractLayerInVisualList(prev.layers, sourceId, layer.id, placement),
                                                    }));
                                                }
                                                setDraggingLayerId(null);
                                                setDropIndicator(null);
                                            }}
                                            onDragEnd={() => {
                                                setDraggingLayerId(null);
                                                setDropIndicator(null);
                                            }}
                                            onClick={(event) => {
                                                if (event.ctrlKey || event.metaKey || event.shiftKey) {
                                                    setSelectedIds((prev) => (prev.includes(layer.id) ? prev.filter((id) => id !== layer.id) : [...prev, layer.id]));
                                                } else {
                                                    setSelectedIds([layer.id]);
                                                }
                                            }}
                                        >
                                            <span className="ie-layer-grip" title="上下拖拽调整图层层级">
                                                <GripVertical size={12} />
                                            </span>
                                            <div className="ie-layer-thumb">
                                                <img src={layer.url} alt={layer.name} />
                                            </div>
                                            <div className="ie-layer-meta">
                                                <div className="ie-layer-name-row">
                                                    {renamingId === layer.id ? (
                                                        <input
                                                            className="ie-layer-rename-input"
                                                            value={renameDraft}
                                                            autoFocus
                                                            onClick={(e) => e.stopPropagation()}
                                                            onChange={(e) => setRenameDraft(e.target.value)}
                                                            onBlur={() => {
                                                                const trimmed = renameDraft.trim();
                                                                if (trimmed) {
                                                                    pushScene((prev) => ({
                                                                        ...prev,
                                                                        layers: prev.layers.map((l) => (l.id === layer.id ? { ...l, name: trimmed } : l)),
                                                                    }));
                                                                }
                                                                setRenamingId(null);
                                                            }}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                                                                if (e.key === 'Escape') setRenamingId(null);
                                                            }}
                                                        />
                                                    ) : (
                                                        <span
                                                            className="ie-layer-name"
                                                            title="双击重命名"
                                                            onDoubleClick={(e) => {
                                                                e.stopPropagation();
                                                                setRenamingId(layer.id);
                                                                setRenameDraft(layer.name);
                                                            }}
                                                        >
                                                            {layer.name}
                                                        </span>
                                                    )}
                                                    {layer.versions.length > 1 ? (
                                                        <div onClick={(e) => e.stopPropagation()}>
                                                            <NodeParamDropdown
                                                                scopeId="studio-image-extract"
                                                                dropdownType={`layer-ver-${layer.id}`}
                                                                value={layer.activeVersionId}
                                                                options={layer.versions.map((v) => ({ value: v.id, label: `${v.label} · ${v.note}` }))}
                                                                translateLabels={false}
                                                                isDark={isDark}
                                                                activeDropdown={activeDropdown}
                                                                setActiveDropdown={setActiveDropdown}
                                                                ariaLabel="切换图层历史版本"
                                                                menuPlacement="auto"
                                                                menuZIndex={90}
                                                                className="ie-param-dd is-tiny"
                                                                onSelect={(vid) => {
                                                                    pushScene((prev) => ({
                                                                        ...prev,
                                                                        layers: prev.layers.map((l) => (l.id === layer.id ? switchLayerVersion(l, vid) : l)),
                                                                    }));
                                                                }}
                                                            />
                                                        </div>
                                                    ) : null}
                                                </div>
                                                <div className="ie-layer-dims">
                                                    <span>{Math.round(layer.width)}×{Math.round(layer.height)}</span>
                                                    <span>· {EXTRACT_LAYER_KIND_LABELS[layer.kind]}</span>
                                                </div>
                                            </div>
                                            <div className="ie-layer-actions" onClick={(e) => e.stopPropagation()}>
                                                <button type="button" className="ie-mini-btn" title="下载透明 PNG" onClick={() => void handleDownloadSingleLayer(layer)}><Download size={12} /></button>
                                                <button type="button" className="ie-mini-btn" title="发送该层到画布" onClick={() => void handleSendSingleLayerToCanvas(layer)}><Send size={12} /></button>
                                                <button
                                                    type="button"
                                                    className="ie-mini-btn"
                                                    title={layer.locked ? '解锁图层' : '锁定图层'}
                                                    onClick={() => pushScene((prev) => ({
                                                        ...prev,
                                                        layers: prev.layers.map((l) => (l.id === layer.id ? { ...l, locked: !l.locked } : l)),
                                                    }))}
                                                >
                                                    {layer.locked ? <Lock size={12} /> : <Unlock size={12} />}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="ie-mini-btn"
                                                    title={layer.visible ? '隐藏图层' : '显示图层'}
                                                    onClick={() => pushScene((prev) => ({
                                                        ...prev,
                                                        layers: prev.layers.map((l) => (l.id === layer.id ? { ...l, visible: !l.visible } : l)),
                                                    }))}
                                                >
                                                    {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {/* 中部属性检查器 */}
                            <div className="ie-inspector">
                                {primarySelectedLayer ? (
                                    <>
                                        <div>
                                            <div className="ie-sec-label">
                                                <span>{primarySelectedLayer.name} · 图层媒体</span>
                                                <button
                                                    type="button"
                                                    className="ie-reset-link"
                                                    onClick={() => {
                                                        setPickerTarget('replace-layer');
                                                        setPickerMode('canvas');
                                                    }}
                                                >
                                                    <FolderPlus size={11} />画布选图替换
                                                </button>
                                            </div>
                                            <button
                                                type="button"
                                                className="ie-replace-btn"
                                                disabled={Boolean(primarySelectedLayer.pendingLabel)}
                                                onClick={() => {
                                                    uploadTargetRef.current = 'replace-layer';
                                                    uploadInputRef.current?.click();
                                                }}
                                            >
                                                <Upload size={13} />替换图片
                                            </button>
                                            <div className="ie-layer-mode-tabs">
                                                <button
                                                    type="button"
                                                    className={`ie-layer-mode-tab${layerPromptMode === 'edit' ? ' is-active' : ''}`}
                                                    onClick={() => setLayerPromptMode('edit')}
                                                >
                                                    AI 改图
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`ie-layer-mode-tab${layerPromptMode === 'reslice' ? ' is-active' : ''}`}
                                                    onClick={() => setLayerPromptMode('reslice')}
                                                    title="将当前选中图层连同要求发送到顶部所选拆层渠道（如 Flow）继续二次拆层"
                                                >
                                                    继续拆层 · {splitChannel === 'flow' ? 'Flow' : splitChannel === 'nb3' ? 'Fal' : '拆层'}
                                                </button>
                                            </div>
                                            <div className="ie-prompt-box">
                                                <textarea
                                                    value={layerPrompt}
                                                    disabled={layerPromptMode === 'edit'
                                                        ? (Boolean(primarySelectedLayer.pendingLabel) || !activeEditConfig)
                                                        : (slicing.active || Boolean(primarySelectedLayer.pendingLabel))}
                                                    placeholder={layerPromptMode === 'edit'
                                                        ? `输入指令修改「${primarySelectedLayer.name}」…`
                                                        : `写下对「${primarySelectedLayer.name}」的拆层要求（留空则自动继续拆）…`}
                                                    onChange={(e) => setLayerPrompt(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter' && !e.shiftKey) {
                                                            e.preventDefault();
                                                            if (layerPromptMode === 'reslice') {
                                                                const p = layerPrompt;
                                                                setLayerPrompt('');
                                                                void handleSubSliceLayer(p);
                                                            } else {
                                                                void handleAiEditLayer();
                                                            }
                                                        }
                                                    }}
                                                />
                                                <button
                                                    type="button"
                                                    className="ie-prompt-send"
                                                    disabled={layerPromptMode === 'edit'
                                                        ? (!layerPrompt.trim() || Boolean(primarySelectedLayer.pendingLabel) || !activeEditConfig)
                                                        : (slicing.active || Boolean(primarySelectedLayer.pendingLabel))}
                                                    onClick={() => {
                                                        if (layerPromptMode === 'reslice') {
                                                            const p = layerPrompt;
                                                            setLayerPrompt('');
                                                            void handleSubSliceLayer(p);
                                                        } else {
                                                            void handleAiEditLayer();
                                                        }
                                                    }}
                                                    title={layerPromptMode === 'edit' ? '执行 AI 改图' : '发送到当前拆层渠道（Flow / Fal / Soon）二次拆图'}
                                                >
                                                    {(primarySelectedLayer.pendingLabel || (layerPromptMode === 'reslice' && slicing.active))
                                                        ? <Loader2 size={13} className="ie-spin" />
                                                        : <ArrowRight size={13} />}
                                                </button>
                                            </div>
                                        </div>

                                        <div>
                                            <div className="ie-sec-label"><span>排列与对齐</span></div>
                                            <div className="ie-arrange-row">
                                                <div className="ie-arrange-group">
                                                    <button type="button" className="ie-mini-btn" title="置于顶层" onClick={() => pushScene((prev) => ({ ...prev, layers: reorderExtractLayer(prev.layers, primarySelectedLayer.id, 'front') }))}><ArrowUpToLine size={13} /></button>
                                                    <button type="button" className="ie-mini-btn" title="上移一层" onClick={() => pushScene((prev) => ({ ...prev, layers: reorderExtractLayer(prev.layers, primarySelectedLayer.id, 'forward') }))}><ArrowUp size={13} /></button>
                                                    <button type="button" className="ie-mini-btn" title="下移一层" onClick={() => pushScene((prev) => ({ ...prev, layers: reorderExtractLayer(prev.layers, primarySelectedLayer.id, 'backward') }))}><ArrowDown size={13} /></button>
                                                    <button type="button" className="ie-mini-btn" title="置于底层" onClick={() => pushScene((prev) => ({ ...prev, layers: reorderExtractLayer(prev.layers, primarySelectedLayer.id, 'back') }))}><ArrowDownToLine size={13} /></button>
                                                </div>
                                                <div className="ie-arrange-group">
                                                    <button
                                                        type="button"
                                                        className="ie-mini-btn"
                                                        title="水平居中"
                                                        onClick={() => updateSelectedLayer({ x: Math.round((scene.canvasWidth - primarySelectedLayer.width) / 2) }, true)}
                                                    >
                                                        <AlignCenterHorizontal size={13} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="ie-mini-btn"
                                                        title="垂直居中"
                                                        onClick={() => updateSelectedLayer({ y: Math.round((scene.canvasHeight - primarySelectedLayer.height) / 2) }, true)}
                                                    >
                                                        <AlignCenterVertical size={13} />
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        <div>
                                            <div className="ie-sec-label">
                                                <span>位置与变换</span>
                                                <button
                                                    type="button"
                                                    className="ie-reset-link"
                                                    onClick={() => {
                                                        const init = initialLayers.find((l) => l.id === primarySelectedLayer.id);
                                                        updateSelectedLayer({
                                                            x: init ? init.x : 0,
                                                            y: init ? init.y : 0,
                                                            scale: 1,
                                                            opacity: 1,
                                                            feather: 0,
                                                        }, true);
                                                    }}
                                                >
                                                    <RotateCcw size={11} />复位
                                                </button>
                                            </div>
                                            <div className="ie-xy-grid">
                                                <label className="ie-num-field">
                                                    <span>X</span>
                                                    <input
                                                        type="number"
                                                        value={Math.round(primarySelectedLayer.x)}
                                                        onChange={(e) => updateSelectedLayer({ x: Number(e.target.value) || 0 })}
                                                    />
                                                </label>
                                                <label className="ie-num-field">
                                                    <span>Y</span>
                                                    <input
                                                        type="number"
                                                        value={Math.round(primarySelectedLayer.y)}
                                                        onChange={(e) => updateSelectedLayer({ y: Number(e.target.value) || 0 })}
                                                    />
                                                </label>
                                            </div>
                                        </div>

                                        <div className="ie-slider-row">
                                            <div className="ie-slider-head">
                                                <span>缩放</span>
                                                <strong>{Math.round(primarySelectedLayer.scale * 100)}%</strong>
                                            </div>
                                            <input
                                                type="range"
                                                className="ie-range"
                                                min={25}
                                                max={220}
                                                step={1}
                                                value={Math.round(primarySelectedLayer.scale * 100)}
                                                onChange={(e) => updateSelectedLayer({ scale: Number(e.target.value) / 100 })}
                                            />
                                        </div>

                                        <div className="ie-slider-row">
                                            <div className="ie-slider-head">
                                                <span>不透明度</span>
                                                <strong>{Math.round(primarySelectedLayer.opacity * 100)}%</strong>
                                            </div>
                                            <input
                                                type="range"
                                                className="ie-range"
                                                min={0}
                                                max={100}
                                                step={1}
                                                value={Math.round(primarySelectedLayer.opacity * 100)}
                                                onChange={(e) => updateSelectedLayer({ opacity: Number(e.target.value) / 100 })}
                                            />
                                        </div>

                                        <div className="ie-slider-row">
                                            <div className="ie-slider-head">
                                                <span>边缘羽化</span>
                                                <strong>{primarySelectedLayer.feather}px</strong>
                                            </div>
                                            <input
                                                type="range"
                                                className="ie-range"
                                                min={0}
                                                max={40}
                                                step={1}
                                                value={primarySelectedLayer.feather}
                                                onChange={(e) => updateSelectedLayer({ feather: Number(e.target.value) })}
                                            />
                                        </div>

                                        <button
                                            type="button"
                                            className="ie-upscale-btn"
                                            disabled={Boolean(primarySelectedLayer.pendingLabel) || !activeEditConfig}
                                            onClick={() => void handleAiUpscaleLayer()}
                                        >
                                            {primarySelectedLayer.pendingLabel ? <Loader2 size={13} className="ie-spin" /> : <Sparkles size={13} />}
                                            AI 高清放大此图层
                                        </button>
                                    </>
                                ) : (
                                    <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)', textAlign: 'center', marginTop: 24 }}>
                                        在上方列表或画布中点击图层进行编辑
                                    </div>
                                )}
                            </div>

                            {/* 底部画布色 + 导出按钮 */}
                            <div className="ie-sidebar-foot">
                                <div className="ie-color-row">
                                    <span>画布底色</span>
                                    <label className="ie-color-chip">
                                        <input
                                            type="color"
                                            value={camera.bgColor}
                                            onChange={(e) => setCamera((prev) => ({ ...prev, bgColor: e.target.value }))}
                                        />
                                        <span>{camera.bgColor.toUpperCase()}</span>
                                    </label>
                                </div>
                                <button type="button" className="ie-export-main-btn" onClick={() => setExportOpen(true)}>
                                    <Download size={15} />导出图层与合成图
                                </button>
                            </div>
                        </aside>

                        {/* 主 3D / 2D 交互视口 */}
                        <div
                            className={`ie-viewport${isPanning ? ' is-panning' : ''}`}
                            style={{ backgroundColor: camera.bgColor }}
                            onPointerDown={onViewportPointerDown}
                            onPointerMove={onViewportPointerMove}
                            onPointerUp={onViewportPointerUp}
                            onPointerLeave={onViewportPointerUp}
                            onWheel={onViewportWheel}
                        >
                            <div className="ie-stage-perspective">
                                <div
                                    className="ie-stage-3d"
                                    style={{
                                        width: scene.canvasWidth,
                                        height: scene.canvasHeight,
                                        transform: camera.mode === 'explode'
                                            ? `translate3d(${camera.panX}px, ${camera.panY}px, 0) scale(${camera.zoom}) rotateX(${camera.pitch}deg) rotateY(${camera.yaw}deg)`
                                            : `translate3d(${camera.panX}px, ${camera.panY}px, 0) scale(${camera.zoom})`,
                                    }}
                                >
                                    <div className="ie-stage-plate" />
                                    {scene.layers.map((layer, index) => {
                                        if (!layer.visible) return null;
                                        const isSelected = selectedIds.includes(layer.id);
                                        const zOffset = camera.mode === 'explode' ? index * camera.depth : 0;
                                        return (
                                            <div
                                                key={layer.id}
                                                className={`ie-layer-plane${isSelected ? ' is-selected' : ''}${layer.locked ? ' is-locked' : ''}`}
                                                style={{
                                                    left: layer.x,
                                                    top: layer.y,
                                                    width: layer.width,
                                                    height: layer.height,
                                                    opacity: layer.opacity,
                                                    transform: `translateZ(${zOffset}px) scale(${layer.scale})`,
                                                }}
                                                onPointerDown={(e) => onLayerPointerDown(e, layer)}
                                            >
                                                <FeatheredLayerImage url={layer.url} feather={layer.feather} alt={layer.name} />
                                                {layer.pendingLabel ? (
                                                    <div className="ie-layer-pending">
                                                        <Loader2 size={18} className="ie-spin" />
                                                        <span>{layer.pendingLabel}</span>
                                                    </div>
                                                ) : null}
                                                {isSelected ? (
                                                    <>
                                                        <div className="ie-layer-badge">
                                                            {Math.round(layer.width)} × {Math.round(layer.height)} · {Math.round(layer.scale * 100)}%
                                                        </div>
                                                        {!layer.locked ? (
                                                            <div
                                                                className="ie-resize-handle"
                                                                onPointerDown={(e) => onResizePointerDown(e, layer)}
                                                                title="拖动缩放图层"
                                                            />
                                                        ) : null}
                                                    </>
                                                ) : null}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* 底部悬浮 Depth + 3D/2D 切换 */}
                            <div className="ie-bottom-dock" onPointerDown={(e) => e.stopPropagation()}>
                                {camera.mode === 'explode' ? (
                                    <div className="ie-depth-row">
                                        <span>深度间距</span>
                                        <input
                                            type="range"
                                            min={0}
                                            max={100}
                                            step={1}
                                            value={camera.depth}
                                            onChange={(e) => setCamera((prev) => ({ ...prev, depth: Number(e.target.value) }))}
                                        />
                                        <span>{camera.depth}px</span>
                                    </div>
                                ) : null}
                                <div className="ie-view-tabs">
                                    <button
                                        type="button"
                                        className={`ie-view-tab${camera.mode === 'explode' ? ' is-active' : ''}`}
                                        onClick={() => setCamera((prev) => ({ ...prev, mode: 'explode', yaw: prev.yaw || 38, pitch: prev.pitch || -8 }))}
                                    >
                                        3D 展开
                                    </button>
                                    <button
                                        type="button"
                                        className={`ie-view-tab${camera.mode === '2d' ? ' is-active' : ''}`}
                                        onClick={() => setCamera((prev) => ({ ...prev, mode: '2d', yaw: 0, pitch: 0 }))}
                                    >
                                        2D 视图
                                    </button>
                                    <button type="button" className="ie-view-tab" onClick={fitCamera} title="适配视口居中 (快捷键 0)">
                                        <Maximize2 size={13} />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </>
                )}
            </div>

            <input
                ref={uploadInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handlePickedFile(file);
                }}
            />

            {/* 拆层进度遮罩 */}
            {slicing.active ? (
                <div className="ie-overlay">
                    <div className="ie-progress-card">
                        <Loader2 size={24} className="ie-spin" style={{ margin: '0 auto' }} />
                        <strong style={{ fontSize: 14 }}>{slicing.stage || '正在拆解图层…'}</strong>
                        <div className="ie-progress-track">
                            <div className="ie-progress-fill" style={{ width: `${Math.max(6, Math.min(100, slicing.progress))}%` }} />
                        </div>
                        <button
                            type="button"
                            className="ie-icon-btn"
                            style={{ alignSelf: 'center' }}
                            onClick={() => {
                                abortRef.current?.abort();
                                setSlicing({ active: false, stage: '', progress: 0 });
                                setNotice('已取消当前拆层任务。');
                            }}
                        >
                            取消任务
                        </button>
                    </div>
                </div>
            ) : null}

            {/* 画布 / 历史选图弹窗 */}
            {pickerMode ? (
                <div className="ie-overlay" onClick={() => setPickerMode(null)}>
                    <div className="ie-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="ie-modal-head">
                            <span>{pickerMode === 'canvas' ? '从当前画布选择图片' : '从生成历史选择图片'}</span>
                            <div style={{ display: 'flex', gap: 6 }}>
                                <button type="button" className="ie-icon-btn" onClick={() => setPickerMode(pickerMode === 'canvas' ? 'history' : 'canvas')}>
                                    切换到{pickerMode === 'canvas' ? '历史记录' : '画布图片'}
                                </button>
                                <button type="button" className="ie-mini-btn" onClick={() => setPickerMode(null)}><X size={15} /></button>
                            </div>
                        </div>
                        <div className="ie-modal-body">
                            {pickerAssets.length ? (
                                <div className="ie-asset-grid">
                                    {pickerAssets.slice(0, 60).map((asset) => {
                                        const historyMatch = pickerMode === 'history'
                                            ? historyRecords.find((item) => item.id === asset.id)
                                            : undefined;
                                        return (
                                            <button
                                                key={asset.id}
                                                type="button"
                                                className="ie-asset-card"
                                                onClick={() => void handlePickMotionAsset(asset)}
                                            >
                                                {historyMatch ? (
                                                    <StudioGenerationMedia entry={studioHistoryImageEntry(historyMatch)} />
                                                ) : (
                                                    <img src={asset.thumbnail || ''} alt={asset.name} />
                                                )}
                                                <span>{asset.name || '未命名图片'}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            ) : (
                                <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', textAlign: 'center', margin: '28px 0' }}>
                                    {pickerMode === 'canvas' ? '当前画布暂无可选图片节点，可切换历史记录或上传本地图片。' : '暂无已完成的图片历史记录。'}
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            ) : null}

            {/* 导出弹窗（合成图多规格 + 分层 PSD + 全部发画布） */}
            {exportOpen ? (
                <div className="ie-overlay" onClick={() => setExportOpen(false)}>
                    <div className="ie-modal" style={{ width: 'min(480px, 92vw)' }} onClick={(e) => e.stopPropagation()}>
                        <div className="ie-modal-head">
                            <span>导出合成图与分层文件</span>
                            <button type="button" className="ie-mini-btn" onClick={() => setExportOpen(false)}><X size={15} /></button>
                        </div>
                        <div className="ie-modal-body">
                            <div className="ie-sec-label">
                                <span>整图合成规格（支持同时导出多份）</span>
                                <button
                                    type="button"
                                    className="ie-reset-link"
                                    onClick={() => setExportSpecs((prev) => [...prev, { id: `spec-${Date.now()}`, scale: 2, format: 'png' }])}
                                >
                                    <Plus size={12} />添加规格
                                </button>
                            </div>
                            {exportSpecs.map((spec) => (
                                <div key={spec.id} className="ie-export-row">
                                    <NodeParamDropdown
                                        scopeId="studio-image-extract"
                                        dropdownType={`export-scale-${spec.id}`}
                                        value={String(spec.scale)}
                                        options={[1, 2, 3, 4].map((s) => ({
                                            value: String(s),
                                            label: `${s}x（${scene.canvasWidth * s}×${scene.canvasHeight * s}）`,
                                        }))}
                                        translateLabels={false}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        ariaLabel="导出倍率"
                                        menuPlacement="auto"
                                        menuZIndex={95}
                                        className="ie-param-dd"
                                        onSelect={(val) => setExportSpecs((prev) => prev.map((s) => (s.id === spec.id ? { ...s, scale: Number(val) as 1 | 2 | 3 | 4 } : s)))}
                                    />
                                    <NodeParamDropdown
                                        scopeId="studio-image-extract"
                                        dropdownType={`export-fmt-${spec.id}`}
                                        value={spec.format}
                                        options={exportFormatOptions}
                                        translateLabels={false}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        ariaLabel="导出格式"
                                        menuPlacement="auto"
                                        menuZIndex={95}
                                        className="ie-param-dd"
                                        onSelect={(val) => setExportSpecs((prev) => prev.map((s) => (s.id === spec.id ? { ...s, format: val as 'png' | 'jpg' } : s)))}
                                    />
                                    <div style={{ flex: 1 }} />
                                    {exportSpecs.length > 1 ? (
                                        <button type="button" className="ie-mini-btn" onClick={() => setExportSpecs((prev) => prev.filter((s) => s.id !== spec.id))}><Trash2 size={13} /></button>
                                    ) : null}
                                </div>
                            ))}
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 4 }}>
                                <button type="button" className="ie-icon-btn is-primary" disabled={exportBusy} onClick={() => void handleExportFlattened('download')}>
                                    <Download size={14} />下载合成图
                                </button>
                                <button type="button" className="ie-icon-btn" disabled={exportBusy} onClick={() => void handleExportFlattened('canvas')}>
                                    <Send size={14} />合成图发到画布
                                </button>
                            </div>

                            <div className="ie-sec-label" style={{ marginTop: 8 }}>
                                <span>分层导出</span>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                                <button type="button" className="ie-icon-btn" disabled={exportBusy} onClick={() => void handleExportPsd()}>
                                    <FileCode2 size={14} />导出分层 PSD
                                </button>
                                <button type="button" className="ie-icon-btn" disabled={exportBusy} onClick={() => void handleSendAllLayersToCanvas()}>
                                    <Layers size={14} />全部图层发到画布
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            ) : null}
        </section>,
        host,
    )}
    </>;
}
