import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type Dispatch,
    type SetStateAction,
} from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowLeft,
    ArrowUpRight,
    ChevronRight,
    Download,
    Eye,
    EyeOff,
    Image as ImageIcon,
    Layers,
    Loader2,
    MessageSquare,
    Paintbrush,
    Play,
    Plus,
    Redo2,
    Send,
    Sliders,
    Sparkles,
    Square,
    Trash2,
    Undo2,
    Upload,
    WandSparkles,
    X,
} from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import { getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { StudioPromptReferencePreview } from '../../app/studioShell/StudioPromptReferencePreview';
import { PromptInputWithTags } from '../../components/nodes/genImageVideo/PromptInputWithTags';
import {
    PROMPT_REFERENCE_TOKEN_REGEX,
    parsePromptReferenceTokenPosition,
    type PromptReferenceDisplayItem,
} from '../../utils/referenceStripAtTag';
import {
    motionCanvasAssets,
    motionHistoryAsset,
    readMotionAssetFile,
    type MotionAsset,
} from '../../app/studioShell/studioMotionAssets';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { useSavedApiKeys } from '../../hooks/useSavedApiKeys';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { CanvasNode, HistoryItem } from '../../types';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import {
    ensureHistorySqliteMigrated,
    filterDeletedHistoryItems,
    loadAllHistoryPages,
    persistHistoryToStorage,
} from '../../utils/historyPersistence';
import { createHistoryTimeFields } from '../../utils/historySort';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import {
    isPlatformSyncedSavedApiKey,
    platformGroupForSavedApiKey,
    savedApiKeyIdFromPlatformGroup,
} from '../../utils/savedApiKeys';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { withToolVisionChatModels } from '../../utils/toolVisionModels';
import { storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { openPhotoCraft } from '../photocraft/session';
import {
    DEFAULT_MAP_DPI,
    MAP_BORDER_DRAFT_KEY,
    MAX_BORDER_MAP_PIXELS,
    MAX_BORDER_MAP_SIDE,
    expandCanvasState,
    formatPhysicalSizeCm,
    normalizeOutOfBoundsRegion,
    parseMapBorderDraft,
    readImageDpi,
    shiftRegionsAndPatches,
    type MapBorderCanvasState,
    type MapBorderChatMessage,
    type MapBorderDraft,
    type MapBorderLlmSuggestion,
    type MapBorderPatchLayer,
    type MapBorderPoint,
    type MapBorderRect,
    type MapBorderRefImage,
    type MapBorderRegion,
    type MapBorderTool,
    type MapVisualProfile,
} from './mapBorderExpand';
import {
    analyzeMapVisualProfile,
    exportCompositePngWithDpi,
    exportMapBorderLayeredPsd,
    reapplyPatchFeatherRuntime,
    renderAnnotatedMapForVision,
    renderCompositeCanvas,
    runMapBorderVisionChat,
    runRegionBorderGenerate,
} from './mapBorderExpandRuntime';
import MapBorderStage from './MapBorderStage';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './mapBorderExpand.css';

interface UndoSnapshot {
    canvasState: MapBorderCanvasState | null;
    regions: MapBorderRegion[];
    patches: MapBorderPatchLayer[];
    selectedRegionId: string;
    activePatchId: string;
}

const errorText = (error: unknown) =>
    sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));

const loadDraft = (): MapBorderDraft => {
    try {
        return parseMapBorderDraft(localStorage.getItem(teachingDraftKey(MAP_BORDER_DRAFT_KEY)));
    } catch {
        return parseMapBorderDraft(null);
    }
};

