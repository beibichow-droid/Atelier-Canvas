import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type Dispatch,
    type SetStateAction,
} from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowLeft,
    ArrowRight,
    Copy,
    Download,
    Eye,
    EyeOff,
    FileCode2,
    Film,
    GripVertical,
    History,
    Image as ImageIcon,
    KeyRound,
    Loader2,
    Lock,
    Pause,
    Play,
    RotateCcw,
    Send,
    Sparkles,
    Trash2,
    Unlock,
    Upload,
    X,
} from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { apiConfigManager } from '../../config';
import { conversationMediaModels, getChatAgentResolutionOptions } from '../../utils/chatAgentGenPrefs';
import {
    flowImageThinking,
    isFlowWebModel,
    type FlowImageSize,
    type FlowThinkingLevel,
} from '../../config/flowWebModels';
import { probeFlowChannelConnection } from '../blueprintEditor/blueprintService';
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
import { blobToDataUrl, loadHtmlImage } from '../imageExtract/imageExtractEngine';
import { EXTRACT_SPLIT_CHANNELS } from '../imageExtract/imageExtractTypes';
import { moveParallaxLayerInVisualList } from './parallaxMotion';
import { exportParallaxVideo, ParallaxThreeStage, type ProjectedLayerTag } from './parallaxScene3d';
import {
    decomposePosterToParallaxLayers,
    editParallaxLayerWithAi,
    exportParallaxScenePsd,
    generateParallaxPosterWithAi,
    saveParallaxFrameAsHistory,
} from './parallaxService';
import {
    DEFAULT_PARALLAX_CAMERA,
    PARALLAX_BLEND_OPTIONS,
    PARALLAX_CAMERA_OPTIONS,
    PARALLAX_EDIT_GROUP_KEY,
    PARALLAX_EDIT_MODEL_KEY,
    PARALLAX_IN_OUT_OPTIONS,
    PARALLAX_LENS_OPTIONS,
    PARALLAX_LOOP_OPTIONS,
    PARALLAX_POSTER_RATIOS,
    PARALLAX_SPLIT_CHANNEL_KEY,
    type ParallaxBlendMode,
    type ParallaxCameraPreset,
    type ParallaxInOutPreset,
    type ParallaxLayer,
    type ParallaxLensPreset,
    type ParallaxLoopPreset,
    type ParallaxProjectState,
} from './parallaxTypes';
import './parallaxPoster.css';

function readStorage(key: string, fallback = ''): string {
    try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}