export default function MapBorderExpandWorkspace({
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
    useUiLanguage();
    useOpenRouterSendPlatform();
    const { isDark } = useStudioContentTheme();
    const savedKeys = useSavedApiKeys().filter((key) => !isPlatformSyncedSavedApiKey(key));

    const [revision, setRevision] = useState(0);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [draft, setDraft] = useState<MapBorderDraft>(loadDraft);
    const [sidebarTab, setSidebarTab] = useState<'edit' | 'chat'>('edit');

    // Document state
    const [mapName, setMapName] = useState('');
    const [baseCanvas, setBaseCanvas] = useState<HTMLCanvasElement | null>(null);
    const [canvasState, setCanvasState] = useState<MapBorderCanvasState | null>(null);
    const [regions, setRegions] = useState<MapBorderRegion[]>([]);
    const [selectedRegionId, setSelectedRegionId] = useState('');
    const [patches, setPatches] = useState<MapBorderPatchLayer[]>([]);
    const [activePatchId, setActivePatchId] = useState('');

    // PS Tools state
    const [tool, setTool] = useState<MapBorderTool>('select');
    const [showRegions, setShowRegions] = useState(true);
    const [brushSize, setBrushSize] = useState(44);
    const [brushFeather, setBrushFeather] = useState(75);
    const [aspectLock, setAspectLock] = useState('free');
    const [expandStepPx, setExpandStepPx] = useState(256);

    // Undo/Redo stacks
    const [past, setPast] = useState<UndoSnapshot[]>([]);
    const [future, setFuture] = useState<UndoSnapshot[]>([]);

    // Async execution state
    const [busy, setBusy] = useState('');
    const [progress, setProgress] = useState(0);
    const [generatingRegionId, setGeneratingRegionId] = useState<string | null>(null);
    const [notice, setNotice] = useState('');

    // Picker dialog (supports picking base map OR region reference material)
    const [pickerOpen, setPickerOpen] = useState(false);
    const [pickerMode, setPickerMode] = useState<'map' | 'region-ref'>('map');
    const [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [query, setQuery] = useState('');

    // LLM Vision Chat & Auto Visual Profile state
    const [visualProfile, setVisualProfile] = useState<MapVisualProfile | null>(null);
    const [analyzingVisual, setAnalyzingVisual] = useState(false);
    const [analyzeError, setAnalyzeError] = useState('');
    const [chatMessages, setChatMessages] = useState<MapBorderChatMessage[]>([]);
    const [chatInput, setChatInput] = useState('');
    const [attachMapImage, setAttachMapImage] = useState(true);
    const [chatStreaming, setChatStreaming] = useState(false);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const refFileInputRef = useRef<HTMLInputElement>(null);
    const promptEditorRef = useRef<HTMLDivElement>(null);
    const dialogRef = useRef<HTMLDialogElement>(null);
    const featherJobSeqRef = useRef(new Map<string, number>());
    const chatScrollRef = useRef<HTMLDivElement>(null);
    const abortRef = useRef<AbortController | null>(null);
    const chatAbortRef = useRef<AbortController | null>(null);
    const analyzeAbortRef = useRef<AbortController | null>(null);
    const lockRef = useRef(false);
    const aliveRef = useRef(true);
    const ownerRef = useRef(`map-border-expand-${crypto.randomUUID()}`);

    const stateRef = useRef({ canvasState, regions, patches, selectedRegionId, activePatchId });
    stateRef.current = { canvasState, regions, patches, selectedRegionId, activePatchId };

    useEffect(() => {
        aliveRef.current = true;
        const refresh = () => setRevision((v) => v + 1);
        const unsubscribe = apiConfigManager.subscribe(refresh);
        return () => {
            aliveRef.current = false;
            abortRef.current?.abort();
            chatAbortRef.current?.abort();
            analyzeAbortRef.current?.abort();
            setStudioBusy('canvas', ownerRef.current, false);
            unsubscribe();
        };
    }, []);

    useEffect(() => {
        try {
            localStorage.setItem(teachingDraftKey(MAP_BORDER_DRAFT_KEY), JSON.stringify(draft));
        } catch {
            // Ignore quota errors for draft settings
        }
    }, [draft]);

    useEffect(() => {
        if (!host) {
            setPickerOpen(false);
            setActiveDropdown(null);
        }
    }, [host]);

    useEffect(() => {
        if (pickerOpen && host) dialogRef.current?.showModal();
        else dialogRef.current?.close();
    }, [pickerOpen, host]);

    useEffect(() => {
        if (!pickerOpen) return;
        let current = true;
        setLoadingHistory(true);
        setQuery('');
        void loadAllHistoryPages({ mediaType: 'image' })
            .then((page) => {
                if (current) setOlder(page.items);
            })
            .catch((e) => {
                if (current) setNotice(errorText(e));
            })
            .finally(() => {
                if (current) setLoadingHistory(false);
            });
        return () => {
            current = false;
        };
    }, [pickerOpen]);

    useEffect(() => {
        if (chatScrollRef.current) {
            chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
        }
    }, [chatMessages]);

    // Models
    const imageModels = useMemo(
        () => buildEditImageConfigList(apiConfigs.filter((c) => c.enabled !== false)),
        [apiConfigs, revision],
    );
    const imageConfig = imageModels.find((m) => m.id === draft.imageModelId) || imageModels[0];
    const ratios = imageConfig?.ratios?.length ? imageConfig.ratios : getRatiosForModel(imageConfig?.id || '');
    const resolutions = imageConfig?.resolutions?.length
        ? imageConfig.resolutions
        : getResolutionsForModel(imageConfig?.id || '');
    const resolution = resolutions.includes(draft.resolution)
        ? draft.resolution
        : resolutions.includes('2K')
            ? '2K'
            : resolutions[0] || '2K';
    const selectedKeyId = draft.savedApiKeyId || savedApiKeyIdFromPlatformGroup(draft.imageGroup);
    const imageKeyValue = selectedKeyId
        ? platformGroupForSavedApiKey(selectedKeyId)
        : draft.imageGroup === 'auto'
            ? PLATFORM_GROUP_AUTO
            : draft.imageGroup;

    const chatModels = useMemo(
        () =>
            withToolVisionChatModels(
                apiConfigManager.getConfigsByType('Chat').filter((c) => c.enabled !== false),
                [draft.chatModelId],
                { requireImages: true },
            ),
        [revision, draft.chatModelId],
    );
    const chatConfig = chatModels.find((m) => m.id === draft.chatModelId) || chatModels[0];

    const records = useMemo(
        () =>
            filterHistoryByCurrentStorageMode(
                filterDeletedHistoryItems([...new Map([...older, ...history].map((item) => [item.id, item])).values()]),
            )
                .filter((item) => item.type === 'image' && item.status === 'completed')
                .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
        [older, history],
    );

    const assets = useMemo(
        () =>
            (sourceTab === 'canvas'
                ? motionCanvasAssets(pickerOpen ? getCanvasNodes() : [], 'image')
                : records.map(motionHistoryAsset)
            ).filter((a) => a.name.toLowerCase().includes(query.toLowerCase())),
        [sourceTab, pickerOpen, getCanvasNodes, records, query],
    );

    const patchDraft = (value: Partial<MapBorderDraft>) => setDraft((prev) => ({ ...prev, ...value }));

    const captureSnapshot = useCallback((): UndoSnapshot => {
        const cur = stateRef.current;
        return {
            canvasState: cur.canvasState ? { ...cur.canvasState } : null,
            regions: cur.regions.map((r) => ({ ...r, points: r.points?.map((p) => ({ ...p })) })),
            patches: cur.patches.map((p) => ({ ...p })),
            selectedRegionId: cur.selectedRegionId,
            activePatchId: cur.activePatchId,
        };
    }, []);

    const pushUndo = useCallback(() => {
        setPast((prev) => [...prev.slice(-29), captureSnapshot()]);
        setFuture([]);
    }, [captureSnapshot]);

    const undo = useCallback(() => {
        if (lockRef.current) return;
        setPast((prev) => {
            const snap = prev[prev.length - 1];
            if (!snap) return prev;
            setFuture((f) => [captureSnapshot(), ...f].slice(0, 30));
            setCanvasState(snap.canvasState);
            setRegions(snap.regions);
            setPatches(snap.patches);
            setSelectedRegionId(snap.selectedRegionId);
            setActivePatchId(snap.activePatchId);
            return prev.slice(0, -1);
        });
    }, [captureSnapshot]);

    const redo = useCallback(() => {
        if (lockRef.current) return;
        setFuture((prev) => {
            const snap = prev[0];
            if (!snap) return prev;
            setPast((p) => [...p, captureSnapshot()].slice(-30));
            setCanvasState(snap.canvasState);
            setRegions(snap.regions);
            setPatches(snap.patches);
            setSelectedRegionId(snap.selectedRegionId);
            setActivePatchId(snap.activePatchId);
            return prev.slice(1);
        });
    }, [captureSnapshot]);

    const beginBusy = (message: string) => {
        if (lockRef.current) return false;
        if (isStorageTransactionActive()) {
            setNotice('存储目录切换中，请稍后再试。');
            return false;
        }
        lockRef.current = true;
        setBusy(message);
        setNotice('');
        setActiveDropdown(null);
        setStudioBusy('canvas', ownerRef.current, true);
        return true;
    };

    const endBusy = () => {
        lockRef.current = false;
        setStudioBusy('canvas', ownerRef.current, false);
        if (aliveRef.current) {
            setBusy('');
            setGeneratingRegionId(null);
            setProgress(0);
        }
    };

    const runAutoVisualAnalysis = useCallback(
        async (
            targetBase: HTMLCanvasElement,
            targetState: MapBorderCanvasState,
            targetPatches: MapBorderPatchLayer[],
            silent = false,
        ): Promise<MapVisualProfile | null> => {
            if (!chatConfig) {
                if (!silent) setAnalyzeError('请先在「AI 对话」选择可用的看图对话模型。');
                return null;
            }
            analyzeAbortRef.current?.abort();
            const controller = new AbortController();
            analyzeAbortRef.current = controller;
            setAnalyzingVisual(true);
            setAnalyzeError('');
            try {
                const profile = await analyzeMapVisualProfile({
                    baseCanvas: targetBase,
                    canvasState: targetState,
                    patches: targetPatches,
                    config: chatConfig,
                    chatGroup: draft.chatGroup,
                    signal: controller.signal,
                });
                if (!aliveRef.current || controller.signal.aborted) return null;
                setVisualProfile(profile);
                if (profile.styleLock) {
                    patchDraft({ styleLock: profile.styleLock });
                }
                return profile;
            } catch (error) {
                if (!aliveRef.current || controller.signal.aborted) return null;
                const msg = errorText(error);
                setAnalyzeError(msg);
                if (!silent) setNotice(msg);
                return null;
            } finally {
                if (analyzeAbortRef.current === controller) analyzeAbortRef.current = null;
                if (aliveRef.current) setAnalyzingVisual(false);
            }
        },
        [chatConfig, draft.chatGroup],
    );

    const importImageFile = async (file: File) => {
        if (!beginBusy('正在解析原图与 DPI…')) return;
        try {
            if (!/^image\/(png|jpeg|webp)$/i.test(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
                throw new Error('请选择 PNG、JPG 或 WebP 地图图片。');
            }
            const buffer = await file.arrayBuffer();
            const parsedDpi = readImageDpi(buffer);
            const bitmap = await createImageBitmap(new Blob([buffer], { type: file.type || 'image/png' }));
            try {
                if (bitmap.width > MAX_BORDER_MAP_SIDE || bitmap.height > MAX_BORDER_MAP_SIDE) {
                    throw new Error(`地图单边（${bitmap.width}×${bitmap.height}）超过浏览器画布上限 ${MAX_BORDER_MAP_SIDE} px。`);
                }
                if (bitmap.width * bitmap.height > MAX_BORDER_MAP_PIXELS) {
                    throw new Error('地图总像素超过浏览器 2D 画布上限。');
                }
                const canvas = document.createElement('canvas');
                canvas.width = bitmap.width;
                canvas.height = bitmap.height;
                const ctx = canvas.getContext('2d');
                if (!ctx) throw new Error('无法创建画布上下文（图片过大或显存不足）。');
                ctx.drawImage(bitmap, 0, 0);

                if (!aliveRef.current) return;
                const dpi = parsedDpi ?? draft.dpi ?? DEFAULT_MAP_DPI;
                const nextState: MapBorderCanvasState = {
                    width: bitmap.width,
                    height: bitmap.height,
                    baseX: 0,
                    baseY: 0,
                    baseWidth: bitmap.width,
                    baseHeight: bitmap.height,
                    dpi,
                    dpiSource: parsedDpi ? 'file' : 'default',
                    gridSnap: draft.gridSnap,
                };
                setBaseCanvas(canvas);
                setMapName(file.name.replace(/\.[^.]+$/, '') || '游戏地图');
                setCanvasState(nextState);
                setRegions([]);
                setPatches([]);
                setSelectedRegionId('');
                setActivePatchId('');
                setVisualProfile(null);
                setAnalyzeError('');
                setPast([]);
                setFuture([]);
                setPickerOpen(false);
                setNotice(
                    parsedDpi
                        ? `已载入 ${bitmap.width}×${bitmap.height} px · ${parsedDpi} DPI`
                        : `已载入 ${bitmap.width}×${bitmap.height} px · ${dpi} DPI`,
                );
                // Automatically ask Vision LLM to analyze angle, composition & color palette in background
                if (chatConfig) {
                    void runAutoVisualAnalysis(canvas, nextState, [], true);
                }
            } finally {
                bitmap.close();
            }
        } catch (error) {
            if (aliveRef.current) setNotice(errorText(error));
        } finally {
            endBusy();
        }
    };

    // Global keyboard shortcuts & Ctrl+V paste
    useEffect(() => {
        if (!host) return;
        const onKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            const typing = !!target && (/INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable);
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
                e.preventDefault();
                if (e.shiftKey) redo();
                else undo();
                return;
            }
            if (typing || lockRef.current) return;
            const key = e.key.toLowerCase();
            if (key === 'm') setTool('select');
            else if (key === 'p') setTool('pen');
            else if (key === 'l') setTool('lasso');
            else if (key === 'c') setTool('expand');
            else if (key === 'v') setTool('pan');
            else if (key === 'h') setShowRegions((v) => !v);
            else if (key === 'e' && stateRef.current.activePatchId) setTool('erase');
            else if (key === 'b' && stateRef.current.activePatchId) setTool('restore');
        };
        const onPaste = (e: ClipboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (target && (/INPUT|TEXTAREA/.test(target.tagName) || target.isContentEditable)) return;
            const file = Array.from(e.clipboardData?.files || []).find((item) => item.type.startsWith('image/'));
            if (!file || lockRef.current) return;
            e.preventDefault();
            void importImageFile(file);
        };
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('paste', onPaste);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('paste', onPaste);
        };
    }, [host, undo, redo]);

    const readReferenceDataUrl = async (file: File): Promise<MapBorderRefImage> => {
        const bitmap = await createImageBitmap(file);
        try {
            const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('无法读取参考图。');
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/png');
            canvas.width = canvas.height = 1;
            return { id: crypto.randomUUID(), name: file.name || '参考素材', dataUrl };
        } finally {
            bitmap.close();
        }
    };

    const addRegionReferenceFiles = async (regionId: string, files: File[]) => {
        if (!files.length) return;
        try {
            const added = await Promise.all(files.slice(0, 4).map(readReferenceDataUrl));
            if (!aliveRef.current) return;
            setRegions((prev) =>
                prev.map((r) => {
                    if (r.id !== regionId) return r;
                    const existingCount = r.references?.length || 0;
                    const nextRefs = [...(r.references || []), ...added].slice(0, 4);
                    // Automatically insert @1 / @2 pill tags for newly added reference images
                    const newTags: string[] = [];
                    for (let pos = existingCount + 1; pos <= nextRefs.length; pos++) {
                        const tag = `@${pos}`;
                        if (!new RegExp(`@(?:图片|img)?${pos}(?!\\d)`, 'i').test(r.prompt)) {
                            newTags.push(tag);
                        }
                    }
                    const nextPrompt = newTags.length
                        ? `${r.prompt}${r.prompt.trim() && !/\s$/.test(r.prompt) ? ' ' : ''}${newTags.join(' ')} `
                        : r.prompt;
                    return { ...r, references: nextRefs, prompt: nextPrompt };
                }),
            );
            setNotice(`已添加 ${added.length} 张参考素材，可在提示词中用 @1 @2 引用`);
        } catch (error) {
            if (aliveRef.current) setNotice(errorText(error));
        }
    };

    const insertRegionRefTag = (regionId: string, position1Based: number) => {
        setRegions((prev) =>
            prev.map((r) => {
                if (r.id !== regionId) return r;
                const sep = r.prompt.trim() && !/\s$/.test(r.prompt) ? ' ' : '';
                return { ...r, prompt: `${r.prompt}${sep}@${position1Based} ` };
            }),
        );
    };

    const removeRegionRefAt = (regionId: string, removeIdx0: number) => {
        const removedPos = removeIdx0 + 1;
        setRegions((prev) =>
            prev.map((r) => {
                if (r.id !== regionId) return r;
                const nextRefs = (r.references || []).filter((_, i) => i !== removeIdx0);
                const nextPrompt = r.prompt
                    .replace(PROMPT_REFERENCE_TOKEN_REGEX, (token) => {
                        const pos = parsePromptReferenceTokenPosition(token);
                        if (!pos) return token;
                        if (pos === removedPos) return '';
                        return pos > removedPos ? `@${pos - 1}` : token;
                    })
                    .replace(/[ \t]{2,}/g, ' ')
                    .trimStart();
                return { ...r, references: nextRefs, prompt: nextPrompt };
            }),
        );
    };

    const pickAsset = async (asset: MotionAsset) => {
        if (lockRef.current) return;
        try {
            const file = await readMotionAssetFile(asset);
            if (!aliveRef.current) return;
            if (pickerMode === 'region-ref' && selectedRegionId) {
                setPickerOpen(false);
                await addRegionReferenceFiles(selectedRegionId, [file]);
            } else {
                await importImageFile(file);
            }
        } catch (error) {
            if (aliveRef.current) setNotice(errorText(error));
        }
    };

    /** 生成后实时重算单个补丁图层的羽化程度（毫秒级非破坏性刷新）。 */
    const updatePatchLiveFeather = useCallback((patchId: string, nextFeatherPx: number) => {
        const clamped = Math.max(0, Math.min(160, Math.round(nextFeatherPx)));
        const seq = (featherJobSeqRef.current.get(patchId) || 0) + 1;
        featherJobSeqRef.current.set(patchId, seq);

        const targetPatch = stateRef.current.patches.find((p) => p.id === patchId);
        if (!targetPatch) return;
        setPatches((prev) => prev.map((p) => (p.id === patchId ? { ...p, featherPx: clamped } : p)));
        if (!targetPatch.rawDataUrl) return;

        void reapplyPatchFeatherRuntime(targetPatch, clamped)
            .then((nextDataUrl) => {
                if (!aliveRef.current || featherJobSeqRef.current.get(patchId) !== seq) return;
                setPatches((prev) =>
                    prev.map((p) => (p.id === patchId ? { ...p, dataUrl: nextDataUrl, featherPx: clamped } : p)),
                );
            })
            .catch(() => {
                // Keep existing patch preview if live re-feather fails
            });
    }, []);

    /** 拖动选区「边缘羽化」时，同时更新选区参数并实时刷新该选区已生成的补丁图层！ */
    const handleRegionFeatherChange = useCallback(
        (regionId: string, nextFeatherPx: number) => {
            const clamped = Math.max(0, Math.min(160, Math.round(nextFeatherPx)));
            setRegions((prev) => prev.map((r) => (r.id === regionId ? { ...r, featherPx: clamped } : r)));
            const linkedPatches = stateRef.current.patches.filter(
                (p) => p.regionId === regionId && p.rawDataUrl,
            );
            for (const patch of linkedPatches) {
                updatePatchLiveFeather(patch.id, clamped);
            }
        },
        [updatePatchLiveFeather],
    );

    const handleExpandCanvas = useCallback(
        (delta: { top?: number; right?: number; bottom?: number; left?: number }) => {
            if (!canvasState || lockRef.current) return;
            const expanded = expandCanvasState(canvasState, delta);
            if (expanded.error) {
                setNotice(expanded.error);
                return;
            }
            pushUndo();
            const shifted = shiftRegionsAndPatches(
                regions,
                patches,
                expanded.shiftX,
                expanded.shiftY,
                expanded.canvas.width,
                expanded.canvas.height,
            );
            setCanvasState(expanded.canvas);
            setRegions(shifted.regions);
            setPatches(shifted.patches);
            setNotice(`画布更新为 ${expanded.canvas.width} × ${expanded.canvas.height} px`);
        },
        [canvasState, regions, patches, pushUndo],
    );

    const handleResetCanvasBounds = () => {
        if (!canvasState || lockRef.current) return;
        pushUndo();
        const shiftX = -canvasState.baseX;
        const shiftY = -canvasState.baseY;
        const nextCanvas: MapBorderCanvasState = {
            ...canvasState,
            width: canvasState.baseWidth,
            height: canvasState.baseHeight,
            baseX: 0,
            baseY: 0,
        };
        const shifted = shiftRegionsAndPatches(regions, patches, shiftX, shiftY, nextCanvas.width, nextCanvas.height);
        setCanvasState(nextCanvas);
        setRegions(shifted.regions);
        setPatches(shifted.patches);
        setNotice('已还原原图尺寸');
    };

    const handleCreateRegion = useCallback(
        (rect: MapBorderRect, points?: MapBorderPoint[]) => {
            if (lockRef.current || !canvasState) return;
            const { expandDelta, normalizedRect, normalizedPoints, needsExpand } = normalizeOutOfBoundsRegion(
                rect,
                canvasState,
                points,
            );
            let nextCanvas = canvasState;
            let baseRegions = regions;
            let basePatches = patches;

            if (needsExpand) {
                const expanded = expandCanvasState(canvasState, expandDelta);
                if (expanded.error) {
                    setNotice(expanded.error);
                    return;
                }
                const shifted = shiftRegionsAndPatches(
                    regions,
                    patches,
                    expanded.shiftX,
                    expanded.shiftY,
                    expanded.canvas.width,
                    expanded.canvas.height,
                );
                nextCanvas = expanded.canvas;
                baseRegions = shifted.regions;
                basePatches = shifted.patches;
            }

            pushUndo();
            const id = crypto.randomUUID();
            const nextIndex = baseRegions.length + 1;
            const isPoly = !!normalizedPoints && normalizedPoints.length >= 3;
            const created: MapBorderRegion = {
                id,
                label: `选区 #${nextIndex}`,
                shape: isPoly ? 'polygon' : 'rect',
                points: isPoly ? normalizedPoints : undefined,
                ...normalizedRect,
                prompt: '',
                featherPx: draft.defaultFeatherPx,
                contextPx: draft.defaultContextPx,
                colorMatch: draft.defaultColorMatch,
                lockPixels: true,
                status: 'idle',
            };
            if (needsExpand) {
                setCanvasState(nextCanvas);
                setPatches(basePatches);
                setNotice(`选区超出原边界，画布已自动扩展至 ${nextCanvas.width} × ${nextCanvas.height} px`);
            }
            setRegions([...baseRegions, created]);
            setSelectedRegionId(id);
            setShowRegions(true);
        },
        [canvasState, regions, patches, draft.defaultFeatherPx, draft.defaultContextPx, draft.defaultColorMatch, pushUndo],
    );

    const handleUpdateRegionRect = useCallback((id: string, rect: MapBorderRect, points?: MapBorderPoint[]) => {
        setRegions((prev) =>
            prev.map((r) => (r.id === id ? { ...r, ...rect, ...(points ? { points } : {}) } : r)),
        );
    }, []);

    const handleCommitRegionRect = useCallback(
        (id: string, rect: MapBorderRect, points?: MapBorderPoint[]) => {
            const cur = stateRef.current;
            if (!cur.canvasState) return;
            const { expandDelta, normalizedRect, normalizedPoints, needsExpand } = normalizeOutOfBoundsRegion(
                rect,
                cur.canvasState,
                points,
            );
            if (!needsExpand) {
                setRegions((prev) =>
                    prev.map((r) =>
                        r.id === id
                            ? { ...r, ...normalizedRect, ...(normalizedPoints ? { points: normalizedPoints } : {}) }
                            : r,
                    ),
                );
                return;
            }
            const expanded = expandCanvasState(cur.canvasState, expandDelta);
            if (expanded.error) {
                setNotice(expanded.error);
                return;
            }
            const othersShifted = shiftRegionsAndPatches(
                cur.regions.filter((r) => r.id !== id),
                cur.patches,
                expanded.shiftX,
                expanded.shiftY,
                expanded.canvas.width,
                expanded.canvas.height,
            );
            const target = cur.regions.find((r) => r.id === id);
            const mergedRegions = cur.regions.map((r) => {
                if (r.id === id) {
                    return { ...r, ...normalizedRect, ...(normalizedPoints ? { points: normalizedPoints } : {}) };
                }
                return othersShifted.regions.find((o) => o.id === r.id) || r;
            });
            setCanvasState(expanded.canvas);
            setPatches(othersShifted.patches);
            setRegions(target ? mergedRegions : othersShifted.regions);
            setNotice(`选区越界已自动扩展画布至 ${expanded.canvas.width} × ${expanded.canvas.height} px`);
        },
        [],
    );

    const handlePatchRegion = (id: string, patch: Partial<MapBorderRegion>) => {
        setRegions((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    };

    const handleDeleteRegion = useCallback(
        (id: string) => {
            if (lockRef.current) return;
            pushUndo();
            setRegions((prev) => {
                const next = prev.filter((r) => r.id !== id);
                if (selectedRegionId === id) setSelectedRegionId(next[0]?.id || '');
                return next;
            });
        },
        [selectedRegionId, pushUndo],
    );

    const handleUpdatePatchMask = useCallback((patchId: string, maskDataUrl: string) => {
        setPatches((prev) => prev.map((p) => (p.id === patchId ? { ...p, maskDataUrl } : p)));
    }, []);

    const handleFlattenPatchesToBase = async () => {
        if (!baseCanvas || !canvasState || !patches.length || !beginBusy('正在合并图层…')) return;
        try {
            const composite = await renderCompositeCanvas(baseCanvas, canvasState, patches);
            if (!aliveRef.current) return;
            pushUndo();
            setBaseCanvas(composite);
            setCanvasState({
                ...canvasState,
                baseX: 0,
                baseY: 0,
                baseWidth: composite.width,
                baseHeight: composite.height,
            });
            setPatches([]);
            setActivePatchId('');
            setNotice('已合并全部补丁到底图');
        } catch (error) {
            if (aliveRef.current) setNotice(errorText(error));
        } finally {
            endBusy();
        }
    };

    const runGenerateRegions = async (targetRegions: MapBorderRegion[]) => {
        if (!baseCanvas || !canvasState) {
            setNotice('请先导入一张游戏地图。');
            return;
        }
        if (!targetRegions.length) {
            setNotice('请先在画布上框选区域。');
            return;
        }
        if (!imageConfig) {
            setNotice('请先启用至少一个图像模型。');
            return;
        }
        if (selectedKeyId && !savedKeys.some((k) => k.id === selectedKeyId)) {
            setNotice('当前 API Key 已不可用，请重新选择。');
            return;
        }

        if (!beginBusy(`正在生成 ${targetRegions.length} 个选区…`)) return;
        const controller = new AbortController();
        abortRef.current = controller;

        let workingPatches = [...patches];
        let completedCount = 0;
        let savedRegionCount = 0;
        let lastSaveError = '';
        let activeProfile = visualProfile;

        try {
            // If visual angle/color hasn't been analyzed yet and a Vision LLM is configured, analyze automatically first!
            if (!activeProfile && chatConfig) {
                setBusy('AI 正在识别原图角度与色彩…');
                activeProfile = await analyzeMapVisualProfile({
                    baseCanvas,
                    canvasState,
                    patches: workingPatches,
                    config: chatConfig,
                    chatGroup: draft.chatGroup,
                    signal: controller.signal,
                }).catch(() => null);
                if (activeProfile && aliveRef.current) {
                    setVisualProfile(activeProfile);
                    if (activeProfile.styleLock) patchDraft({ styleLock: activeProfile.styleLock });
                }
            }

            pushUndo();
            for (let i = 0; i < targetRegions.length; i++) {
                controller.signal.throwIfAborted();
                const region = targetRegions[i];
                setGeneratingRegionId(region.id);
                setBusy(`生成 ${region.label} (${i + 1}/${targetRegions.length})…`);
                handlePatchRegion(region.id, { status: 'generating', error: undefined });

                const result = await runRegionBorderGenerate({
                    baseCanvas,
                    patches: workingPatches,
                    canvasState,
                    region,
                    view: draft.view,
                    borderPreset: draft.borderPreset,
                    styleLock: draft.styleLock || activeProfile?.styleLock || '',
                    visualProfile: activeProfile,
                    useGlobalStyleRef: draft.useGlobalStyleRef,
                    config: imageConfig,
                    chatConfig,
                    chatGroup: draft.chatGroup,
                    ratios,
                    resolution,
                    platformGroup: draft.imageGroup,
                    savedApiKeyId: selectedKeyId || undefined,
                    runEditImage,
                    signal: controller.signal,
                    onStatus: (msg) => {
                        if (aliveRef.current && !controller.signal.aborted) setBusy(msg);
                    },
                    onProgress: (value) => {
                        if (!aliveRef.current || controller.signal.aborted) return;
                        const overall = ((i + value / 100) / targetRegions.length) * 100;
                        setProgress(Math.round(overall));
                    },
                });

                if (!aliveRef.current || controller.signal.aborted) return;
                workingPatches = [...workingPatches, result.patch];
                completedCount++;
                setPatches(workingPatches);
                setActivePatchId(result.patch.id);
                handlePatchRegion(region.id, {
                    status: 'done',
                    seamDelta: result.seamDelta,
                });

                // Save ONLY the standalone generated region image to SQLite material library
                setBusy(`正在将 ${region.label} 回图写入素材库…`);
                try {
                    const savedItem = await buildRegionHistoryItemAndStore(
                        region,
                        result.regionAsset,
                        workingPatches.length,
                    );
                    if (aliveRef.current) {
                        setHistory((prev) => [savedItem, ...prev.filter((old) => old.id !== savedItem.id)]);
                        await persistHistoryToStorage([savedItem], { force: true });
                        savedRegionCount++;
                    }
                } catch (saveErr) {
                    lastSaveError = errorText(saveErr);
                }
            }

            if (aliveRef.current && completedCount > 0) {
                if (savedRegionCount === completedCount) {
                    setNotice(`已完成 ${completedCount} 个选区生成，单独选区回图已存入素材库`);
                } else if (savedRegionCount > 0) {
                    setNotice(`已完成 ${completedCount} 个选区，${savedRegionCount} 张回图已入库（部分失败：${lastSaveError}）`);
                } else {
                    setNotice(`已拼回画布，但选区回图写入素材库失败：${lastSaveError}`);
                }
            }
        } catch (error) {
            if (controller.signal.aborted) {
                if (aliveRef.current) setNotice(`已停止生成（已保留 ${completedCount} 个结果）`);
            } else {
                const msg = errorText(error);
                if (generatingRegionId) handlePatchRegion(generatingRegionId, { status: 'error', error: msg });
                if (aliveRef.current) setNotice(msg);
            }
        } finally {
            abortRef.current = null;
            endBusy();
        }
    };

    const buildRegionHistoryItemAndStore = async (
        region: MapBorderRegion,
        regionAsset: { blob: Blob; thumbnail: Blob; width: number; height: number },
        patchCount: number,
    ): Promise<HistoryItem> => {
        if (!canvasState) throw new Error('画布为空。');
        await ensureHistorySqliteMigrated();
        const id = crypto.randomUUID();
        const safeMapName = mapName || '游戏地图';
        const media = await storeMatteMedia(
            regionAsset.blob,
            `${safeMapName}-${region.label}-${regionAsset.width}x${regionAsset.height}.png`,
            id,
            regionAsset.width,
            regionAsset.height,
            regionAsset.thumbnail,
        );
        const promptSummary = region.prompt.trim()
            ? `${region.label} · ${region.prompt.trim()}`
            : `地图局部生成 · ${region.label} (${regionAsset.width}×${regionAsset.height}px)`;
        return {
            id,
            type: 'image',
            status: 'completed',
            progress: 100,
            url: media.url,
            originalUrl: media.url || undefined,
            thumbnailUrl: media.thumbnailUrl,
            _assetId: media.assetId,
            _ossRemoteUrl: media.assetId ? undefined : media.url,
            _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl,
            _globalOssUrlOnly: !media.assetId,
            ossUploaded: !media.assetId,
            width: regionAsset.width,
            height: regionAsset.height,
            prompt: promptSummary,
            modelName: imageConfig?.modelName || '地图延展重绘',
            studioTool: 'map-border-expand',
            apiConfig: imageConfig
                ? {
                      modelId: imageConfig.id,
                      baseUrl: apiConfigManager.getResolvedModelBaseUrl(imageConfig.id),
                      apiKey: '',
                  }
                : undefined,
            mapBorderExpand: {
                name: `${safeMapName} · ${region.label}`,
                canvas: { ...canvasState },
                view: draft.view,
                borderPreset: draft.borderPreset,
                styleLock: draft.styleLock,
                regionCount: regions.length,
                patchCount,
                operation: `选区回图 · ${region.label}`,
            },
            ...teachingTag(),
            ...createHistoryTimeFields(),
        };
    };

    const buildHistoryItemAndStore = async (
        operation: string,
        overridePatches?: MapBorderPatchLayer[],
    ): Promise<HistoryItem> => {
        if (!baseCanvas || !canvasState) throw new Error('画布为空。');
        const activePatches = overridePatches ?? patches;
        const composite = await renderCompositeCanvas(baseCanvas, canvasState, activePatches);
        try {
            const { blob, thumbnail } = await exportCompositePngWithDpi(composite, canvasState.dpi);
            const id = crypto.randomUUID();
            const media = await storeMatteMedia(
                blob,
                `${mapName || '游戏地图'}-${canvasState.width}x${canvasState.height}.png`,
                id,
                canvasState.width,
                canvasState.height,
                thumbnail,
            );
            return {
                id,
                type: 'image',
                status: 'completed',
                progress: 100,
                url: media.url,
                originalUrl: media.url || undefined,
                thumbnailUrl: media.thumbnailUrl,
                _assetId: media.assetId,
                _ossRemoteUrl: media.assetId ? undefined : media.url,
                _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl,
                _globalOssUrlOnly: !media.assetId,
                ossUploaded: !media.assetId,
                width: canvasState.width,
                height: canvasState.height,
                prompt: `${operation} · ${mapName || '游戏地图'} (${canvasState.width}×${canvasState.height}px @ ${canvasState.dpi}DPI)`,
                modelName: imageConfig?.modelName || '地图延展重绘',
                studioTool: 'map-border-expand',
                apiConfig: imageConfig
                    ? {
                          modelId: imageConfig.id,
                          baseUrl: apiConfigManager.getResolvedModelBaseUrl(imageConfig.id),
                          apiKey: '',
                      }
                    : undefined,
                mapBorderExpand: {
                    name: mapName || '游戏地图',
                    canvas: { ...canvasState },
                    view: draft.view,
                    borderPreset: draft.borderPreset,
                    styleLock: draft.styleLock,
                    regionCount: regions.length,
                    patchCount: activePatches.length,
                    operation,
                },
                ...teachingTag(),
                ...createHistoryTimeFields(),
            };
        } finally {
            composite.width = composite.height = 1;
        }
    };

    const handleSaveHistory = async () => {
        if (!baseCanvas || !canvasState || !beginBusy('正在保存…')) return;
        try {
            await ensureHistorySqliteMigrated();
            const item = await buildHistoryItemAndStore('地图延展重绘');
            if (!aliveRef.current) return;
            setHistory((prev) => [item, ...prev.filter((old) => old.id !== item.id)]);
            await persistHistoryToStorage([item], { force: true });
            if (aliveRef.current) setNotice('已保存到画布素材库');
        } catch (error) {
            if (aliveRef.current) setNotice(errorText(error));
        } finally {
            endBusy();
        }
    };

    const handleSendToCanvas = async () => {
        if (!onSendToCanvas || !baseCanvas || !canvasState || !beginBusy('正在发送到主画布…')) return;
        try {
            await ensureHistorySqliteMigrated();
            const item = await buildHistoryItemAndStore('地图延展重绘');
            if (!aliveRef.current) return;
            setHistory((prev) => [item, ...prev.filter((old) => old.id !== item.id)]);
            await persistHistoryToStorage([item], { force: true });
            const sent = await onSendToCanvas([item]);
            if (sent === false) throw new Error('发送失败，请重试。');
            if (aliveRef.current) setNotice('已发送到主画布');
        } catch (error) {
            if (aliveRef.current) setNotice(errorText(error));
        } finally {
            endBusy();
        }
    };

    const handleExportPng = async () => {
        if (!baseCanvas || !canvasState || !beginBusy('正在导出 PNG…')) return;
        try {
            const composite = await renderCompositeCanvas(baseCanvas, canvasState, patches);
            try {
                const { blob } = await exportCompositePngWithDpi(composite, canvasState.dpi);
                const saved = await downloadBlobToUserFolder(
                    blob,
                    `${mapName || '地图'}-${canvasState.width}x${canvasState.height}-${canvasState.dpi}dpi.png`,
                    'image',
                );
                if (!saved.ok) throw new Error(saved.error || '导出失败。');
                if (aliveRef.current) setNotice(saved.hint);
            } finally {
                composite.width = composite.height = 1;
            }
        } catch (error) {
            if (aliveRef.current) setNotice(errorText(error));
        } finally {
            endBusy();
        }
    };

    const handleExportPsd = async (openInBuiltInPs = false) => {
        if (!baseCanvas || !canvasState || !beginBusy(openInBuiltInPs ? '正在打开内置 PS…' : '正在导出 PSD…')) return;
        try {
            const composite = await renderCompositeCanvas(baseCanvas, canvasState, patches);
            try {
                const psdBlob = await exportMapBorderLayeredPsd(baseCanvas, canvasState, patches, composite);
                if (openInBuiltInPs) {
                    const psdFile = new File(
                        [psdBlob],
                        `${mapName || '游戏地图'}-${canvasState.width}x${canvasState.height}.psd`,
                        { type: 'image/vnd.adobe.photoshop' },
                    );
                    openPhotoCraft({ file: psdFile });
                    if (aliveRef.current) setNotice('已送入内置 PS (PhotoCraft)');
                } else {
                    const saved = await downloadBlobToUserFolder(
                        psdBlob,
                        `${mapName || '地图'}-${canvasState.width}x${canvasState.height}-分层.psd`,
                        'image',
                    );
                    if (!saved.ok) throw new Error(saved.error || 'PSD 导出失败。');
                    if (aliveRef.current) setNotice(saved.hint);
                }
            } finally {
                composite.width = composite.height = 1;
            }
        } catch (error) {
            if (aliveRef.current) setNotice(errorText(error));
        } finally {
            endBusy();
        }
    };

    // LLM Vision Assistant Chat (supports silent auto-apply into region prompt boxes!)
    const sendVisionChat = async (
        customText?: string,
        options?: { autoApply?: boolean; stayInEdit?: boolean },
    ) => {
        const messageText = (customText ?? chatInput).trim();
        if (!messageText || chatStreaming) return;
        if (!chatConfig) {
            setNotice('请先在设置中配置对话/看图模型。');
            return;
        }
        if (!baseCanvas || !canvasState) {
            setNotice('请先导入地图。');
            return;
        }

        if (!options?.stayInEdit) setSidebarTab('chat');
        if (!customText) setChatInput('');

        const userMsg: MapBorderChatMessage = {
            id: crypto.randomUUID(),
            role: 'user',
            content: messageText,
            timestamp: Date.now(),
            attachedImage: attachMapImage,
        };
        const assistantId = crypto.randomUUID();
        const assistantPlaceholder: MapBorderChatMessage = {
            id: assistantId,
            role: 'assistant',
            content: '正在分析地图与选区…',
            timestamp: Date.now(),
        };

        const historyBefore = [...chatMessages];
        setChatMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
        setChatStreaming(true);

        const controller = new AbortController();
        chatAbortRef.current = controller;

        try {
            let annotatedUrl = '';
            if (attachMapImage) {
                annotatedUrl = await renderAnnotatedMapForVision(
                    baseCanvas,
                    canvasState,
                    patches,
                    regions,
                    selectedRegionId,
                );
            }

            const activeRegionForChat = stateRef.current.regions.find(
                (r) => r.id === stateRef.current.selectedRegionId,
            );
            const userRefImageUrls = (activeRegionForChat?.references || []).map((ref) => ref.dataUrl);

            const reply = await runMapBorderVisionChat({
                config: chatConfig,
                chatGroup: draft.chatGroup,
                userMessage: messageText,
                attachImage: attachMapImage,
                annotatedImageUrl: annotatedUrl,
                userRefImageUrls,
                canvasState,
                regions,
                selectedRegionId,
                view: draft.view,
                borderPreset: draft.borderPreset,
                styleLock: draft.styleLock,
                visualProfile,
                history: historyBefore,
                signal: controller.signal,
                onDelta: (streamingText) => {
                    if (!aliveRef.current || controller.signal.aborted) return;
                    setChatMessages((prev) =>
                        prev.map((m) => (m.id === assistantId ? { ...m, content: streamingText } : m)),
                    );
                },
            });

            if (!aliveRef.current || controller.signal.aborted) return;
            // Sync updated visual angle/color profile right away
            const updatedProfile = reply.suggestions.find((s) => s.visualProfile)?.visualProfile;
            if (updatedProfile?.angle) {
                setVisualProfile((prev) => ({
                    angle: updatedProfile.angle || prev?.angle || '自动识别视角',
                    angleRule: updatedProfile.angleRule || prev?.angleRule || '',
                    composition: updatedProfile.composition || prev?.composition || '',
                    colorPalette: updatedProfile.colorPalette || prev?.colorPalette || '',
                    artStyle: updatedProfile.artStyle || prev?.artStyle || '',
                    borderStyle: updatedProfile.borderStyle || prev?.borderStyle || '',
                    styleLock: updatedProfile.styleLock || prev?.styleLock || draft.styleLock,
                    source: 'ai',
                }));
                if (updatedProfile.styleLock) {
                    patchDraft({ styleLock: updatedProfile.styleLock });
                }
            }
            // Auto-fill structured JSON prompt directly into the corresponding region box(es)!
            const promptSuggestions = reply.suggestions.filter((s) => (s.jsonPrompt || s.prompt).trim());
            if (promptSuggestions.length > 0 && (options?.autoApply || stateRef.current.regions.length > 0)) {
                pushUndo();
                let filled = 0;
                const liveRegions = stateRef.current.regions;
                const nextRegions = liveRegions.map((region, idx) => {
                    const matched =
                        promptSuggestions.find((s) => s.regionIndex === idx + 1) ||
                        (promptSuggestions.length === 1 && region.id === stateRef.current.selectedRegionId
                            ? promptSuggestions[0]
                            : undefined);
                    const nextText = matched?.jsonPrompt || matched?.prompt;
                    if (nextText) {
                        filled++;
                        return { ...region, prompt: nextText };
                    }
                    return region;
                });
                if (filled > 0) {
                    setRegions(nextRegions);
                    setNotice(`AI 已将结构化 JSON 提示词自动填入 ${filled} 个选区（Ctrl+Z 可撤回）`);
                }
            }
            setChatMessages((prev) =>
                prev.map((m) =>
                    m.id === assistantId
                        ? { ...m, content: reply.text, suggestions: reply.suggestions }
                        : m,
                ),
            );
        } catch (error) {
            if (!aliveRef.current) return;
            const msg = controller.signal.aborted ? '已停止回复。' : errorText(error);
            setChatMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: msg } : m)),
            );
        } finally {
            chatAbortRef.current = null;
            if (aliveRef.current) setChatStreaming(false);
        }
    };

    const selectedRegion = regions.find((r) => r.id === selectedRegionId) || null;
    const selectedRegionPromptRefs = useMemo<PromptReferenceDisplayItem[]>(
        () =>
            (selectedRegion?.references || []).map((ref, idx) => ({
                position1Based: idx + 1,
                mediaType: 'image',
                nodeName: ref.name || `参考图${idx + 1}`,
                displayLabel: String(idx + 1),
                thumbSrc: ref.dataUrl,
            })),
        [selectedRegion?.references],
    );
    const isExpandedCanvas =
        !!canvasState &&
        (canvasState.baseX !== 0 ||
            canvasState.baseY !== 0 ||
            canvasState.baseWidth !== canvasState.width ||
            canvasState.baseHeight !== canvasState.height);

    if (!host) return null;

    return createPortal(
        <section
            className={`ed-workspace im-workspace mbe-workspace ${isDark ? 'is-dark' : 'is-light'}`}
            aria-label={tUi('地图延展重绘')}
            onContextMenu={(e) => {
                const target = e.target as HTMLElement | null;
                if (!target?.closest('input, textarea') && !target?.isContentEditable) {
                    e.preventDefault();
                }
            }}
        >
            <input
                hidden
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void importImageFile(file);
                }}
            />
            <input
                hidden
                ref={refFileInputRef}
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    e.target.value = '';
                    if (files.length && selectedRegionId) {
                        void addRegionReferenceFiles(selectedRegionId, files);
                    }
                }}
            />

            <header className="ed-header">
                <button type="button" className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}>
                    <ArrowLeft size={18} />
                </button>
                <div>
                    <h1>{tUi('地图延展重绘')}</h1>
                    <p>{tUi('四周扩布无缝延展 · 选区像素锁定重绘 · 看图对话辅助')}</p>
                </div>
                <div className="mbe-header-actions">
                    {baseCanvas && (
                        <>
                            <button
                                type="button"
                                className="mbe-icon-btn"
                                disabled={!!busy || !past.length}
                                title={tUi('撤销 (Ctrl+Z)')}
                                onClick={undo}
                            >
                                <Undo2 size={14} />
                            </button>
                            <button
                                type="button"
                                className="mbe-icon-btn"
                                disabled={!!busy || !future.length}
                                title={tUi('重做 (Ctrl+Shift+Z)')}
                                onClick={redo}
                            >
                                <Redo2 size={14} />
                            </button>
                        </>
                    )}
                    <button type="button" disabled={!!busy} onClick={() => fileInputRef.current?.click()}>
                        <Upload size={13} />
                        {tUi('导入')}
                    </button>
                    <button
                        type="button"
                        disabled={!!busy}
                        onClick={() => {
                            setPickerMode('map');
                            setSourceTab('canvas');
                            setPickerOpen(true);
                        }}
                    >
                        {tUi('从画布选')}
                    </button>
                    {baseCanvas && canvasState && (
                        <>
                            <button
                                type="button"
                                disabled={!!busy}
                                title={tUi('送入内置 PS 精修')}
                                onClick={() => void handleExportPsd(true)}
                            >
                                <Paintbrush size={13} />
                                {tUi('内置 PS')}
                            </button>
                            <button type="button" disabled={!!busy} onClick={() => void handleExportPng()}>
                                <Download size={13} />
                                PNG
                            </button>
                            <button type="button" disabled={!!busy} onClick={() => void handleExportPsd(false)}>
                                <Layers size={13} />
                                PSD
                            </button>
                            <button type="button" disabled={!!busy} onClick={() => void handleSaveHistory()}>
                                {tUi('存历史')}
                            </button>
                            {onSendToCanvas && (
                                <button type="button" disabled={!!busy} onClick={() => void handleSendToCanvas()}>
                                    <ArrowUpRight size={13} />
                                    {tUi('发到画布')}
                                </button>
                            )}
                        </>
                    )}
                </div>
            </header>

            <div className="mbe-body">
                <main className="mbe-main">
                    {canvasState && (
                        <div className="mbe-stage-top">
                            <div className="mbe-quick-expand">
                                <span>{tUi('扩布')}:</span>
                                <button type="button" disabled={!!busy} onClick={() => handleExpandCanvas({ top: expandStepPx })}>
                                    ↑ +{expandStepPx}
                                </button>
                                <button type="button" disabled={!!busy} onClick={() => handleExpandCanvas({ bottom: expandStepPx })}>
                                    ↓ +{expandStepPx}
                                </button>
                                <button type="button" disabled={!!busy} onClick={() => handleExpandCanvas({ left: expandStepPx })}>
                                    ← +{expandStepPx}
                                </button>
                                <button type="button" disabled={!!busy} onClick={() => handleExpandCanvas({ right: expandStepPx })}>
                                    → +{expandStepPx}
                                </button>
                                <button
                                    type="button"
                                    disabled={!!busy}
                                    onClick={() =>
                                        handleExpandCanvas({
                                            top: expandStepPx,
                                            right: expandStepPx,
                                            bottom: expandStepPx,
                                            left: expandStepPx,
                                        })
                                    }
                                >
                                    {tUi('四周')} +{expandStepPx}
                                </button>
                                {isExpandedCanvas && (
                                    <button type="button" disabled={!!busy} onClick={handleResetCanvasBounds}>
                                        {tUi('还原')}
                                    </button>
                                )}
                            </div>
                            <div className="mbe-quick-expand">
                                <span>{tUi('比例')}:</span>
                                {(['free', '1:1', '4:3', '16:9', '3:2'] as const).map((ratioToken) => (
                                    <button
                                        key={ratioToken}
                                        type="button"
                                        aria-pressed={aspectLock === ratioToken}
                                        onClick={() => setAspectLock(ratioToken)}
                                    >
                                        {ratioToken === 'free' ? tUi('自由') : ratioToken}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <MapBorderStage
                        baseCanvas={baseCanvas}
                        canvasState={canvasState}
                        patches={patches}
                        regions={regions}
                        selectedRegionId={selectedRegionId}
                        activePatchId={activePatchId}
                        tool={tool}
                        brushSize={brushSize}
                        brushFeather={brushFeather}
                        aspectLock={aspectLock}
                        showRegions={showRegions}
                        disabled={!!busy}
                        generatingRegionId={generatingRegionId}
                        onToolChange={setTool}
                        onToggleShowRegions={() => setShowRegions((v) => !v)}
                        onBrushSizeChange={setBrushSize}
                        onBrushFeatherChange={setBrushFeather}
                        onSelectRegion={setSelectedRegionId}
                        onCreateRegion={handleCreateRegion}
                        onUpdateRegion={handleUpdateRegionRect}
                        onCommitRegionRect={handleCommitRegionRect}
                        onDeleteRegion={handleDeleteRegion}
                        onExpandCanvas={handleExpandCanvas}
                        onUpdatePatchMask={handleUpdatePatchMask}
                        onPushUndo={pushUndo}
                        onUpload={() => fileInputRef.current?.click()}
                    />
                </main>

                <aside className="mbe-sidebar">
                    {/* Minimalist Segmented Pill Switch */}
                    <div className="mbe-sidebar-top">
                        <div className="mbe-seg" role="tablist" aria-label={tUi('面板切换')}>
                            <button
                                type="button"
                                role="tab"
                                aria-selected={sidebarTab === 'edit'}
                                onClick={() => setSidebarTab('edit')}
                            >
                                <Sliders size={12} />
                                {tUi('选区与扩布')}
                                {regions.length > 0 && <em className="mbe-seg-count">{regions.length}</em>}
                            </button>
                            <button
                                type="button"
                                role="tab"
                                aria-selected={sidebarTab === 'chat'}
                                onClick={() => setSidebarTab('chat')}
                            >
                                <MessageSquare size={12} />
                                {tUi('AI 对话')}
                            </button>
                        </div>
                    </div>

                    {sidebarTab === 'edit' ? (
                        <div className="mbe-panel-scroll">
                            {/* 1. Selected Region & Prompt (Primary Focus) */}
                            <section className="mbe-section">
                                <div className="mbe-sec-head">
                                    <strong>{tUi('选区描述')}</strong>
                                    <div className="mbe-sec-actions">
                                        {selectedRegion && canvasState && (
                                            <span className="mbe-mono-meta">
                                                {selectedRegion.width}×{selectedRegion.height} · {canvasState.dpi} DPI
                                            </span>
                                        )}
                                        {regions.length > 0 && (
                                            <button
                                                type="button"
                                                className="mbe-ghost-btn"
                                                title={tUi(showRegions ? '隐藏选区框 (H)' : '显示选区框 (H)')}
                                                onClick={() => setShowRegions((v) => !v)}
                                            >
                                                {showRegions ? <Eye size={12} /> : <EyeOff size={12} />}
                                            </button>
                                        )}
                                        {regions.length > 0 && (
                                            <button
                                                type="button"
                                                className="mbe-ghost-btn"
                                                disabled={!baseCanvas || chatStreaming}
                                                onClick={() =>
                                                    void sendVisionChat(
                                                        regions.length > 1
                                                            ? `请看图中的 ${regions.length} 个红框及用户已有意图，结合每个红框周围真实海水颜色、崖壁岩石样式与地形边界，分别给出可直接用于生图的高精度中文衔接描述词（严格保持原图海水深蓝与岩石画风）。`
                                                            : `请重点分析 ${selectedRegion?.label || '选区 #1'} 周围真实海水色彩、崖壁/礁石造型与地形边界，结合用户意图「${selectedRegion?.prompt.trim() || '自然无缝衔接'}」，扩写一条可直接用于生图的高精度中文描述词（严格延续原图海水主色调与岩石风格）。`,
                                                        { autoApply: true, stayInEdit: true },
                                                    )
                                                }
                                            >
                                                {chatStreaming ? (
                                                    <Loader2 size={11} className="ed-spin" />
                                                ) : (
                                                    <WandSparkles size={11} />
                                                )}
                                                {chatStreaming
                                                    ? tUi('分析填词中')
                                                    : regions.length > 1
                                                        ? tUi('AI 规划填词')
                                                        : tUi('AI 帮写')}
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {regions.length > 0 ? (
                                    <>
                                        <div className="mbe-region-pills">
                                            {regions.map((r, idx) => (
                                                <button
                                                    key={r.id}
                                                    type="button"
                                                    className={`mbe-pill${r.status === 'done' ? ' is-done' : ''}`}
                                                    aria-pressed={r.id === selectedRegionId}
                                                    onClick={() => setSelectedRegionId(r.id)}
                                                >
                                                    #{idx + 1}
                                                </button>
                                            ))}
                                            <button
                                                type="button"
                                                className="mbe-pill is-add"
                                                onClick={() => setTool('select')}
                                                title={tUi('继续拉框添加选区')}
                                            >
                                                <Plus size={11} />
                                            </button>
                                        </div>

                                        {selectedRegion && (
                                            <>
                                                <div
                                                    className="mbe-rich-prompt sg-rich-prompt"
                                                    onKeyDownCapture={(event) => {
                                                        if (
                                                            event.nativeEvent.isComposing &&
                                                            event.key === 'Enter' &&
                                                            (event.ctrlKey || event.metaKey)
                                                        ) {
                                                            event.stopPropagation();
                                                        }
                                                    }}
                                                >
                                                    <PromptInputWithTags
                                                        nodeId={`map-border-prompt-${selectedRegion.id}`}
                                                        nodeType="gen-image"
                                                        value={selectedRegion.prompt}
                                                        onChange={(nextPrompt) =>
                                                            handlePatchRegion(selectedRegion.id, { prompt: nextPrompt })
                                                        }
                                                        placeholder={tUi(
                                                            '描述该选区内容或由 AI 帮写填入 JSON；添加参考图后输入 @ 或点缩略图插入 @1 @2…',
                                                        )}
                                                        isDark={isDark}
                                                        editorRef={promptEditorRef}
                                                        editorLabel={tUi('选区描述')}
                                                        atMentionVariant="studio"
                                                        atMentionPreferAbove
                                                        promptReferenceItems={selectedRegionPromptRefs}
                                                        compactFloatingPromptPanel
                                                        expandControlOnReferenceStrip
                                                        disabled={!!busy}
                                                        onCmdEnterSubmit={() => void runGenerateRegions([selectedRegion])}
                                                    />
                                                    <StudioPromptReferencePreview
                                                        editorRef={promptEditorRef}
                                                        references={selectedRegionPromptRefs}
                                                    />
                                                </div>

                                                {/* User Reference Materials for Current Region (click thumbnail to insert @1 / @2) */}
                                                <div className="mbe-ref-strip">
                                                    {(selectedRegion.references || []).map((ref, idx) => (
                                                        <div
                                                            key={ref.id}
                                                            className="mbe-ref-thumb"
                                                            title={tUi(`点击在提示词中插入 @${idx + 1}（${ref.name}）`)}
                                                            onClick={() => insertRegionRefTag(selectedRegion.id, idx + 1)}
                                                        >
                                                            <img src={ref.dataUrl} alt={ref.name} draggable={false} />
                                                            <em>@{idx + 1}</em>
                                                            <button
                                                                type="button"
                                                                aria-label={tUi('移除参考图')}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    removeRegionRefAt(selectedRegion.id, idx);
                                                                }}
                                                            >
                                                                <X size={10} />
                                                            </button>
                                                        </div>
                                                    ))}
                                                    {(selectedRegion.references?.length || 0) < 4 && (
                                                        <div className="mbe-ref-actions">
                                                            <button
                                                                type="button"
                                                                className="mbe-ref-add"
                                                                disabled={!!busy}
                                                                onClick={() => refFileInputRef.current?.click()}
                                                            >
                                                                <Plus size={11} />
                                                                {tUi('参考素材')}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="mbe-ref-add"
                                                                disabled={!!busy}
                                                                onClick={() => {
                                                                    setPickerMode('region-ref');
                                                                    setSourceTab('canvas');
                                                                    setPickerOpen(true);
                                                                }}
                                                            >
                                                                <ImageIcon size={11} />
                                                                {tUi('画布/历史')}
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>

                                                <details className="mbe-disclosure">
                                                    <summary>
                                                        <ChevronRight size={12} className="mbe-chevron" />
                                                        <span>{tUi('融合参数')}</span>
                                                        <small>
                                                            {tUi('羽化')} {selectedRegion.featherPx}px · {tUi('上下文')}{' '}
                                                            {selectedRegion.contextPx}px
                                                            {selectedRegion.seamDelta !== undefined
                                                                ? ` · 色差 ${selectedRegion.seamDelta.toFixed(1)}`
                                                                : ''}
                                                        </small>
                                                    </summary>
                                                    <div className="mbe-disclosure-body">
                                                        <label className="mbe-slider-row">
                                                            <span>{tUi('边缘羽化')}</span>
                                                            <input
                                                                type="range"
                                                                min={0}
                                                                max={160}
                                                                value={selectedRegion.featherPx}
                                                                onChange={(e) =>
                                                                    handleRegionFeatherChange(
                                                                        selectedRegion.id,
                                                                        Number(e.target.value),
                                                                    )
                                                                }
                                                            />
                                                            <output>{selectedRegion.featherPx}px</output>
                                                        </label>
                                                        <label className="mbe-slider-row">
                                                            <span>{tUi('采样上下文')}</span>
                                                            <input
                                                                type="range"
                                                                min={48}
                                                                max={512}
                                                                step={16}
                                                                value={selectedRegion.contextPx}
                                                                onChange={(e) =>
                                                                    handlePatchRegion(selectedRegion.id, {
                                                                        contextPx: Number(e.target.value),
                                                                    })
                                                                }
                                                            />
                                                            <output>{selectedRegion.contextPx}px</output>
                                                        </label>
                                                        <label className="mbe-check-row">
                                                            <input
                                                                type="checkbox"
                                                                checked={selectedRegion.smartHarvestRefs !== false}
                                                                onChange={(e) =>
                                                                    handlePatchRegion(selectedRegion.id, {
                                                                        smartHarvestRefs: e.target.checked,
                                                                    })
                                                                }
                                                            />
                                                            <span>{tUi('AI 智能摘取原图周边参照物（海水/岩石）')}</span>
                                                        </label>
                                                        <label className="mbe-check-row">
                                                            <input
                                                                type="checkbox"
                                                                checked={selectedRegion.colorMatch}
                                                                onChange={(e) =>
                                                                    handlePatchRegion(selectedRegion.id, {
                                                                        colorMatch: e.target.checked,
                                                                    })
                                                                }
                                                            />
                                                            <span>{tUi('分区自动匹配相邻边缘色温亮度')}</span>
                                                        </label>
                                                    </div>
                                                </details>
                                            </>
                                        )}
                                    </>
                                ) : (
                                    <p className="mbe-muted-line">
                                        {baseCanvas
                                            ? tUi('在画布上拖拽红框选中需要重绘或外扩的区域，可同时框选多个。')
                                            : tUi('先导入游戏地图，即可扩布并框选局部无缝重绘。')}
                                    </p>
                                )}
                            </section>

                            {/* 2. AI Auto-Analyzed Angle, Composition & Color Profile */}
                            <section className="mbe-section">
                                <div className="mbe-sec-head">
                                    <strong>{tUi('AI 视角与色彩分析')}</strong>
                                    <div className="mbe-sec-actions">
                                        <button
                                            type="button"
                                            className="mbe-ghost-btn"
                                            disabled={!baseCanvas || !canvasState || analyzingVisual || !chatConfig}
                                            onClick={() =>
                                                baseCanvas &&
                                                canvasState &&
                                                void runAutoVisualAnalysis(baseCanvas, canvasState, patches, false)
                                            }
                                        >
                                            {analyzingVisual ? (
                                                <Loader2 size={11} className="ed-spin" />
                                            ) : (
                                                <Sparkles size={11} />
                                            )}
                                            {analyzingVisual
                                                ? tUi('分析中')
                                                : visualProfile
                                                    ? tUi('重新识别')
                                                    : tUi('AI 识别')}
                                        </button>
                                        <button
                                            type="button"
                                            className="mbe-ghost-btn"
                                            disabled={!baseCanvas}
                                            onClick={() => setSidebarTab('chat')}
                                        >
                                            {tUi('对话微调')}
                                        </button>
                                    </div>
                                </div>

                                {analyzingVisual ? (
                                    <div className="mbe-ai-status">
                                        <Loader2 size={13} className="ed-spin" />
                                        <span>{tUi('LLM 正在识别原图拍摄角度、构图比例与光影色彩…')}</span>
                                    </div>
                                ) : visualProfile ? (
                                    <div className="mbe-profile-box">
                                        <div className="mbe-profile-tags">
                                            <span className="mbe-angle-tag">{visualProfile.angle}</span>
                                            {visualProfile.borderStyle && (
                                                <span className="mbe-sub-tag" title={visualProfile.borderStyle}>
                                                    {visualProfile.borderStyle.slice(0, 18)}
                                                    {visualProfile.borderStyle.length > 18 ? '…' : ''}
                                                </span>
                                            )}
                                        </div>
                                        {visualProfile.composition && (
                                            <p className="mbe-profile-row">
                                                <em>{tUi('构图')}</em>
                                                <span>{visualProfile.composition}</span>
                                            </p>
                                        )}
                                        {visualProfile.colorPalette && (
                                            <p className="mbe-profile-row">
                                                <em>{tUi('色彩')}</em>
                                                <span>{visualProfile.colorPalette}</span>
                                            </p>
                                        )}
                                    </div>
                                ) : (
                                    <p className="mbe-muted-line">
                                        {analyzeError
                                            ? analyzeError
                                            : baseCanvas
                                                ? chatConfig
                                                    ? tUi('点击「AI 识别」自动解析原图角度与色彩，生成时也会自动补全。')
                                                    : tUi('请在「AI 对话」中配置看图模型，即可自动识别地图角度与色彩。')
                                                : tUi('导入地图后，LLM 会自动识别原图角度、构图与色彩供生图锁定。')}
                                    </p>
                                )}

                                <details className="mbe-disclosure" open={!visualProfile && !!draft.styleLock.trim()}>
                                    <summary>
                                        <ChevronRight size={12} className="mbe-chevron" />
                                        <span>{tUi('生图色彩与画风锁定')}</span>
                                        <small>{draft.useGlobalStyleRef ? tUi('含全图参考') : tUi('仅提示词')}</small>
                                    </summary>
                                    <div className="mbe-disclosure-body">
                                        <textarea
                                            className="mbe-textarea mbe-textarea--compact"
                                            style={{ marginTop: 0 }}
                                            rows={3}
                                            placeholder={tUi('AI 自动识别后将填入此处的角度、色彩与画风锁，也可手动微调…')}
                                            value={draft.styleLock}
                                            onChange={(e) => patchDraft({ styleLock: e.target.value })}
                                        />
                                        <label className="mbe-check-row" style={{ marginTop: 0 }}>
                                            <input
                                                type="checkbox"
                                                checked={draft.useGlobalStyleRef}
                                                onChange={(e) => patchDraft({ useGlobalStyleRef: e.target.checked })}
                                            />
                                            <span>{tUi('附带原图作为全局角度与色彩参考')}</span>
                                        </label>
                                    </div>
                                </details>
                            </section>

                            {/* 3. Canvas Pixel & DPI Settings (Compact Disclosure — only shown once map is loaded) */}
                            {canvasState && (
                                <section className="mbe-section">
                                    <details className="mbe-disclosure">
                                        <summary>
                                            <ChevronRight size={12} className="mbe-chevron" />
                                            <span>{tUi('画布与 DPI')}</span>
                                            <small>
                                                {canvasState.width}×{canvasState.height} · {canvasState.dpi} DPI
                                            </small>
                                        </summary>
                                        <div className="mbe-disclosure-body">
                                            <div className="mbe-meta-line">
                                                <span>{tUi('物理尺寸')}</span>
                                                <strong>
                                                    {formatPhysicalSizeCm(canvasState.width, canvasState.dpi)} ×{' '}
                                                    {formatPhysicalSizeCm(canvasState.height, canvasState.dpi)} cm
                                                </strong>
                                            </div>
                                            {isExpandedCanvas && (
                                                <div className="mbe-meta-line">
                                                    <span>{tUi('画布增量')}</span>
                                                    <strong>
                                                        +{canvasState.width - canvasState.baseWidth}W / +
                                                        {canvasState.height - canvasState.baseHeight}H px
                                                    </strong>
                                                </div>
                                            )}
                                            <div className="mbe-inline-inputs">
                                                <label>
                                                    <span>DPI</span>
                                                    <input
                                                        type="number"
                                                        className="mbe-num-input"
                                                        min={36}
                                                        max={600}
                                                        value={canvasState.dpi}
                                                        onChange={(e) => {
                                                            const nextDpi = Math.max(
                                                                36,
                                                                Math.min(600, Math.round(Number(e.target.value) || 72)),
                                                            );
                                                            setCanvasState((prev) =>
                                                                prev ? { ...prev, dpi: nextDpi, dpiSource: 'custom' } : prev,
                                                            );
                                                            patchDraft({ dpi: nextDpi });
                                                        }}
                                                    />
                                                </label>
                                                <label>
                                                    <span>{tUi('扩布步长')}</span>
                                                    <input
                                                        type="number"
                                                        className="mbe-num-input"
                                                        min={32}
                                                        max={1024}
                                                        step={32}
                                                        value={expandStepPx}
                                                        onChange={(e) =>
                                                            setExpandStepPx(
                                                                Math.max(32, Math.min(1024, Math.round(Number(e.target.value) || 256))),
                                                            )
                                                        }
                                                    />
                                                </label>
                                            </div>
                                            <div className="mbe-chip-strip">
                                                {[72, 96, 150, 300].map((d) => (
                                                    <button
                                                        key={d}
                                                        type="button"
                                                        aria-pressed={canvasState.dpi === d}
                                                        onClick={() => {
                                                            setCanvasState((prev) =>
                                                                prev ? { ...prev, dpi: d, dpiSource: 'custom' } : prev,
                                                            );
                                                            patchDraft({ dpi: d });
                                                        }}
                                                    >
                                                        {d}
                                                    </button>
                                                ))}
                                                <span className="mbe-strip-sep" />
                                                {[0, 16, 32, 64].map((grid) => (
                                                    <button
                                                        key={grid}
                                                        type="button"
                                                        aria-pressed={canvasState.gridSnap === grid}
                                                        onClick={() => {
                                                            setCanvasState((prev) =>
                                                                prev ? { ...prev, gridSnap: grid } : prev,
                                                            );
                                                            patchDraft({ gridSnap: grid });
                                                        }}
                                                    >
                                                        {grid === 0 ? tUi('自由') : `${grid}px`}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </details>
                                </section>
                            )}

                            {/* 4. PS Patch Layer Stack (Only appears once patches exist — zero empty clutter!) */}
                            {patches.length > 0 && (
                                <section className="mbe-section">
                                    <div className="mbe-sec-head">
                                        <strong>
                                            {tUi('补丁图层')} ({patches.length})
                                        </strong>
                                        <button
                                            type="button"
                                            className="mbe-ghost-btn"
                                            disabled={!!busy}
                                            onClick={() => void handleFlattenPatchesToBase()}
                                        >
                                            {tUi('合并到底图')}
                                        </button>
                                    </div>
                                    <div className="mbe-layer-list">
                                        {[...patches].reverse().map((layer) => (
                                            <div
                                                key={layer.id}
                                                className={`mbe-layer-item${layer.id === activePatchId ? ' is-active' : ''}`}
                                            >
                                                <div className="mbe-layer-top">
                                                    <button
                                                        type="button"
                                                        aria-label={layer.visible ? tUi('隐藏图层') : tUi('显示图层')}
                                                        onClick={() =>
                                                            setPatches((prev) =>
                                                                prev.map((p) =>
                                                                    p.id === layer.id ? { ...p, visible: !p.visible } : p,
                                                                ),
                                                            )
                                                        }
                                                    >
                                                        {layer.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                                                    </button>
                                                    <span
                                                        className="mbe-layer-name"
                                                        onClick={() => setActivePatchId(layer.id)}
                                                        title={`${layer.name} (${layer.width}×${layer.height}px)`}
                                                    >
                                                        {layer.name}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        title={tUi('软橡皮擦修边')}
                                                        onClick={() => {
                                                            setActivePatchId(layer.id);
                                                            setTool('erase');
                                                        }}
                                                    >
                                                        <Paintbrush size={12} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        aria-label={tUi('删除图层')}
                                                        onClick={() => {
                                                            pushUndo();
                                                            setPatches((prev) => prev.filter((p) => p.id !== layer.id));
                                                            if (activePatchId === layer.id) setActivePatchId('');
                                                        }}
                                                    >
                                                        <Trash2 size={12} />
                                                    </button>
                                                </div>
                                                <div className="mbe-layer-sliders">
                                                    <em>{tUi('透明')}</em>
                                                    <input
                                                        type="range"
                                                        min={0}
                                                        max={100}
                                                        value={Math.round(layer.opacity * 100)}
                                                        onChange={(e) =>
                                                            setPatches((prev) =>
                                                                prev.map((p) =>
                                                                    p.id === layer.id
                                                                        ? { ...p, opacity: Number(e.target.value) / 100 }
                                                                        : p,
                                                                ),
                                                            )
                                                        }
                                                    />
                                                    <span>{Math.round(layer.opacity * 100)}%</span>
                                                </div>
                                                {layer.rawDataUrl && (
                                                    <div className="mbe-layer-sliders">
                                                        <em>{tUi('羽化')}</em>
                                                        <input
                                                            type="range"
                                                            min={0}
                                                            max={160}
                                                            value={layer.featherPx ?? 28}
                                                            onChange={(e) =>
                                                                updatePatchLiveFeather(layer.id, Number(e.target.value))
                                                            }
                                                        />
                                                        <span>{layer.featherPx ?? 28}px</span>
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </section>
                            )}
                        </div>
                    ) : (
                        /* LLM Vision Assistant Tab */
                        <div className="mbe-chat-pane">
                            <div className="mbe-chat-model-row">
                                {chatConfig ? (
                                    <ChatModelDropdown
                                        scopeId="map-border-chat"
                                        dropdownType="map-border-chat-model"
                                        value={chatConfig.id}
                                        models={chatModels}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        onSelect={(id) => patchDraft({ chatModelId: id })}
                                        logoKind="chat"
                                        showChannelBar
                                        channelKind="chat"
                                        disabled={chatStreaming}
                                    />
                                ) : (
                                    <p className="mbe-muted-line">{tUi('请先配置看图对话模型')}</p>
                                )}
                                {chatConfig && (
                                    <PlatformGroupPicker
                                        modelId={chatConfig.id}
                                        modelConfigId={chatConfig.id}
                                        modelName={chatConfig.modelName}
                                        platformGroup={draft.chatGroup}
                                        onGroupChange={(val) => patchDraft({ chatGroup: val })}
                                        isDark={isDark}
                                        compact
                                        plainTextButtonLabel
                                        buttonVariant="bare"
                                        persistModelSettings={false}
                                        disabled={chatStreaming}
                                    />
                                )}
                            </div>

                            <div className="mbe-chip-strip">
                                <button
                                    type="button"
                                    disabled={!baseCanvas || chatStreaming}
                                    onClick={() =>
                                        void sendVisionChat(
                                            '请分析整张游戏地图的画风、视角、光源与地表色彩，输出全局画风锁 styleLock，并建议四周延伸方案。',
                                        )
                                    }
                                >
                                    {tUi('提炼画风')}
                                </button>
                                <button
                                    type="button"
                                    disabled={!baseCanvas || !selectedRegion || chatStreaming}
                                    onClick={() =>
                                        selectedRegion &&
                                        void sendVisionChat(
                                            `请结合地图上 ${selectedRegion.label} 周边的地形和边框元素，写一条无缝延展/重绘描述词。`,
                                        )
                                    }
                                >
                                    {tUi('写当前选区')}
                                </button>
                                <button
                                    type="button"
                                    disabled={!baseCanvas || !regions.length || chatStreaming}
                                    onClick={() =>
                                        void sendVisionChat(
                                            `请按编号依次为图中全部 ${regions.length} 个红框设计互相连通的游戏地图边缘内容，并给出每个红框的描述词。`,
                                        )
                                    }
                                >
                                    {tUi('规划全部红框')}
                                </button>
                                {chatMessages.length > 0 && (
                                    <button type="button" disabled={chatStreaming} onClick={() => setChatMessages([])}>
                                        {tUi('清空')}
                                    </button>
                                )}
                            </div>

                            <div className="mbe-chat-messages" ref={chatScrollRef}>
                                {chatMessages.length === 0 ? (
                                    <p className="mbe-muted-line">
                                        {tUi('发消息时会自动附带带编号红框的地图预览，AI 给出的描述词可一键填入对应选区。')}
                                    </p>
                                ) : (
                                    chatMessages.map((msg) => (
                                        <div key={msg.id} className={`mbe-chat-msg is-${msg.role}`}>
                                            <div>{msg.content}</div>
                                        </div>
                                    ))
                                )}
                            </div>

                            <div className="mbe-chat-composer">
                                <div className="mbe-chat-input-wrap">
                                    <textarea
                                        rows={2}
                                        placeholder={tUi('向 AI 描述你想在地图边缘延伸的内容…')}
                                        value={chatInput}
                                        disabled={chatStreaming}
                                        onChange={(e) => setChatInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                                e.preventDefault();
                                                void sendVisionChat();
                                            }
                                        }}
                                    />
                                    <div className="mbe-chat-input-bar">
                                        <button
                                            type="button"
                                            className={`mbe-attach-pill${attachMapImage ? ' is-on' : ''}`}
                                            title={tUi('附带带红框的当前地图给模型看图')}
                                            onClick={() => setAttachMapImage((v) => !v)}
                                        >
                                            <ImageIcon size={12} />
                                            {tUi('附带红框图')}
                                        </button>
                                        {chatStreaming ? (
                                            <button
                                                type="button"
                                                className="mbe-send-btn"
                                                onClick={() => chatAbortRef.current?.abort()}
                                                title={tUi('停止')}
                                            >
                                                <Square size={12} />
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                className="mbe-send-btn"
                                                disabled={!chatInput.trim() || !baseCanvas || !chatConfig}
                                                onClick={() => void sendVisionChat()}
                                                title={tUi('发送')}
                                            >
                                                <Send size={12} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Sleek Single-Row Controls + Primary CTA Footer */}
                    <footer className="mbe-footer">
                        <div className="mbe-footer-bar">
                            {imageConfig ? (
                                <ChatModelDropdown
                                    scopeId="map-border-image"
                                    dropdownType="map-border-image-model"
                                    value={imageConfig.id}
                                    models={imageModels}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    onSelect={(id) => patchDraft({ imageModelId: id })}
                                    className="mbe-footer-model"
                                    logoKind="image"
                                    showChannelBar
                                    channelKind="gen"
                                    menuPlacement="above"
                                    disabled={!!busy}
                                />
                            ) : (
                                <span className="mbe-muted-line">{tUi('请先配置图像模型')}</span>
                            )}
                            {imageConfig && (
                                <PlatformGroupPicker
                                    modelId={imageConfig.id}
                                    modelConfigId={imageConfig.id}
                                    modelName={imageConfig.modelName}
                                    uiResolution={resolution}
                                    platformGroup={imageKeyValue}
                                    onGroupChange={(value) => {
                                        const keyId = savedApiKeyIdFromPlatformGroup(value);
                                        patchDraft(keyId ? { savedApiKeyId: keyId } : { savedApiKeyId: '', imageGroup: value });
                                    }}
                                    isDark={isDark}
                                    compact
                                    plainTextButtonLabel
                                    buttonVariant="bare"
                                    persistModelSettings={false}
                                    className="mbe-footer-key"
                                    disabled={!!busy}
                                />
                            )}
                            {imageConfig && (
                                <NodeParamDropdown
                                    scopeId="map-border-res"
                                    dropdownType="map-border-resolution"
                                    ariaLabel={tUi('输出清晰度')}
                                    value={resolution}
                                    options={(resolutions.length ? resolutions : ['1K', '2K']).map((r) => ({
                                        value: r,
                                        label: r,
                                    }))}
                                    onSelect={(val) => patchDraft({ resolution: val })}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    disabled={!!busy}
                                    className="mbe-footer-res"
                                    menuPlacement="above"
                                    menuAlign="end"
                                    trackAnchorAnimation={false}
                                />
                            )}
                        </div>

                        {generatingRegionId ? (
                            <div className="mbe-progress-wrap">
                                <ToolGenerationProgress label={tUi(busy)} progress={progress} />
                                <button
                                    type="button"
                                    className="mbe-stop-btn"
                                    onClick={() => abortRef.current?.abort()}
                                >
                                    <Square size={11} />
                                    {tUi('停止')}
                                </button>
                            </div>
                        ) : (
                            <div className="mbe-cta-row">
                                <button
                                    type="button"
                                    className="mbe-primary-btn"
                                    disabled={!!busy || !baseCanvas || !selectedRegion || !imageConfig}
                                    onClick={() => selectedRegion && void runGenerateRegions([selectedRegion])}
                                >
                                    {busy ? <Loader2 size={14} className="ed-spin" /> : <Sparkles size={14} />}
                                    <span>
                                        {selectedRegion
                                            ? `${tUi('生成')} ${selectedRegion.label}`
                                            : baseCanvas
                                                ? tUi('请先在画布拉框选区')
                                                : tUi('请先导入地图')}
                                    </span>
                                </button>
                                {regions.length > 1 && (
                                    <button
                                        type="button"
                                        className="mbe-batch-btn"
                                        disabled={!!busy || !baseCanvas || !imageConfig}
                                        title={tUi('按编号顺序依次生成全部红框')}
                                        onClick={() => void runGenerateRegions(regions)}
                                    >
                                        <Play size={12} />
                                        {tUi('全部')} {regions.length}
                                    </button>
                                )}
                            </div>
                        )}

                        {notice && (
                            <p className="mbe-footer-notice" role="status">
                                {tUi(notice)}
                            </p>
                        )}
                    </footer>
                </aside>
            </div>

            {/* Canvas / History Asset Picker Modal */}
            <dialog
                className="ed-picker"
                ref={dialogRef}
                onCancel={() => setPickerOpen(false)}
                onClick={(e) => {
                    if (e.target === e.currentTarget) setPickerOpen(false);
                }}
            >
                <header>
                    <strong>{tUi(pickerMode === 'region-ref' ? '添加选区参考素材' : '选择游戏地图')}</strong>
                    <button
                        type="button"
                        className="ed-icon"
                        aria-label={tUi('关闭')}
                        onClick={() => setPickerOpen(false)}
                    >
                        <X size={18} />
                    </button>
                </header>
                <div className="ed-segment">
                    {(['canvas', 'history'] as const).map((tab) => (
                        <button
                            key={tab}
                            type="button"
                            aria-pressed={sourceTab === tab}
                            onClick={() => setSourceTab(tab)}
                        >
                            {tUi(tab === 'canvas' ? '当前画布' : '图片历史')}
                        </button>
                    ))}
                </div>
                <input
                    className="ed-search"
                    aria-label={tUi('搜索地图素材')}
                    placeholder={tUi('搜索名称或描述')}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                />
                <div className="ed-picker-grid">
                    {assets.slice(0, 60).map((asset) => (
                        <button
                            key={asset.id}
                            type="button"
                            disabled={!!busy}
                            onClick={() => void pickAsset(asset)}
                        >
                            {asset.history ? (
                                <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} />
                            ) : (
                                <StudioGenerationMedia
                                    thumbnailOnly
                                    entry={{
                                        id: asset.id,
                                        createdAt: 0,
                                        content: asset.node?.content || '',
                                        originalUrl: asset.node?.content || '',
                                        assetId: asset.assetId,
                                        thumbnailUrl: asset.node?.thumbnailUrl || '',
                                        generatedImages: [],
                                        mediaType: 'image',
                                    }}
                                />
                            )}
                            <span>{asset.name}</span>
                        </button>
                    ))}
                </div>
                {loadingHistory ? (
                    <p className="ed-hint">{tUi('正在读取历史素材…')}</p>
                ) : (
                    !assets.length && <p className="ed-hint">{tUi('暂无匹配素材')}</p>
                )}
            </dialog>
        </section>,
        host,
    );
}