function writeStorage(key: string, value: string): void {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

function errorText(error: unknown): string {
    return sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
}

export default function ParallaxPosterWorkspace({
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
}: {
    host: HTMLElement | null;
    apiConfigs: ApiConfig[];
    nodes?: CanvasNode[];
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    generate?: (node: CanvasNode) => Promise<void>;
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

    // 拆层与生图模型配置
    const [splitChannel, setSplitChannel] = useState<LayerSplitChannel>(() => normalizeLayerSplitChannel(readStorage(PARALLAX_SPLIT_CHANNEL_KEY, 'nb3')));
    const [keyChoices, setKeyChoices] = useState<Record<string, string>>(readLayerSplitKeyChoices);
    const [nb3Layers, setNb3Layers] = useState<number>(4);
    const [nb3Res, setNb3Res] = useState<Nb3ToolResolution>('2K');

    const imageModels = useMemo(() => {
        const fromProps = apiConfigs.filter((item) => item.type === 'Image' && item.enabled !== false);
        const base = fromProps.length ? fromProps : apiConfigManager.getConfigsByType('Image').filter((item) => item.enabled !== false);
        return conversationMediaModels(base, 'image');
    }, [apiConfigs, modelRevision]);

    const [editModelId, setEditModelId] = useState(() => readStorage(PARALLAX_EDIT_MODEL_KEY));
    const [editGroup, setEditGroup] = useState(() => readStorage(PARALLAX_EDIT_GROUP_KEY, PLATFORM_GROUP_AUTO));
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);

    const activeEditModelId = useMemo(() => {
        if (imageModels.some((m) => m.id === editModelId)) return editModelId;
        return imageModels.find((m) => m.id === 'flow-web:image-3')?.id || imageModels[0]?.id || '';
    }, [imageModels, editModelId]);
    const activeEditConfig = useMemo(() => imageModels.find((m) => m.id === activeEditModelId), [imageModels, activeEditModelId]);
    const isFlowActive = Boolean(activeEditConfig && isFlowWebModel(activeEditConfig.id));
    const flowStatus = useMemo(() => (isFlowActive ? probeFlowChannelConnection() : null), [isFlowActive, modelRevision]);
    const [imageResolution, setImageResolution] = useState<string>('2K');
    const [flowThinking, setFlowThinking] = useState<FlowThinkingLevel>('high');
    const resolutionOptions = useMemo<NodeParamOption[]>(() => {
        const raw = getChatAgentResolutionOptions(activeEditModelId);
        const list = raw.length ? raw : ['1K', '2K', '4K'];
        return list.map((r) => ({ value: r, label: r }));
    }, [activeEditModelId]);
    const activeResolution = useMemo(
        () => (resolutionOptions.some((o) => o.value === imageResolution) ? imageResolution : resolutionOptions[0]?.value || '2K'),
        [resolutionOptions, imageResolution],
    );
    const showFlowThinking = Boolean(activeEditConfig && flowImageThinking(activeEditConfig.id));
    const globalBase = apiConfigManager.getGlobalBaseUrl();
    const showEditKey = Boolean(activeEditConfig && !isFlowActive && shouldShowGatewayKeyPicker(activeEditConfig, globalBase));

    const splitAuth = useMemo(() => resolveLayerSplitAuth(splitChannel), [splitChannel, modelRevision]);
    const splitKeyScope = useMemo(() => layerSplitKeyScope(splitChannel, splitAuth.baseUrl), [splitChannel, splitAuth.baseUrl]);
    const splitKeys = useMemo(() => listLayerSplitKeys(splitChannel, splitAuth.baseUrl, splitAuth.apiKey), [splitChannel, splitAuth.baseUrl, splitAuth.apiKey, modelRevision]);
    const activeSplitKey = keyChoices[splitKeyScope] || LAYER_SPLIT_DEFAULT_KEY;

    // 2.5D 项目状态
    const [project, setProject] = useState<ParallaxProjectState>({
        width: 1024,
        height: 1280,
        duration: 6,
        viewMode: 'card',
        camera: { ...DEFAULT_PARALLAX_CAMERA },
        layers: [],
        sourceName: '',
    });
    const projectRef = useRef(project);
    projectRef.current = project;

    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [draggingId, setDraggingId] = useState<string | null>(null);
    const [dropIndicator, setDropIndicator] = useState<{ targetId: string; placement: 'above' | 'below' } | null>(null);
    const [layerAiPrompt, setLayerAiPrompt] = useState('');
    const [explodedTags, setExplodedTags] = useState<ProjectedLayerTag[]>([]);
    const orbitRef = useRef({ yaw: 0, pitch: 0, zoom: 1 });
    const stageDragRef = useRef<
        | null
        | { kind: 'orbit'; startX: number; startY: number; origYaw: number; origPitch: number }
        | { kind: 'move-layer'; layerId: string; startX: number; startY: number; origX: number; origY: number }
    >(null);
    const depthDragRef = useRef<{ layerId: string; trackLeft: number; trackWidth: number } | null>(null);

    // 播放时钟
    const [playing, setPlaying] = useState(true);
    const [playhead, setPlayhead] = useState(0);
    const playheadRef = useRef(0);
    playheadRef.current = playhead;

    // 起始准备态（先选图或文生海报预览，选好参数再点击拆层）
    const [startTab, setStartTab] = useState<'import' | 'generate'>('import');
    const [showStartSetup, setShowStartSetup] = useState(false);
    const [stagedImage, setStagedImage] = useState<{ url: string; name: string; width: number; height: number } | null>(null);
    const [styleRefImage, setStyleRefImage] = useState<{ url: string; name: string } | null>(null);
    const [splitPrompt, setSplitPrompt] = useState('');
    const [genPrompt, setGenPrompt] = useState('');
    const [genRatio, setGenRatio] = useState<string>('3:4');
    const styleFileInputRef = useRef<HTMLInputElement>(null);
    const pendingTextGenRef = useRef<{
        nodeId: string;
        resolve: (url: string) => void;
        reject: (err: Error) => void;
    } | null>(null);

    // 监听临时纯文生图节点的结果（非 Flow 渠道纯文生海报）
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

    const runCanvasTextToImage = useCallback(async (
        prompt: string,
        ratio: string,
        resolution: string,
        config: ApiConfig,
        platformGroup?: string,
    ): Promise<string> => {
        if (!generate || !setNodes) {
            throw new Error('当前环境未提供文生图执行器，请切换到 Flow 渠道模型或上传一张风格参考图');
        }
        const nodeId = `parallax-t2i-${crypto.randomUUID()}`;
        const tempNode: CanvasNode = {
            id: nodeId,
            type: 'gen-image',
            nodeName: '2.5D 海报生成',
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
                resolution: resolution || '2K',
                count: 1,
                platformGroup: platformGroup || undefined,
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

    const [busyStage, setBusyStage] = useState<{ active: boolean; text: string; progress: number }>({ active: false, text: '', progress: 0 });
    const [notice, setNotice] = useState('');
    const [pickerMode, setPickerMode] = useState<'canvas' | 'history' | null>(null);
    const [olderHistory, setOlderHistory] = useState<HistoryItem[]>([]);

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const stageBoxRef = useRef<HTMLDivElement>(null);
    const threeRef = useRef<ParallaxThreeStage | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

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

    const hasScene = project.layers.length > 0;
    const showingStart = !hasScene || showStartSetup;

    // 初始化 / 同步 Three.js 舞台
    useEffect(() => {
        if (showingStart) return;
        const canvas = canvasRef.current;
        const box = stageBoxRef.current;
        if (!canvas || !box) return;

        const stage = new ParallaxThreeStage(canvas, projectRef.current);
        threeRef.current = stage;
        const syncSize = () => {
            const rect = box.getBoundingClientRect();
            stage.resize(rect.width, rect.height);
        };
        syncSize();
        const ro = new ResizeObserver(syncSize);
        ro.observe(box);
        void stage.syncState(projectRef.current).then(() => stage.renderAt(playheadRef.current));

        return () => {
            ro.disconnect();
            stage.dispose();
            threeRef.current = null;
        };
    }, [showingStart]);

    // 同步项目与选中项变化到 Three.js
    useEffect(() => {
        if (showingStart || !threeRef.current) return;
        threeRef.current.setSelectedId(selectedId);
        let alive = true;
        void threeRef.current.syncState(project).then(() => {
            if (alive && threeRef.current) {
                const tags = threeRef.current.renderAt(playheadRef.current);
                if (project.viewMode === 'exploded') setExplodedTags(tags);
                else setExplodedTags([]);
            }
        });
        return () => { alive = false; };
    }, [project, selectedId, showingStart]);

    // 实时播放循环
    useEffect(() => {
        if (showingStart) return;
        let rafId = 0;
        let lastTs = performance.now();
        let lastTagSync = 0;
        const tick = (now: number) => {
            const dt = Math.min(0.1, (now - lastTs) / 1000);
            lastTs = now;
            let tags: ProjectedLayerTag[] = [];
            if (playing) {
                const dur = Math.max(1, projectRef.current.duration);
                const nextT = (playheadRef.current + dt) % dur;
                playheadRef.current = nextT;
                setPlayhead(nextT);
                tags = threeRef.current?.renderAt(nextT) || [];
            } else {
                tags = threeRef.current?.renderAt(playheadRef.current) || [];
            }
            if (projectRef.current.viewMode === 'exploded' && now - lastTagSync > 40) {
                lastTagSync = now;
                setExplodedTags(tags);
            }
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [playing, showingStart]);

    const stageImageFile = useCallback(async (url: string, name: string) => {
        try {
            const img = await loadHtmlImage(url);
            setStagedImage({
                url,
                name: name || '待拆解海报',
                width: img.naturalWidth || img.width || 0,
                height: img.naturalHeight || img.height || 0,
            });
            setStartTab('import');
            setShowStartSetup(true);
            setNotice('海报已加载，选好拆层渠道与参数后点击「开始拆分为 2.5D 场景」。');
        } catch (error) {
            setNotice(errorText(error));
        }
    }, []);

    const handleLocalFile = useCallback(async (file?: File) => {
        if (!file) return;
        if (!file.type.startsWith('image/')) { setNotice('请选择图片文件。'); return; }
        await stageImageFile(await blobToDataUrl(file), file.name);
    }, [stageImageFile]);

    const handlePickAsset = useCallback(async (asset: MotionAsset) => {
        setPickerMode(null);
        try {
            const file = await readMotionAssetFile(asset);
            await stageImageFile(await blobToDataUrl(file), asset.name || '画布海报');
        } catch (error) {
            setNotice(errorText(error));
        }
    }, [stageImageFile]);

    // 执行拆层进入 2.5D 场景
    const handleRunDecompose = useCallback(async () => {
        if (!stagedImage || busyStage.active) return;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setBusyStage({ active: true, text: '正在将 2D 海报拆分为 2.5D 视差图层…', progress: 12 });
        try {
            const res = await decomposePosterToParallaxLayers({
                imageUrl: stagedImage.url,
                imageName: stagedImage.name,
                channel: splitChannel,
                keyChoice: activeSplitKey,
                nb3LayerCount: nb3Layers,
                nb3Resolution: nb3Res,
                prompt: splitPrompt,
                signal: controller.signal,
                onStatus: (text, progress) => setBusyStage({ active: true, text, progress }),
            });
            if (res.historyItem) setHistory((prev) => [res.historyItem!, ...prev]);
            setProject({
                width: res.width,
                height: res.height,
                duration: 6,
                viewMode: 'card',
                camera: { ...DEFAULT_PARALLAX_CAMERA },
                layers: res.layers,
                sourceName: stagedImage.name,
            });
            setSelectedId(res.layers[res.layers.length - 1]?.id || null);
            setPlayhead(0);
            setPlaying(true);
            setShowStartSetup(false);
            setNotice(`2.5D 场景构建完成，共 ${res.layers.length} 层，移动鼠标或播放即可体验实时视差。`);
        } catch (error) {
            if (!controller.signal.aborted) setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    }, [stagedImage, busyStage.active, splitChannel, activeSplitKey, nb3Layers, nb3Res, splitPrompt, setHistory]);

    // 文生海报（Flow 渠道直连 generateInFlow；其他渠道走纯文生图或风格图参考；生成后先预览再拆层）
    const handleGeneratePoster = useCallback(async () => {
        if (!genPrompt.trim() || !activeEditConfig || busyStage.active) return;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setBusyStage({
            active: true,
            text: isFlowActive ? '正在通过 Flow 渠道生成 2.5D 扁平海报…' : '正在生成适合 2.5D 拆层的扁平海报…',
            progress: 25,
        });
        try {
            const poster = await generateParallaxPosterWithAi({
                description: genPrompt,
                ratio: genRatio,
                resolution: activeResolution,
                styleImageUrl: styleRefImage?.url,
                imageConfig: activeEditConfig,
                platformGroup: editGroup,
                flowResolution: activeResolution as FlowImageSize,
                flowThinking,
                runEditImage,
                runTextToImage: runCanvasTextToImage,
                signal: controller.signal,
                onStage: (text) => setBusyStage((prev) => ({ ...prev, text })),
            });
            setStagedImage({ url: poster.url, name: `AI海报_${genPrompt.slice(0, 12)}`, width: poster.width, height: poster.height });
            setStartTab('import');
            setNotice('海报已生成并载入预览！确认拆层渠道后点击「开始拆分为 2.5D 场景」。');
        } catch (error) {
            if (!controller.signal.aborted) setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    }, [genPrompt, genRatio, activeResolution, styleRefImage, activeEditConfig, editGroup, isFlowActive, flowThinking, runEditImage, runCanvasTextToImage, busyStage.active]);

    // 单层 AI 修改
    const selectedLayer = useMemo(() => project.layers.find((l) => l.id === selectedId) || null, [project.layers, selectedId]);
    const handleEditSelectedLayer = useCallback(async () => {
        const prompt = layerAiPrompt.trim();
        if (!selectedLayer || !prompt || !activeEditConfig || busyStage.active) return;
        const targetId = selectedLayer.id;
        setLayerAiPrompt('');
        setBusyStage({ active: true, text: `正在修改图层「${selectedLayer.name}」…`, progress: 45 });
        try {
            const newUrl = await editParallaxLayerWithAi({
                layer: selectedLayer,
                instruction: prompt,
                resolution: activeResolution,
                imageConfig: activeEditConfig,
                platformGroup: editGroup,
                runEditImage,
            });
            setProject((prev) => ({
                ...prev,
                layers: prev.layers.map((l) => (l.id === targetId ? { ...l, url: newUrl } : l)),
            }));
            setNotice(`图层「${selectedLayer.name}」修改完成。`);
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    }, [layerAiPrompt, selectedLayer, activeEditConfig, editGroup, runEditImage, busyStage.active]);

    // 一键将当前层动效错峰复制到全部图层
    const handleCopyMotionToAll = () => {
        if (!selectedLayer) return;
        const template = selectedLayer.motion;
        setProject((prev) => {
            const sorted = [...prev.layers].sort((a, b) => b.depth - a.depth);
            const delayMap = new Map(sorted.map((l, idx) => [l.id, Number((idx * 0.12).toFixed(2))]));
            return {
                ...prev,
                layers: prev.layers.map((l) => ({
                    ...l,
                    motion: { ...template, inDelay: delayMap.get(l.id) ?? 0 },
                })),
            };
        });
        setNotice('已将当前动效按 0.12s 错峰复制到全部图层。');
    };

    // 导出：MP4 动态视频（不支持时回退 WebM） / 静帧 PNG / 分层 PSD / 发静帧到画布
    const handleExportVideo = async () => {
        if (!hasScene || busyStage.active) return;
        setBusyStage({ active: true, text: '正在通过离屏 WebGL 渲染 2.5D 动态视频（MP4）…', progress: 5 });
        try {
            const { blob, ext } = await exportParallaxVideo({
                project,
                shortEdge: 720,
                fps: 30,
                loops: 1,
                cardMode: project.viewMode !== 'framed',
                onProgress: (p) => setBusyStage({ active: true, text: `正在渲染视频帧 (${p}%)…`, progress: p }),
            });
            const res = await downloadBlobToUserFolder(blob, `2.5D视差海报-${Date.now()}.${ext}`, 'video');
            setNotice(res.ok ? res.hint : res.error || `视频（.${ext}）已导出。`);
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    };

    const handleExportFrame = async (dest: 'download' | 'canvas') => {
        if (!threeRef.current) return;
        try {
            const blob = await threeRef.current.captureFrameBlob(playheadRef.current, 'png');
            if (dest === 'download') {
                const res = await downloadBlobToUserFolder(blob, `2.5D静帧-${Date.now()}.png`, 'image');
                setNotice(res.ok ? res.hint : res.error || '静帧已下载。');
            } else {
                const items = await saveParallaxFrameAsHistory(blob, project.sourceName || '2.5D视差静帧');
                setHistory((prev) => [...items, ...prev]);
                if (onSendToCanvas) await onSendToCanvas(items);
                setNotice('已将当前 2.5D 静帧发送到画布。');
            }
        } catch (error) {
            setNotice(errorText(error));
        }
    };

    const handleExportPsd = async () => {
        if (!hasScene || busyStage.active) return;
        setBusyStage({ active: true, text: '正在导出分层 PSD…', progress: 50 });
        try {
            const blob = await exportParallaxScenePsd(project.width, project.height, project.layers);
            const res = await downloadBlobToUserFolder(blob, `2.5D视差海报-${Date.now()}.psd`, 'image');
            setNotice(res.ok ? res.hint : res.error || 'PSD 导出完成。');
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setBusyStage({ active: false, text: '', progress: 0 });
        }
    };

    const updateSelectedLayer = (patch: Partial<ParallaxLayer>) => {
        if (!selectedLayer) return;
        setProject((prev) => ({
            ...prev,
            layers: prev.layers.map((l) => (l.id === selectedLayer.id ? { ...l, ...patch } : l)),
        }));
    };

    const updateSelectedMotion = (patch: Partial<ParallaxLayer['motion']>) => {
        if (!selectedLayer) return;
        updateSelectedLayer({ motion: { ...selectedLayer.motion, ...patch } });
    };

    // 视觉上按 depth 升序（最前面的在列表最上方）
    const visualLayers = useMemo(() => [...project.layers].sort((a, b) => a.depth - b.depth), [project.layers]);
    const navSlot = typeof document !== 'undefined' ? document.getElementById('studio-tools-nav-slot') : null;

    const channelOptions = useMemo<NodeParamOption[]>(
        () => EXTRACT_SPLIT_CHANNELS.map((c) => ({ value: c.id, label: `${c.label}（${c.badge}）` })),
        [],
    );
    const keyOptions = useMemo<NodeParamOption[]>(() => splitKeys.map((k) => ({ value: k.value, label: k.label })), [splitKeys]);

    if (!host) return null;

    const topControls = (
        <div className={`px-nav-bar${isDark ? '' : ' is-light'}`} style={vars as CSSProperties}>
            <div className="px-nav-group">
                <button type="button" className="px-btn" onClick={onBack}><ArrowLeft size={14} />工具列表</button>
            </div>
            <div className="px-nav-group">
                <div className="px-pill">
                    <span className="px-pill-label">拆层</span>
                    <NodeParamDropdown
                        scopeId="studio-parallax-poster"
                        dropdownType="nav-channel"
                        value={splitChannel}
                        options={channelOptions}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        menuPlacement="below"
                        menuZIndex={90}
                        className="px-dd"
                        onSelect={(v) => {
                            const next = normalizeLayerSplitChannel(v);
                            setSplitChannel(next);
                            writeStorage(PARALLAX_SPLIT_CHANNEL_KEY, next);
                        }}
                    />
                </div>
                {splitChannel !== 'flow' && splitKeys.length > 1 ? (
                    <div className="px-pill">
                        <KeyRound size={12} />
                        <NodeParamDropdown
                            scopeId="studio-parallax-poster"
                            dropdownType="nav-key"
                            value={activeSplitKey}
                            options={keyOptions}
                            translateLabels={false}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            menuPlacement="below"
                            menuZIndex={90}
                            className="px-dd"
                            onSelect={(v) => {
                                writeLayerSplitKeyChoice(splitKeyScope, v);
                                setKeyChoices((prev) => ({ ...prev, [splitKeyScope]: v }));
                            }}
                        />
                    </div>
                ) : null}
                <div className="px-pill" title="文生海报与单层 AI 改图使用的生图模型（支持 Flow 渠道）">
                    <span className="px-pill-label">生图/改图</span>
                    <ChatModelDropdown
                        scopeId="studio-parallax-poster"
                        dropdownType="nav-edit"
                        value={activeEditModelId}
                        models={imageModels}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(id) => { setEditModelId(id); writeStorage(PARALLAX_EDIT_MODEL_KEY, id); }}
                        showChannelBar
                        channelKind="gen"
                        logoKind="image"
                        menuPlacement="below"
                        buttonVariant="transparent"
                        className="px-model-dd"
                    />
                    <NodeParamDropdown
                        scopeId="studio-parallax-poster"
                        dropdownType="nav-img-res"
                        value={activeResolution}
                        options={resolutionOptions}
                        translateLabels={false}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        menuPlacement="below"
                        menuZIndex={90}
                        className="px-dd"
                        onSelect={(v) => setImageResolution(v)}
                    />
                    {isFlowActive ? (
                        <>
                            {showFlowThinking ? (
                                <NodeParamDropdown
                                    scopeId="studio-parallax-poster"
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
                                    className="px-dd"
                                    onSelect={(v) => setFlowThinking(v as FlowThinkingLevel)}
                                />
                            ) : null}
                            <span
                                className="px-flow-dot"
                                style={{ background: flowStatus?.ready ? '#22c55e' : '#f59e0b' }}
                                title={flowStatus?.label}
                            />
                        </>
                    ) : showEditKey ? (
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
                            onGroupChange={(g) => { setEditGroup(g); writeStorage(PARALLAX_EDIT_GROUP_KEY, g); }}
                        />
                    ) : null}
                </div>
            </div>
            <div className="px-nav-group">
                {hasScene ? (
                    <>
                        <button type="button" className="px-btn" onClick={() => setShowStartSetup((v) => !v)}>
                            <Upload size={14} />{showStartSetup ? '返回舞台' : '换图重拆'}
                        </button>
                        <button type="button" className="px-btn" onClick={() => void handleExportPsd()}><FileCode2 size={14} />PSD</button>
                        <button type="button" className="px-btn" onClick={() => void handleExportFrame('download')}><Download size={14} />静帧</button>
                        <button type="button" className="px-btn" onClick={() => void handleExportVideo()}><Film size={14} />导出视频</button>
                        <button type="button" className="px-btn is-primary" onClick={() => void handleExportFrame('canvas')}><Send size={14} />发到画布</button>
                    </>
                ) : null}
            </div>
        </div>
    );

    return <>
        {navSlot ? createPortal(topControls, navSlot) : null}
        {createPortal(
            <section
                className={`px-workspace${isDark ? '' : ' is-light'}`}
                style={vars as CSSProperties}
                aria-label="2.5D 视差海报"
                onContextMenu={(e) => e.preventDefault()}
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleLocalFile(file);
                }}
            >
                {notice ? (
                    <div className="px-notice" role="status">
                        <span>{notice}</span>
                        <button type="button" className="px-mini-btn" onClick={() => setNotice('')}><X size={13} /></button>
                    </div>
                ) : null}

                {showingStart ? (
                    <div className="px-start-wrap">
                        <div className="px-start-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                                <div>
                                    <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>2.5D 视差海报</h2>
                                    <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--px-muted)', lineHeight: 1.6 }}>
                                        把 2D 海报拆分为真实 Three.js 3D 深度分层，自由配置 8 种电影运镜、景深与三段式动效，一键导出 2.5D 动态视频、静帧或分层 PSD。
                                    </p>
                                </div>
                                {hasScene ? (
                                    <button type="button" className="px-btn" onClick={() => setShowStartSetup(false)}>返回舞台</button>
                                ) : null}
                            </div>

                            <div className="px-tabs">
                                <button type="button" className={`px-tab${startTab === 'import' ? ' is-active' : ''}`} onClick={() => setStartTab('import')}>导入海报拆层</button>
                                <button type="button" className={`px-tab${startTab === 'generate' ? ' is-active' : ''}`} onClick={() => setStartTab('generate')}>AI 文生海报</button>
                            </div>

                            {startTab === 'import' ? (
                                <>
                                    {stagedImage ? (
                                        <div className="px-staged-row">
                                            <div className="px-staged-thumb"><img src={stagedImage.url} alt={stagedImage.name} /></div>
                                            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                                                <strong style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{stagedImage.name}</strong>
                                                <span style={{ fontSize: 11, color: 'var(--px-muted)' }}>{stagedImage.width} × {stagedImage.height} · 就绪待拆分</span>
                                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                                    <button type="button" className="px-btn" onClick={() => setPickerMode('canvas')}><ImageIcon size={13} />换画布图</button>
                                                    <button type="button" className="px-btn" onClick={() => setPickerMode('history')}><History size={13} />换历史图</button>
                                                    <button type="button" className="px-btn" onClick={() => fileInputRef.current?.click()}><Upload size={13} />换本地图</button>
                                                    <button type="button" className="px-btn" onClick={() => setStagedImage(null)}><Trash2 size={13} /></button>
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="px-dropzone">
                                            <span style={{ fontSize: 12, color: 'var(--px-muted)' }}>拖拽海报图片到此处，或先选择图片预览（选图后不会自动发送）</span>
                                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                                                <button type="button" className="px-btn" onClick={() => setPickerMode('canvas')}><ImageIcon size={14} />从画布选图</button>
                                                <button type="button" className="px-btn" onClick={() => setPickerMode('history')}><History size={14} />从历史选图</button>
                                                <button type="button" className="px-btn" onClick={() => fileInputRef.current?.click()}><Upload size={14} />上传本地图片</button>
                                            </div>
                                        </div>
                                    )}

                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                                        <div className="px-config-box">
                                            <label>拆层渠道与模型</label>
                                            <NodeParamDropdown
                                                scopeId="studio-parallax-poster"
                                                dropdownType="start-channel"
                                                value={splitChannel}
                                                options={channelOptions}
                                                translateLabels={false}
                                                isDark={isDark}
                                                activeDropdown={activeDropdown}
                                                setActiveDropdown={setActiveDropdown}
                                                menuPlacement="auto"
                                                menuZIndex={90}
                                                className="px-dd is-block"
                                                onSelect={(v) => {
                                                    const next = normalizeLayerSplitChannel(v);
                                                    setSplitChannel(next);
                                                    writeStorage(PARALLAX_SPLIT_CHANNEL_KEY, next);
                                                }}
                                            />
                                        </div>
                                        {splitChannel === 'nb3' ? (
                                            <div className="px-config-box">
                                                <label>拆分层数与清晰度</label>
                                                <div style={{ display: 'flex', gap: 8 }}>
                                                    <NodeParamDropdown
                                                        scopeId="studio-parallax-poster"
                                                        dropdownType="start-nb3-count"
                                                        value={String(nb3Layers)}
                                                        options={[3, 4, 5, 6].map((n) => ({ value: String(n), label: `${n} 层` }))}
                                                        translateLabels={false}
                                                        isDark={isDark}
                                                        activeDropdown={activeDropdown}
                                                        setActiveDropdown={setActiveDropdown}
                                                        menuPlacement="auto"
                                                        menuZIndex={90}
                                                        className="px-dd"
                                                        onSelect={(v) => setNb3Layers(clampNb3LayerCount(v))}
                                                    />
                                                    <NodeParamDropdown
                                                        scopeId="studio-parallax-poster"
                                                        dropdownType="start-nb3-res"
                                                        value={nb3Res}
                                                        options={NB3_TOOL_RESOLUTIONS.map((r) => ({ value: r, label: r }))}
                                                        translateLabels={false}
                                                        isDark={isDark}
                                                        activeDropdown={activeDropdown}
                                                        setActiveDropdown={setActiveDropdown}
                                                        menuPlacement="auto"
                                                        menuZIndex={90}
                                                        className="px-dd"
                                                        onSelect={(v) => setNb3Res(normalizeNb3ToolResolution(v))}
                                                    />
                                                </div>
                                            </div>
                                        ) : null}
                                    </div>

                                    <textarea
                                        className="px-textarea"
                                        style={{ minHeight: 42 }}
                                        value={splitPrompt}
                                        onChange={(e) => setSplitPrompt(e.target.value)}
                                        placeholder="可选：补充希望拆出的前景元素或文字层（留空则自动拆解）"
                                    />
                                    <button type="button" className="px-btn is-primary" style={{ height: 42 }} disabled={!stagedImage || busyStage.active} onClick={() => void handleRunDecompose()}>
                                        <Sparkles size={15} />{stagedImage ? '开始拆分为 2.5D 场景' : '请先选择一张海报图片'}
                                    </button>
                                </>
                            ) : (
                                <>
                                    <div>
                                        <div className="px-sec-label"><span>海报比例</span></div>
                                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                            {PARALLAX_POSTER_RATIOS.map((r) => (
                                                <button key={r} type="button" className={`px-btn${genRatio === r ? ' is-primary' : ''}`} style={{ flex: 1, minWidth: 56 }} onClick={() => setGenRatio(r)}>
                                                    {r}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <textarea
                                        className="px-textarea"
                                        style={{ minHeight: 88 }}
                                        value={genPrompt}
                                        onChange={(e) => setGenPrompt(e.target.value)}
                                        placeholder="描述你想生成的 2.5D 视差海报主题，例如：复古橙红桌游之夜海报，粗体白色英文标题 GAME NIGHT，几何 OX 符号漂浮在前景…"
                                    />
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 13, background: 'var(--px-bg)', border: '1px solid var(--px-line)' }}>
                                        {styleRefImage ? (
                                            <>
                                                <img src={styleRefImage.url} alt={styleRefImage.name} style={{ width: 34, height: 34, borderRadius: 7, objectFit: 'cover' }} />
                                                <span style={{ flex: 1, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>风格参考：{styleRefImage.name}</span>
                                                <button type="button" className="px-mini-btn" onClick={() => setStyleRefImage(null)} title="移除风格图"><X size={13} /></button>
                                            </>
                                        ) : (
                                            <>
                                                <span style={{ flex: 1, fontSize: 11, color: 'var(--px-muted)' }}>风格参考图（可选，仅借鉴配色与质感）</span>
                                                <button type="button" className="px-btn" style={{ height: 26 }} onClick={() => styleFileInputRef.current?.click()}><Upload size={12} />上传风格图</button>
                                            </>
                                        )}
                                    </div>
                                    {isFlowActive && flowStatus ? (
                                        <div style={{ fontSize: 11, color: flowStatus.ready ? '#4ade80' : '#fbbf24', background: 'var(--px-bg)', border: '1px solid var(--px-line)', borderRadius: 12, padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
                                            <span style={{ width: 7, height: 7, borderRadius: 999, background: flowStatus.ready ? '#22c55e' : '#f59e0b', flexShrink: 0 }} />
                                            <span>Flow 渠道文生海报：{flowStatus.label}</span>
                                        </div>
                                    ) : null}
                                    <button type="button" className="px-btn is-primary" style={{ height: 42 }} disabled={!genPrompt.trim() || !activeEditConfig || busyStage.active} onClick={() => void handleGeneratePoster()}>
                                        <Sparkles size={15} />{isFlowActive ? '通过 Flow 渠道生成海报并预览' : '生成扁平海报并预览'}
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="px-main">
                        {/* 左栏：图层树 + 常驻 Depth 侧视竖条拖拽轴 + 外观 */}
                        <aside className="px-left">
                            <div className="px-panel-head">
                                <span className="px-panel-title">图层（{project.layers.length}）</span>
                                <span style={{ fontSize: 10, color: 'var(--px-muted)' }}>可上下拖拽排深浅</span>
                            </div>

                            <div className="px-scroll">
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                    {visualLayers.map((layer, vIdx) => {
                                        const sel = selectedId === layer.id;
                                        const isDrag = draggingId === layer.id;
                                        const dropPos = dropIndicator?.targetId === layer.id ? dropIndicator.placement : null;
                                        return (
                                            <div
                                                key={layer.id}
                                                draggable
                                                className={`px-layer-row${sel ? ' is-selected' : ''}${!layer.visible ? ' is-hidden' : ''}${isDrag ? ' is-dragging' : ''}${dropPos === 'above' ? ' is-drop-above' : ''}${dropPos === 'below' ? ' is-drop-below' : ''}`}
                                                onDragStart={(e) => {
                                                    setDraggingId(layer.id);
                                                    e.dataTransfer.effectAllowed = 'move';
                                                    e.dataTransfer.setData('text/plain', layer.id);
                                                }}
                                                onDragOver={(e) => {
                                                    if (!draggingId || draggingId === layer.id) return;
                                                    e.preventDefault();
                                                    const rect = e.currentTarget.getBoundingClientRect();
                                                    const placement: 'above' | 'below' = e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
                                                    setDropIndicator((p) => (p?.targetId === layer.id && p.placement === placement ? p : { targetId: layer.id, placement }));
                                                }}
                                                onDragLeave={() => setDropIndicator((p) => (p?.targetId === layer.id ? null : p))}
                                                onDrop={(e) => {
                                                    e.preventDefault();
                                                    const srcId = draggingId || e.dataTransfer.getData('text/plain');
                                                    if (srcId && srcId !== layer.id) {
                                                        const rect = e.currentTarget.getBoundingClientRect();
                                                        const placement: 'above' | 'below' = e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
                                                        setProject((prev) => ({
                                                            ...prev,
                                                            layers: moveParallaxLayerInVisualList(prev.layers, srcId, layer.id, placement),
                                                        }));
                                                    }
                                                    setDraggingId(null);
                                                    setDropIndicator(null);
                                                }}
                                                onDragEnd={() => { setDraggingId(null); setDropIndicator(null); }}
                                                onClick={() => setSelectedId(layer.id)}
                                            >
                                                <GripVertical size={12} style={{ color: 'var(--px-muted)', opacity: 0.5, flexShrink: 0 }} />
                                                <span style={{ fontSize: 10, color: 'var(--px-muted)', width: 12, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{vIdx + 1}</span>
                                                <div className="px-thumb"><img src={layer.url} alt={layer.name} /></div>
                                                <div style={{ flex: 1, minWidth: 0 }}>
                                                    <div style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{layer.name}</div>
                                                    <div style={{ fontSize: 10, color: 'var(--px-muted)' }}>深度 Z: {Math.round(layer.depth * 100)}%</div>
                                                </div>
                                                <div style={{ display: 'flex', gap: 1 }} onClick={(e) => e.stopPropagation()}>
                                                    <button type="button" className="px-mini-btn" onClick={() => setProject((p) => ({ ...p, layers: p.layers.map((l) => (l.id === layer.id ? { ...l, locked: !l.locked } : l)) }))}>
                                                        {layer.locked ? <Lock size={12} /> : <Unlock size={12} />}
                                                    </button>
                                                    <button type="button" className="px-mini-btn" onClick={() => setProject((p) => ({ ...p, layers: p.layers.map((l) => (l.id === layer.id ? { ...l, visible: !l.visible } : l)) }))}>
                                                        {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* 常驻 Depth 侧视竖条拖拽轴（复刻 Parallax Poster 图二） */}
                                <div className="px-depth-card">
                                    <div className="px-depth-axis">
                                        <span>深度侧视 · 前 → 后</span>
                                        <span>左右拖动竖条</span>
                                    </div>
                                    <div
                                        className="px-depth-track"
                                        onPointerMove={(e) => {
                                            const d = depthDragRef.current;
                                            if (!d) return;
                                            const ratio = Math.max(0, Math.min(1, (e.clientX - d.trackLeft) / Math.max(1, d.trackWidth)));
                                            setProject((prev) => ({
                                                ...prev,
                                                layers: prev.layers.map((l) => (l.id === d.layerId ? { ...l, depth: Number(ratio.toFixed(3)) } : l)),
                                            }));
                                        }}
                                        onPointerUp={() => { depthDragRef.current = null; }}
                                        onPointerLeave={() => { depthDragRef.current = null; }}
                                    >
                                        <div className="px-depth-rail" />
                                        {visualLayers.map((layer, idx) => (
                                            <div
                                                key={layer.id}
                                                className={`px-depth-bar${selectedId === layer.id ? ' is-selected' : ''}`}
                                                style={{ left: `${layer.depth * 100}%` }}
                                                title={`${idx + 1}. ${layer.name} (深度 ${Math.round(layer.depth * 100)}%)`}
                                                onPointerDown={(e) => {
                                                    e.stopPropagation();
                                                    setSelectedId(layer.id);
                                                    const parentRect = e.currentTarget.parentElement?.getBoundingClientRect();
                                                    if (!parentRect) return;
                                                    e.currentTarget.setPointerCapture(e.pointerId);
                                                    depthDragRef.current = { layerId: layer.id, trackLeft: parentRect.left, trackWidth: parentRect.width };
                                                }}
                                            >
                                                <span className="px-depth-bar-num" style={idx % 2 === 0 ? { top: -2 } : { bottom: -2 }}>{idx + 1}</span>
                                                <div className="px-depth-bar-line" />
                                            </div>
                                        ))}
                                    </div>
                                    <div className="px-slider-row">
                                        <div className="px-slider-head"><span>层间距（Spacing）</span><strong>{Math.round(project.camera.spacing * 100)}%</strong></div>
                                        <input type="range" className="px-range" min={0} max={300} value={Math.round(project.camera.spacing * 100)} onChange={(e) => setProject((p) => ({ ...p, camera: { ...p.camera, spacing: Number(e.target.value) / 100 } }))} />
                                    </div>
                                    <div className="px-slider-row">
                                        <div className="px-slider-head"><span>环绕幅度（Orbit）</span><strong>{Math.round(project.camera.strength * 100)}%</strong></div>
                                        <input type="range" className="px-range" min={0} max={100} value={Math.round(project.camera.strength * 100)} onChange={(e) => setProject((p) => ({ ...p, camera: { ...p.camera, strength: Number(e.target.value) / 100 } }))} />
                                    </div>
                                </div>

                                {selectedLayer ? (
                                    <>
                                        <div style={{ borderTop: '1px solid var(--px-line)', paddingTop: 10 }}>
                                            <div className="px-sec-label"><span>AI 修改「{selectedLayer.name}」</span></div>
                                            <div style={{ display: 'flex', gap: 6 }}>
                                                <input
                                                    className="px-textarea"
                                                    style={{ minHeight: 32, height: 32, padding: '4px 10px' }}
                                                    value={layerAiPrompt}
                                                    placeholder="输入修改指令…"
                                                    onChange={(e) => setLayerAiPrompt(e.target.value)}
                                                    onKeyDown={(e) => { if (e.key === 'Enter') void handleEditSelectedLayer(); }}
                                                />
                                                <button type="button" className="px-btn is-primary" disabled={!layerAiPrompt.trim() || !activeEditConfig || busyStage.active} onClick={() => void handleEditSelectedLayer()}>
                                                    <ArrowRight size={13} />
                                                </button>
                                            </div>
                                        </div>

                                        <div>
                                            <div className="px-sec-label">
                                                <span>位置与外观</span>
                                                <button type="button" className="px-mini-btn" title="复位当前图层位置" onClick={() => updateSelectedLayer({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, blur: 0 })}>
                                                    <RotateCcw size={12} />
                                                </button>
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                                <div className="px-slider-row">
                                                    <div className="px-slider-head"><span>水平偏移 X</span><strong>{Math.round(selectedLayer.x * 100)}%</strong></div>
                                                    <input type="range" className="px-range" min={-80} max={80} value={Math.round(selectedLayer.x * 100)} onChange={(e) => updateSelectedLayer({ x: Number(e.target.value) / 100 })} />
                                                </div>
                                                <div className="px-slider-row">
                                                    <div className="px-slider-head"><span>垂直偏移 Y</span><strong>{Math.round(selectedLayer.y * 100)}%</strong></div>
                                                    <input type="range" className="px-range" min={-80} max={80} value={Math.round(selectedLayer.y * 100)} onChange={(e) => updateSelectedLayer({ y: Number(e.target.value) / 100 })} />
                                                </div>
                                                <div className="px-slider-row">
                                                    <div className="px-slider-head"><span>缩放</span><strong>{Math.round(selectedLayer.scale * 100)}%</strong></div>
                                                    <input type="range" className="px-range" min={20} max={250} value={Math.round(selectedLayer.scale * 100)} onChange={(e) => updateSelectedLayer({ scale: Number(e.target.value) / 100 })} />
                                                </div>
                                                <div className="px-slider-row">
                                                    <div className="px-slider-head"><span>旋转</span><strong>{selectedLayer.rotation}°</strong></div>
                                                    <input type="range" className="px-range" min={-45} max={45} value={selectedLayer.rotation} onChange={(e) => updateSelectedLayer({ rotation: Number(e.target.value) })} />
                                                </div>
                                                <div className="px-slider-row">
                                                    <div className="px-slider-head"><span>不透明度</span><strong>{Math.round(selectedLayer.opacity * 100)}%</strong></div>
                                                    <input type="range" className="px-range" min={0} max={100} value={Math.round(selectedLayer.opacity * 100)} onChange={(e) => updateSelectedLayer({ opacity: Number(e.target.value) / 100 })} />
                                                </div>
                                                <div className="px-slider-row">
                                                    <div className="px-slider-head"><span>高斯模糊</span><strong>{selectedLayer.blur}px</strong></div>
                                                    <input type="range" className="px-range" min={0} max={20} value={selectedLayer.blur} onChange={(e) => updateSelectedLayer({ blur: Number(e.target.value) })} />
                                                </div>
                                                <div className="px-config-box">
                                                    <label>混合模式</label>
                                                    <NodeParamDropdown
                                                        scopeId="studio-parallax-poster"
                                                        dropdownType="layer-blend"
                                                        value={selectedLayer.blend}
                                                        options={PARALLAX_BLEND_OPTIONS}
                                                        translateLabels={false}
                                                        isDark={isDark}
                                                        activeDropdown={activeDropdown}
                                                        setActiveDropdown={setActiveDropdown}
                                                        menuPlacement="auto"
                                                        menuZIndex={90}
                                                        className="px-dd is-block"
                                                        onSelect={(v) => updateSelectedLayer({ blend: v as ParallaxBlendMode })}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </>
                                ) : null}
                            </div>
                        </aside>

                        {/* 中栏：Three.js 实时 2.5D 舞台（自由拖拽旋转/移动 + 爆炸标签） + 底部播放时间轴 */}
                        <div className="px-center">
                            <div className="px-view-switch">
                                {([['card', '2.5D 卡片'], ['framed', '画框裁剪'], ['exploded', '3D 爆炸检视']] as const).map(([mode, label]) => (
                                    <button
                                        key={mode}
                                        type="button"
                                        className={`px-view-pill${project.viewMode === mode ? ' is-active' : ''}`}
                                        onClick={() => setProject((p) => ({ ...p, viewMode: mode }))}
                                    >
                                        {label}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    className="px-view-pill"
                                    title="重置 3D 视角与缩放"
                                    onClick={() => {
                                        orbitRef.current = { yaw: 0, pitch: 0, zoom: 1 };
                                        threeRef.current?.setOrbitOffset(0, 0, 1);
                                        threeRef.current?.setPointer(0, 0);
                                    }}
                                >
                                    重置视角
                                </button>
                            </div>

                            <div
                                ref={stageBoxRef}
                                className="px-stage-box"
                                onPointerDown={(e) => {
                                    if (e.button !== 0 && e.button !== 2) return;
                                    // Front 模式下选中了未锁定前景层且按住 Shift 拖动图层；默认或 Exploded 模式下自由拖拽旋转 3D 视角
                                    if (project.viewMode !== 'exploded' && e.shiftKey && selectedLayer && !selectedLayer.locked) {
                                        stageDragRef.current = {
                                            kind: 'move-layer',
                                            layerId: selectedLayer.id,
                                            startX: e.clientX,
                                            startY: e.clientY,
                                            origX: selectedLayer.x,
                                            origY: selectedLayer.y,
                                        };
                                    } else {
                                        stageDragRef.current = {
                                            kind: 'orbit',
                                            startX: e.clientX,
                                            startY: e.clientY,
                                            origYaw: orbitRef.current.yaw,
                                            origPitch: orbitRef.current.pitch,
                                        };
                                    }
                                }}
                                onPointerMove={(e) => {
                                    const drag = stageDragRef.current;
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    if (drag?.kind === 'orbit') {
                                        const nextYaw = drag.origYaw + (e.clientX - drag.startX) * 0.008;
                                        const nextPitch = Math.max(-1.05, Math.min(1.05, drag.origPitch + (e.clientY - drag.startY) * 0.006));
                                        orbitRef.current = { ...orbitRef.current, yaw: nextYaw, pitch: nextPitch };
                                        threeRef.current?.setOrbitOffset(nextYaw, nextPitch, orbitRef.current.zoom);
                                        return;
                                    }
                                    if (drag?.kind === 'move-layer') {
                                        const dx = (e.clientX - drag.startX) / Math.max(200, rect.width);
                                        const dy = (e.clientY - drag.startY) / Math.max(200, rect.height);
                                        setProject((prev) => ({
                                            ...prev,
                                            layers: prev.layers.map((l) => (l.id === drag.layerId
                                                ? { ...l, x: Number((drag.origX + dx).toFixed(3)), y: Number((drag.origY + dy).toFixed(3)) }
                                                : l)),
                                        }));
                                        return;
                                    }
                                    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
                                    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
                                    threeRef.current?.setPointer(nx, ny);
                                }}
                                onPointerUp={() => { stageDragRef.current = null; }}
                                onPointerLeave={() => { stageDragRef.current = null; threeRef.current?.setPointer(0, 0); }}
                                onWheel={(e) => {
                                    e.preventDefault();
                                    const factor = e.deltaY < 0 ? 1.08 : 0.92;
                                    const nextZoom = Math.max(0.45, Math.min(2.4, Number((orbitRef.current.zoom * factor).toFixed(3))));
                                    orbitRef.current = { ...orbitRef.current, zoom: nextZoom };
                                    threeRef.current?.setOrbitOffset(orbitRef.current.yaw, orbitRef.current.pitch, nextZoom);
                                }}
                            >
                                <canvas ref={canvasRef} />
                                {project.viewMode === 'exploded' ? explodedTags.map((tag) => (
                                    tag.visible ? (
                                        <button
                                            key={tag.id}
                                            type="button"
                                            className={`px-exploded-tag${selectedId === tag.id ? ' is-selected' : ''}`}
                                            style={{ left: tag.x, top: tag.y }}
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onClick={() => setSelectedId(tag.id)}
                                        >
                                            {tag.index} {tag.name}
                                        </button>
                                    ) : null
                                )) : null}
                            </div>

                            <div className="px-timeline">
                                <button type="button" className="px-btn is-primary" style={{ width: 32, padding: 0 }} onClick={() => setPlaying((p) => !p)} title={playing ? '暂停' : '播放'}>
                                    {playing ? <Pause size={14} /> : <Play size={14} />}
                                </button>
                                <span className="px-time-code">{playhead.toFixed(1)}s / {project.duration}s</span>
                                <input
                                    type="range"
                                    className="px-range"
                                    min={0}
                                    max={Math.round(project.duration * 100)}
                                    value={Math.round(playhead * 100)}
                                    onChange={(e) => {
                                        const nextT = Number(e.target.value) / 100;
                                        playheadRef.current = nextT;
                                        setPlayhead(nextT);
                                        threeRef.current?.renderAt(nextT);
                                    }}
                                />
                                <div className="px-pill" style={{ height: 26, padding: '0 8px' }}>
                                    <span className="px-pill-label">时长</span>
                                    <NodeParamDropdown
                                        scopeId="studio-parallax-poster"
                                        dropdownType="tl-duration"
                                        value={String(project.duration)}
                                        options={[3, 4, 6, 8, 10, 12, 16].map((s) => ({ value: String(s), label: `${s}s` }))}
                                        translateLabels={false}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        menuPlacement="above"
                                        menuZIndex={90}
                                        className="px-dd"
                                        onSelect={(v) => setProject((p) => ({ ...p, duration: Number(v) || 6 }))}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* 右栏：8 种相机运镜 + 景深 + 三段式图层动效 */}
                        <aside className="px-right">
                            <div className="px-panel-head">
                                <span className="px-panel-title">运镜与动效</span>
                            </div>

                            <div className="px-scroll">
                                <div>
                                    <div className="px-sec-label"><span>电影相机运镜</span></div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                                        <div className="px-config-box">
                                            <label>运镜预设</label>
                                            <NodeParamDropdown
                                                scopeId="studio-parallax-poster"
                                                dropdownType="cam-preset"
                                                value={project.camera.preset}
                                                options={PARALLAX_CAMERA_OPTIONS}
                                                translateLabels={false}
                                                isDark={isDark}
                                                activeDropdown={activeDropdown}
                                                setActiveDropdown={setActiveDropdown}
                                                menuPlacement="auto"
                                                menuZIndex={90}
                                                className="px-dd is-block"
                                                onSelect={(v) => setProject((p) => ({ ...p, camera: { ...p.camera, preset: v as ParallaxCameraPreset } }))}
                                            />
                                        </div>

                                        <div className="px-slider-row">
                                            <div className="px-slider-head"><span>运镜强度</span><strong>{Math.round(project.camera.strength * 100)}%</strong></div>
                                            <input type="range" className="px-range" min={0} max={100} value={Math.round(project.camera.strength * 100)} onChange={(e) => setProject((p) => ({ ...p, camera: { ...p.camera, strength: Number(e.target.value) / 100 } }))} />
                                        </div>

                                        <div className="px-config-box">
                                            <label>镜头焦段</label>
                                            <NodeParamDropdown
                                                scopeId="studio-parallax-poster"
                                                dropdownType="cam-lens"
                                                value={project.camera.lens}
                                                options={PARALLAX_LENS_OPTIONS.map((l) => ({ value: l.value, label: l.label }))}
                                                translateLabels={false}
                                                isDark={isDark}
                                                activeDropdown={activeDropdown}
                                                setActiveDropdown={setActiveDropdown}
                                                menuPlacement="auto"
                                                menuZIndex={90}
                                                className="px-dd is-block"
                                                onSelect={(v) => setProject((p) => ({ ...p, camera: { ...p.camera, lens: v as ParallaxLensPreset } }))}
                                            />
                                        </div>

                                        <div className="px-slider-row">
                                            <div className="px-slider-head"><span>景深虚化（DoF）</span><strong>{Math.round(project.camera.dofAperture * 100)}%</strong></div>
                                            <input type="range" className="px-range" min={0} max={100} value={Math.round(project.camera.dofAperture * 100)} onChange={(e) => setProject((p) => ({ ...p, camera: { ...p.camera, dofAperture: Number(e.target.value) / 100 } }))} />
                                        </div>

                                        <div className="px-slider-row">
                                            <div className="px-slider-head"><span>焦点深度平面</span><strong>{Math.round(project.camera.focusDepth * 100)}%</strong></div>
                                            <input type="range" className="px-range" min={0} max={100} value={Math.round(project.camera.focusDepth * 100)} onChange={(e) => setProject((p) => ({ ...p, camera: { ...p.camera, focusDepth: Number(e.target.value) / 100 } }))} />
                                        </div>

                                        <label className="px-toggle-row">
                                            <span>鼠标实时视差跟随</span>
                                            <input type="checkbox" checked={project.camera.mouseParallax} onChange={(e) => setProject((p) => ({ ...p, camera: { ...p.camera, mouseParallax: e.target.checked } }))} />
                                        </label>
                                        <label className="px-toggle-row">
                                            <span>往返循环（Ping-pong）</span>
                                            <input type="checkbox" checked={project.camera.pingPong} onChange={(e) => setProject((p) => ({ ...p, camera: { ...p.camera, pingPong: e.target.checked } }))} />
                                        </label>
                                        <label className="px-toggle-row">
                                            <span>2.5D 舞台底色</span>
                                            <input type="color" value={project.camera.cardBgColor} onChange={(e) => setProject((p) => ({ ...p, camera: { ...p.camera, cardBgColor: e.target.value } }))} />
                                        </label>
                                    </div>
                                </div>

                                {selectedLayer ? (
                                    <div style={{ borderTop: '1px solid var(--px-line)', paddingTop: 12 }}>
                                        <div className="px-sec-label">
                                            <span>图层动效 · {selectedLayer.name}</span>
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                                            <div className="px-config-box">
                                                <label>入场动画（In）</label>
                                                <NodeParamDropdown
                                                    scopeId="studio-parallax-poster"
                                                    dropdownType="mot-in"
                                                    value={selectedLayer.motion.inPreset}
                                                    options={PARALLAX_IN_OUT_OPTIONS}
                                                    translateLabels={false}
                                                    isDark={isDark}
                                                    activeDropdown={activeDropdown}
                                                    setActiveDropdown={setActiveDropdown}
                                                    menuPlacement="auto"
                                                    menuZIndex={90}
                                                    className="px-dd is-block"
                                                    onSelect={(v) => updateSelectedMotion({ inPreset: v as ParallaxInOutPreset })}
                                                />
                                            </div>
                                            <div className="px-config-box">
                                                <label>循环动效（Loop）</label>
                                                <NodeParamDropdown
                                                    scopeId="studio-parallax-poster"
                                                    dropdownType="mot-loop"
                                                    value={selectedLayer.motion.loopPreset}
                                                    options={PARALLAX_LOOP_OPTIONS}
                                                    translateLabels={false}
                                                    isDark={isDark}
                                                    activeDropdown={activeDropdown}
                                                    setActiveDropdown={setActiveDropdown}
                                                    menuPlacement="auto"
                                                    menuZIndex={90}
                                                    className="px-dd is-block"
                                                    onSelect={(v) => updateSelectedMotion({ loopPreset: v as ParallaxLoopPreset })}
                                                />
                                            </div>
                                            <div className="px-slider-row">
                                                <div className="px-slider-head"><span>循环强度</span><strong>{Math.round(selectedLayer.motion.loopStrength * 100)}%</strong></div>
                                                <input type="range" className="px-range" min={0} max={200} value={Math.round(selectedLayer.motion.loopStrength * 100)} onChange={(e) => updateSelectedMotion({ loopStrength: Number(e.target.value) / 100 })} />
                                            </div>
                                            <div className="px-slider-row">
                                                <div className="px-slider-head"><span>入场延迟</span><strong>{selectedLayer.motion.inDelay.toFixed(2)}s</strong></div>
                                                <input type="range" className="px-range" min={0} max={200} value={Math.round(selectedLayer.motion.inDelay * 100)} onChange={(e) => updateSelectedMotion({ inDelay: Number(e.target.value) / 100 })} />
                                            </div>
                                            <div className="px-config-box">
                                                <label>出场动画（Out）</label>
                                                <NodeParamDropdown
                                                    scopeId="studio-parallax-poster"
                                                    dropdownType="mot-out"
                                                    value={selectedLayer.motion.outPreset}
                                                    options={PARALLAX_IN_OUT_OPTIONS}
                                                    translateLabels={false}
                                                    isDark={isDark}
                                                    activeDropdown={activeDropdown}
                                                    setActiveDropdown={setActiveDropdown}
                                                    menuPlacement="auto"
                                                    menuZIndex={90}
                                                    className="px-dd is-block"
                                                    onSelect={(v) => updateSelectedMotion({ outPreset: v as ParallaxInOutPreset })}
                                                />
                                            </div>
                                            <button type="button" className="px-btn" onClick={handleCopyMotionToAll}>
                                                <Copy size={13} />错峰复制到全部图层
                                            </button>
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                        </aside>
                    </div>
                )}

                <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void handleLocalFile(f); }} />
                <input
                    ref={styleFileInputRef}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f && f.type.startsWith('image/')) {
                            void blobToDataUrl(f).then((url) => setStyleRefImage({ url, name: f.name }));
                        }
                    }}
                />

                {busyStage.active ? (
                    <div className="px-overlay">
                        <div style={{ width: 'min(380px, 92%)', padding: 22, borderRadius: 18, background: 'var(--px-panel)', border: '1px solid var(--px-line)', display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'center' }}>
                            <Loader2 size={24} className="px-spin" style={{ margin: '0 auto' }} />
                            <strong style={{ fontSize: 13 }}>{busyStage.text}</strong>
                            <button type="button" className="px-btn" style={{ alignSelf: 'center' }} onClick={() => { abortRef.current?.abort(); setBusyStage({ active: false, text: '', progress: 0 }); }}>取消</button>
                        </div>
                    </div>
                ) : null}

                {pickerMode ? (
                    <div className="px-overlay" onClick={() => setPickerMode(null)}>
                        <div className="px-modal" onClick={(e) => e.stopPropagation()}>
                            <div className="px-modal-head">
                                <span>{pickerMode === 'canvas' ? '从当前画布选择海报图片' : '从生成历史选择海报图片'}</span>
                                <div style={{ display: 'flex', gap: 6 }}>
                                    <button type="button" className="px-btn" onClick={() => setPickerMode(pickerMode === 'canvas' ? 'history' : 'canvas')}>
                                        切换到{pickerMode === 'canvas' ? '历史记录' : '画布图片'}
                                    </button>
                                    <button type="button" className="px-mini-btn" onClick={() => setPickerMode(null)}><X size={15} /></button>
                                </div>
                            </div>
                            <div className="px-modal-body">
                                {pickerAssets.length ? (
                                    <div className="px-asset-grid">
                                        {pickerAssets.slice(0, 60).map((asset) => {
                                            const h = pickerMode === 'history' ? historyRecords.find((item) => item.id === asset.id) : undefined;
                                            return (
                                                <button key={asset.id} type="button" className="px-asset-card" onClick={() => void handlePickAsset(asset)}>
                                                    {h ? <StudioGenerationMedia entry={studioHistoryImageEntry(h)} /> : <img src={asset.thumbnail || ''} alt={asset.name} />}
                                                    <span>{asset.name || '未命名图片'}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p style={{ textAlign: 'center', color: 'var(--px-muted)', margin: '24px 0' }}>暂无可选图片。</p>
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
