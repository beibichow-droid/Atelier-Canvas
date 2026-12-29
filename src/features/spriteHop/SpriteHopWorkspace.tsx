import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowLeft, ArrowUpRight, Download, FastForward, Gamepad2, History, Loader2, Maximize2,
    Pencil, RefreshCw, Square, Upload, X,
} from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import type { CanvasNode, HistoryItem } from '../../types';
import { apiConfigManager } from '../../config';
import { getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { StudioGenerationParameters } from '../../app/studioShell/StudioGenerationParameters';
import { StudioGenerationMedia, studioHistoryImageEntry, studioMediaPreview } from '../../app/studioShell/StudioGenerationMedia';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { useSavedApiKeys } from '../../hooks/useSavedApiKeys';
import { isPlatformSyncedSavedApiKey, platformGroupForSavedApiKey, savedApiKeyIdFromPlatformGroup } from '../../utils/savedApiKeys';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { createHistoryTimeFields } from '../../utils/historySort';
import { filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { MatteMedia } from '../imageMatte/imageMatte';
import { matteOriginalBlob, storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { storeVideoFramePreview } from '../videoFrames/videoFramesRuntime';
import {
    buildSpriteHopPrompt,
    frameDisplayLabel,
    frameKeysForMode,
    measureAlphaBounds,
    parseSpriteHopDraft,
    parseSpriteHopRecipe,
    sanitizeActionLabel,
    SPRITE_HOP_ACTION_PRESETS,
    SPRITE_HOP_CELL_SIZE_OPTIONS,
    SPRITE_HOP_VIEWS,
    spriteHopProblem,
    type SpriteHopDraft,
    type SpriteHopFrameAsset,
    type SpriteHopFrameKey,
    type SpriteHopFrameMode,
    type SpriteHopRecipe,
    type SpriteHopStageBackdrop,
} from './spriteHop';
import {
    blobToProcessImage,
    buildOpticalFlowWalkCycle,
    buildSpriteHopGif,
    buildSpriteHopZip,
    generateSpriteHopFrame,
    normalizeAndPackSpriteHop,
    processImageToDataUrl,
    resolveSpriteHopNativeTransparent,
    restoreSpriteHopPreviews,
    sourceMediaToDataUrl,
    supportsNativeTransparentModel,
    type SpriteHopRawFrame,
    type SpriteHopTweenWalkResult,
} from './spriteHopRuntime';
import { SpriteHopStage } from './SpriteHopStage';
import { SpriteHopSketchModal } from './SpriteHopSketchModal';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './spriteHop.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_sprite_hop_v1');
const loadDraft = () => {
    try { return parseSpriteHopDraft(localStorage.getItem(draftKey())); }
    catch { return parseSpriteHopDraft(null); }
};
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const label = (item: HistoryItem) => item.prompt?.split('\n')[0] || '涂鸦精灵';
const mediaEntry = (media: MatteMedia) => ({
    id: media.assetId || '',
    createdAt: 0,
    content: media.url,
    originalUrl: media.url,
    assetId: media.assetId,
    thumbnailUrl: media.thumbnailUrl || '',
    generatedImages: [],
    mediaType: 'image' as const,
});

type FrameStatus = 'idle' | 'drawing' | 'ready';

export default function SpriteHopWorkspace({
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
    const savedKeys = useSavedApiKeys().filter(key => !isPlatformSyncedSavedApiKey(key));

    const [draft, setDraft] = useState(loadDraft);
    const draftRef = useRef(draft);
    draftRef.current = draft;

    const [result, setResult] = useState<HistoryItem | null>(null);
    const [epoch, setEpoch] = useState(0);
    const [stageTab, setStageTab] = useState<'stage' | 'sheet'>('stage');
    const [backdrop, setBackdrop] = useState<SpriteHopStageBackdrop>('studio');
    const [pinnedFrame, setPinnedFrame] = useState<SpriteHopFrameKey | null>(null);
    const [liveFrameUrls, setLiveFrameUrls] = useState<Partial<Record<SpriteHopFrameKey, string>>>({});
    const [frameStates, setFrameStates] = useState<Partial<Record<SpriteHopFrameKey, FrameStatus>>>({
        idle: 'idle', walk1: 'idle', walk2: 'idle', walk3: 'idle', walk4: 'idle', action: 'idle',
    });
    const [tweenWalk, setTweenWalk] = useState<SpriteHopTweenWalkResult | null>(null);
    const [tweenWalkUrls, setTweenWalkUrls] = useState<string[]>([]);
    const tweenUrlsRef = useRef<string[]>([]);

    const [busy, setBusy] = useState('');
    const [processing, setProcessing] = useState(false);
    const [progress, setProgress] = useState(0);
    const [notice, setNotice] = useState('');
    const [revision, setRevision] = useState(0);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [sketchOpen, setSketchOpen] = useState(false);
    const [picker, setPicker] = useState<'input' | 'results' | null>(null);
    const [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]);
    const [query, setQuery] = useState('');
    const [loading, setLoading] = useState(false);
    const [limit, setLimit] = useState(48);
    const [lightbox, setLightbox] = useState<ReturnType<typeof studioMediaPreview> | null>(null);

    const inputRef = useRef<HTMLInputElement>(null);
    const dialogRef = useRef<HTMLDialogElement>(null);
    const abortRef = useRef<AbortController | null>(null);
    const aliveRef = useRef(true);
    const lockRef = useRef(false);
    const ownerRef = useRef(`sprite-hop-${crypto.randomUUID()}`);
    const rawFramesRef = useRef<Partial<Record<SpriteHopFrameKey, SpriteHopRawFrame>>>({});
    const objectUrlsRef = useRef<string[]>([]);

    const recipe = result?.spriteHop;

    const clearTempUrls = useCallback(() => {
        for (const u of objectUrlsRef.current) URL.revokeObjectURL(u);
        objectUrlsRef.current = [];
    }, []);

    const clearTweenWalk = useCallback(() => {
        for (const u of tweenUrlsRef.current) URL.revokeObjectURL(u);
        tweenUrlsRef.current = [];
        setTweenWalk(null);
        setTweenWalkUrls([]);
    }, []);

    const trackObjectUrl = useCallback((blob: Blob) => {
        const u = URL.createObjectURL(blob);
        objectUrlsRef.current.push(u);
        return u;
    }, []);

    const update = (patch: Partial<SpriteHopDraft>) => {
        if (!lockRef.current) setDraft(previous => ({ ...previous, ...patch }));
    };

    useEffect(() => {
        try { localStorage.setItem(draftKey(), JSON.stringify(draft)); }
        catch { setNotice('草稿保存失败，请检查存储空间。'); }
    }, [draft]);

    useEffect(() => registerCacheDirectorySaver(async () => {
        if (lockRef.current) throw new Error('涂鸦精灵正在生成或保存，请完成后再切换存储位置。');
        localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    }), []);

    useEffect(() => {
        aliveRef.current = true;
        const reset = () => {
            clearTempUrls();
            clearTweenWalk();
            rawFramesRef.current = {};
            setDraft(loadDraft());
            setResult(null);
            setLiveFrameUrls({});
            setFrameStates({ idle: 'idle', walk1: 'idle', walk2: 'idle', walk3: 'idle', walk4: 'idle', action: 'idle' });
            setPinnedFrame(null);
            setOlder([]);
            setPicker(null);
            setLightbox(null);
            setEpoch(value => value + 1);
        };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        const refresh = () => setRevision(value => value + 1);
        const unsubscribe = apiConfigManager.subscribe(refresh);
        return () => {
            aliveRef.current = false;
            abortRef.current?.abort();
            clearTempUrls();
            clearTweenWalk();
            setStudioBusy('canvas', ownerRef.current, false);
            unsubscribe();
            window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        };
    }, [clearTempUrls, clearTweenWalk]);

    useEffect(() => {
        const id = draft.resultId;
        if (!id || result?.id === id) return;
        let current = true;
        void lookupHistoryItemByIdFromAuthority(id).then(async item => {
            const parsed = parseSpriteHopRecipe(item?.spriteHop);
            const restored = parsed && await restoreSpriteHopPreviews(parsed);
            if (current && item && restored) {
                rawFramesRef.current = {};
                clearTweenWalk();
                setResult({ ...item, spriteHop: restored });
                const keys = frameKeysForMode(restored.draft.frameMode);
                const urls: Partial<Record<SpriteHopFrameKey, string>> = {};
                const states: Partial<Record<SpriteHopFrameKey, FrameStatus>> = {};
                for (const key of keys) {
                    const f = restored.frames[key];
                    if (f?.preview) {
                        urls[key] = f.preview;
                        states[key] = 'ready';
                    } else {
                        states[key] = 'idle';
                    }
                }
                setLiveFrameUrls(urls);
                setFrameStates(states);
            }
        }).catch(() => {
            if (current) setNotice('暂时无法读取上次精灵结果，可从生成记录恢复。');
        });
        return () => { current = false; };
    }, [draft.resultId, epoch, result?.id, clearTweenWalk]);

    useEffect(() => {
        if (!host) {
            setPicker(null);
            setLightbox(null);
            setSketchOpen(false);
            setActiveDropdown(null);
        }
    }, [host]);

    useEffect(() => {
        if (picker && host) dialogRef.current?.showModal();
        else dialogRef.current?.close();
    }, [picker, host]);

    useEffect(() => {
        if (!picker) return;
        let current = true;
        setLoading(true);
        setQuery('');
        setLimit(48);
        void loadAllHistoryPages({ mediaType: 'image' })
            .then(page => { if (current) setOlder(page.items); })
            .catch(error => { if (current) setNotice(errorText(error)); })
            .finally(() => { if (current) setLoading(false); });
        return () => { current = false; };
    }, [picker]);

    const records = useMemo(
        () => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([
            ...new Map([...older, ...history].map(item => [item.id, item])).values(),
        ])).filter(item => item.type === 'image' && item.status === 'completed')
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
        [older, history],
    );
    const sessions = records.filter(item => item.studioTool === 'sprite-hop' && item.spriteHop && label(item).toLowerCase().includes(query.toLowerCase()));
    const assets = (sourceTab === 'canvas' ? motionCanvasAssets(picker === 'input' ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset))
        .filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));

    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(c => c.enabled !== false)), [apiConfigs, revision]);
    const config = models.find(model => model.id === draft.modelId) || models[0];
    const resolutions = config?.resolutions?.length ? config.resolutions : getResolutionsForModel(config?.id || '');
    const ratios = config?.ratios?.length ? config.ratios : getRatiosForModel(config?.id || '');
    const resolution = resolutions.includes(draft.resolution)
        ? draft.resolution
        : (resolutions.includes('Auto') ? 'Auto' : resolutions[0] || 'Auto');
    const selectedKeyId = draft.savedApiKeyId || savedApiKeyIdFromPlatformGroup(draft.group);
    const keyValue = selectedKeyId ? platformGroupForSavedApiKey(selectedKeyId) : draft.group || PLATFORM_GROUP_AUTO;

    const nativeSupported = supportsNativeTransparentModel(config);
    const effectiveNative = resolveSpriteHopNativeTransparent(draft, config);
    const problem = spriteHopProblem(draft) || (config && ratios.length && !ratios.includes('1:1') ? '当前模型不支持 1:1 比例，请切换模型。' : '');

    const runAction = async (message: string, task: (signal: AbortSignal) => Promise<void>, showProgress = false) => {
        if (lockRef.current) return;
        if (isStorageTransactionActive()) {
            setNotice('存储位置正在切换，请稍后再试。');
            return;
        }
        const controller = new AbortController();
        abortRef.current = controller;
        lockRef.current = true;
        setBusy(message);
        setProcessing(showProgress);
        setProgress(0);
        setActiveDropdown(null);
        setNotice('');
        setStudioBusy('canvas', ownerRef.current, true);
        try {
            await task(controller.signal);
        } catch (error) {
            if (aliveRef.current) {
                setNotice(controller.signal.aborted ? '已停止涂鸦精灵任务，草稿与已有成果已保留。' : errorText(error));
            }
        } finally {
            lockRef.current = false;
            abortRef.current = null;
            setStudioBusy('canvas', ownerRef.current, false);
            if (aliveRef.current) {
                setBusy('');
                setProcessing(false);
            }
        }
    };

    const importFile = async (file: File, signal: AbortSignal) => {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) {
            throw new Error('请选择 PNG、JPG 或 WebP 图片。');
        }
        if (!file.size || file.size > 36 * 1024 * 1024) {
            throw new Error('角色图需大于 0 且不超过 36 MB。');
        }
        const bmp = await createImageBitmap(file);
        const { width, height } = bmp;
        bmp.close();
        if (width * height > 16777216) throw new Error('图片超过 1677 万像素，请缩小后重试。');
        signal.throwIfAborted();
        const source = await storeMatteMedia(file, file.name, crypto.randomUUID(), width, height);
        signal.throwIfAborted();
        if (aliveRef.current) {
            setDraft(previous => ({ ...previous, source }));
            setPicker(null);
            setNotice('已导入角色参考，点「生成 4 帧精灵」即可制作透明动画。');
        }
    };

    const upload = (file: File) => void runAction('正在保存角色图片…', signal => importFile(file, signal));
    const pickSource = (asset: MotionAsset) => void runAction('正在读取角色素材…', async signal => {
        const file = await readMotionAssetFile(asset);
        signal.throwIfAborted();
        await importFile(file, signal);
    });

    const handlePaste = (event: ReactClipboardEvent<HTMLElement>) => {
        if (lockRef.current || sketchOpen || picker) return;
        const target = event.target as HTMLElement | null;
        if (target && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return;
        const items = event.clipboardData?.items;
        if (!items) return;
        for (const item of Array.from(items)) {
            if (item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) {
                    event.preventDefault();
                    upload(file);
                    return;
                }
            }
        }
    };

    const persistPackedFrames = async (
        snapshot: SpriteHopDraft,
        rawFrames: Partial<Record<SpriteHopFrameKey, SpriteHopRawFrame>>,
        modelName: string,
        signal: AbortSignal,
    ) => {
        const packed = await normalizeAndPackSpriteHop(rawFrames, snapshot);
        signal.throwIfAborted();
        const id = crypto.randomUUID();
        const sheetMedia = await storeMatteMedia(
            packed.sheetBlob,
            `涂鸦精灵-${packed.sheetWidth}x${packed.sheetHeight}.png`,
            id,
            packed.sheetWidth,
            packed.sheetHeight,
            packed.sheetThumbnail,
        );
        signal.throwIfAborted();

        const keys = frameKeysForMode(snapshot.frameMode);
        const storedFrames: Partial<Record<SpriteHopFrameKey, SpriteHopFrameAsset>> = {};
        const prompts: Partial<Record<SpriteHopFrameKey, string>> = {};
        const nextPreviewUrls: Partial<Record<SpriteHopFrameKey, string>> = {};
        const nextStates: Partial<Record<SpriteHopFrameKey, FrameStatus>> = {};

        for (const key of keys) {
            const raw = rawFrames[key];
            const packedCell = packed.frames[key];
            if (!raw || !packedCell) continue;
            signal.throwIfAborted();
            const rawMedia = await storeMatteMedia(raw.rawBlob, `sprite-hop-${key}-raw.png`, `${id}-${key}-raw`, raw.rawWidth, raw.rawHeight);
            signal.throwIfAborted();
            const normMedia = await storeMatteMedia(packedCell.normalizedBlob, `sprite-hop-${key}.png`, `${id}-${key}`, packed.cellSize, packed.cellSize, packedCell.previewBlob);
            signal.throwIfAborted();
            const previewStored = await storeVideoFramePreview(packedCell.previewBlob, `${id}-${key}-thumb`);
            storedFrames[key] = {
                key,
                label: packedCell.label,
                raw: rawMedia,
                normalized: normMedia,
                preview: previewStored.preview,
                previewAssetId: previewStored.previewAssetId,
                bounds: packedCell.bounds,
            };
            prompts[key] = raw.prompt;
            nextPreviewUrls[key] = previewStored.preview;
            nextStates[key] = 'ready';
        }

        const nextDraft: SpriteHopDraft = { ...snapshot, resultId: id };
        const viewTitle = SPRITE_HOP_VIEWS.find(v => v.id === snapshot.view)?.shortLabel || snapshot.view;
        const item: HistoryItem = {
            id,
            type: 'image',
            status: 'completed',
            progress: 100,
            url: sheetMedia.url,
            originalUrl: sheetMedia.url || undefined,
            thumbnailUrl: sheetMedia.thumbnailUrl,
            _assetId: sheetMedia.assetId,
            _ossRemoteUrl: sheetMedia.assetId ? undefined : sheetMedia.url,
            _ossThumbnailUrl: sheetMedia.assetId ? undefined : sheetMedia.thumbnailUrl,
            _globalOssUrlOnly: !sheetMedia.assetId,
            ossUploaded: !sheetMedia.assetId,
            width: sheetMedia.width,
            height: sheetMedia.height,
            modelName,
            prompt: `涂鸦精灵 · ${viewTitle} · ${keys.length} 帧 · ${sanitizeActionLabel(snapshot.actionLabel)} · ${packed.sheetWidth}×${packed.sheetHeight}`,
            studioTool: 'sprite-hop',
            spriteHop: {
                draft: nextDraft,
                sheet: sheetMedia,
                frames: storedFrames,
                atlas: packed.atlas,
                prompts,
            },
            ...teachingTag(),
            ...createHistoryTimeFields(),
        };
        if (!aliveRef.current) return;
        setHistory(items => [item, ...items.filter(old => old.id !== item.id)]);
        await persistHistoryToStorage([item], { force: true });
        if (aliveRef.current) {
            clearTempUrls();
            clearTweenWalk();
            rawFramesRef.current = { ...rawFrames };
            setResult(item);
            setDraft(nextDraft);
            setLiveFrameUrls(nextPreviewUrls);
            setFrameStates(nextStates);
            setPinnedFrame(null);
            const alphaSummary = keys.every(k => rawFrames[k]?.usedNativeAlpha)
                ? '原生 RGBA 透明直出'
                : '已自动去背修边与脚底对齐';
            setNotice(`${keys.length} 帧精灵已生成并保存到历史（${alphaSummary}，${packed.sheetWidth} × ${packed.sheetHeight}）。`);
        }
    };

    const generateAll = () => void runAction('第 1 步：绘制待机基准帧…', async signal => {
        if (!config) throw new Error('请先配置并启用图像模型。');
        if (problem) throw new Error(problem);
        if (selectedKeyId && !savedKeys.some(k => k.id === selectedKeyId)) {
            throw new Error('所选 Key 已不可用，请重新选择。');
        }
        const snapshot: SpriteHopDraft = structuredClone({
            ...draftRef.current,
            actionLabel: sanitizeActionLabel(draftRef.current.actionLabel),
            modelId: config.id,
            resolution,
            group: draftRef.current.group || PLATFORM_GROUP_AUTO,
            savedApiKeyId: selectedKeyId || '',
        });
        const keys = frameKeysForMode(snapshot.frameMode);

        clearTempUrls();
        clearTweenWalk();
        setPinnedFrame(null);
        const initStates: Partial<Record<SpriteHopFrameKey, FrameStatus>> = {};
        for (const k of keys) initStates[k] = k === 'idle' ? 'drawing' : 'idle';
        setFrameStates(initStates);
        setProgress(4);

        // Beat 1: Generate idle anchor frame from user's uploaded photo or sketch
        const sourceDataUrl = await sourceMediaToDataUrl(snapshot);
        signal.throwIfAborted();
        const idleFrame = await generateSpriteHopFrame(
            'idle',
            sourceDataUrl,
            snapshot,
            config,
            runEditImage,
            signal,
            n => { if (aliveRef.current) setProgress(Math.round(5 + n * 0.22)); },
        );
        signal.throwIfAborted();

        const partialPacked = await normalizeAndPackSpriteHop({ idle: idleFrame }, snapshot);
        signal.throwIfAborted();
        if (aliveRef.current) {
            const idleUrl = trackObjectUrl(partialPacked.frames.idle!.normalizedBlob);
            setLiveFrameUrls({ idle: idleUrl });
            setFrameStates(prev => ({ ...prev, idle: 'ready', walk1: 'drawing', action: 'drawing' }));
            setBusy(`第 2 步：以待机帧为锚点并行绘制「${frameDisplayLabel('walk1', snapshot.actionLabel, snapshot.frameMode)}」与「${snapshot.actionLabel}」…`);
            setProgress(28);
        }

        // Beat 2: Generate walk1 + action in parallel anchored on idle
        const idleRefUrl = processImageToDataUrl(idleFrame.cleanImage);
        const beat2Keys: SpriteHopFrameKey[] = ['walk1', 'action'];
        const beat2Progress: Record<string, number> = { walk1: 0, action: 0 };
        const syncBeat2Progress = () => {
            if (!aliveRef.current) return;
            const avg = (beat2Progress.walk1 + beat2Progress.action) / 2;
            setProgress(Math.round(28 + avg * 0.28));
        };

        const [walk1Frame, actionFrame] = await Promise.all(beat2Keys.map(async (key, idx) => {
            const frame = await generateSpriteHopFrame(
                key,
                idleRefUrl,
                snapshot,
                config,
                runEditImage,
                signal,
                n => {
                    beat2Progress[key] = n;
                    syncBeat2Progress();
                },
                idx * 350,
            );
            if (aliveRef.current) {
                const tempPack = await normalizeAndPackSpriteHop({ idle: idleFrame, [key]: frame }, snapshot);
                const previewUrl = trackObjectUrl(tempPack.frames[key]!.normalizedBlob);
                setLiveFrameUrls(prev => ({ ...prev, [key]: previewUrl }));
                setFrameStates(prev => ({ ...prev, [key]: 'ready' }));
            }
            return frame;
        }));
        signal.throwIfAborted();

        // Beat 3: Generate complementary walk frames passing [idle, walk1] as dual contrast reference
        // so legs & arms are guaranteed opposite to walk1 (no duplicate same-leg strides!).
        const beat3Keys: SpriteHopFrameKey[] = snapshot.frameMode === '6'
            ? ['walk2', 'walk3', 'walk4']
            : ['walk2'];
        const walk1RefUrl = processImageToDataUrl(walk1Frame.cleanImage);

        if (aliveRef.current) {
            setFrameStates(prev => {
                const next = { ...prev };
                for (const k of beat3Keys) next[k] = 'drawing';
                return next;
            });
            setBusy(snapshot.frameMode === '6'
                ? '第 3 步：对照迈步 A 并行绘制过渡 A、反向跨出 B 与过渡 B…'
                : '第 3 步：对照迈步 1 生成反向迈步 2（防左右脚画重）…');
            setProgress(58);
        }

        const beat3Progress: Record<string, number> = Object.fromEntries(beat3Keys.map(k => [k, 0]));
        const syncBeat3Progress = () => {
            if (!aliveRef.current) return;
            const avg = beat3Keys.reduce((sum, k) => sum + beat3Progress[k], 0) / beat3Keys.length;
            setProgress(Math.round(58 + avg * 0.34));
        };

        const beat3Results = await Promise.all(beat3Keys.map(async (key, idx) => {
            const frame = await generateSpriteHopFrame(
                key,
                idleRefUrl,
                snapshot,
                config,
                runEditImage,
                signal,
                n => {
                    beat3Progress[key] = n;
                    syncBeat3Progress();
                },
                idx * 350,
                [walk1RefUrl],
            );
            if (aliveRef.current) {
                const tempPack = await normalizeAndPackSpriteHop({ idle: idleFrame, walk1: walk1Frame, [key]: frame }, snapshot);
                const previewUrl = trackObjectUrl(tempPack.frames[key]!.normalizedBlob);
                setLiveFrameUrls(prev => ({ ...prev, [key]: previewUrl }));
                setFrameStates(prev => ({ ...prev, [key]: 'ready' }));
            }
            return [key, frame] as const;
        }));

        signal.throwIfAborted();
        if (aliveRef.current) {
            setBusy('正在统一缩放、脚底基线对齐并打包图集…');
            setProgress(93);
        }

        const allRaw: Partial<Record<SpriteHopFrameKey, SpriteHopRawFrame>> = {
            idle: idleFrame,
            walk1: walk1Frame,
            action: actionFrame,
        };
        for (const [key, frame] of beat3Results) {
            allRaw[key] = frame;
        }
        await persistPackedFrames(snapshot, allRaw, config.modelName, signal);
        if (aliveRef.current) setProgress(100);
    }, true);

    const hydrateRawFramesFromRecipe = async (currentRecipe: SpriteHopRecipe, signal: AbortSignal) => {
        const hydrated: Partial<Record<SpriteHopFrameKey, SpriteHopRawFrame>> = { ...rawFramesRef.current };
        const keys = frameKeysForMode(currentRecipe.draft.frameMode);
        for (const key of keys) {
            if (hydrated[key]) continue;
            const asset = currentRecipe.frames[key];
            if (!asset) continue;
            signal.throwIfAborted();
            const normBlob = await matteOriginalBlob(asset.normalized);
            const cleanImage = await blobToProcessImage(normBlob);
            const rawBlob = await matteOriginalBlob(asset.raw).catch(() => normBlob);
            hydrated[key] = {
                key,
                rawBlob,
                rawWidth: asset.raw.width,
                rawHeight: asset.raw.height,
                cleanImage,
                bounds: measureAlphaBounds(cleanImage.data, cleanImage.width, cleanImage.height),
                prompt: currentRecipe.prompts[key] || '',
                usedNativeAlpha: true,
            };
        }
        return hydrated;
    };

    const regenerateFrame = (key: SpriteHopFrameKey) => void runAction(`正在重绘「${frameDisplayLabel(key, draft.actionLabel, activeFrameMode)}」帧…`, async signal => {
        if (!config) throw new Error('请先配置并启用图像模型。');
        if (!recipe) throw new Error('请先完成一次生成后再单帧重绘。');
        if (selectedKeyId && !savedKeys.some(k => k.id === selectedKeyId)) {
            throw new Error('所选 Key 已不可用，请重新选择。');
        }
        const snapshot: SpriteHopDraft = structuredClone({
            ...draftRef.current,
            frameMode: recipe.draft.frameMode,
            actionLabel: sanitizeActionLabel(draftRef.current.actionLabel),
            modelId: config.id,
            resolution,
            group: draftRef.current.group || PLATFORM_GROUP_AUTO,
            savedApiKeyId: selectedKeyId || '',
        });
        setFrameStates(prev => ({ ...prev, [key]: 'drawing' }));
        const existingRaw = await hydrateRawFramesFromRecipe(recipe, signal);
        signal.throwIfAborted();
        const refDataUrl = key === 'idle'
            ? await sourceMediaToDataUrl(snapshot)
            : existingRaw.idle
                ? processImageToDataUrl(existingRaw.idle.cleanImage)
                : await sourceMediaToDataUrl(snapshot);
        const needsWalk1Contrast = (key === 'walk2' || key === 'walk3' || key === 'walk4') && Boolean(existingRaw.walk1);
        const extraRefs = needsWalk1Contrast ? [processImageToDataUrl(existingRaw.walk1!.cleanImage)] : [];
        signal.throwIfAborted();
        const updatedFrame = await generateSpriteHopFrame(
            key,
            refDataUrl,
            snapshot,
            config,
            runEditImage,
            signal,
            n => { if (aliveRef.current) setProgress(Math.round(n * 0.85)); },
            0,
            extraRefs,
        );
        signal.throwIfAborted();
        const merged = { ...existingRaw, [key]: updatedFrame };
        if (aliveRef.current) {
            setBusy('正在重新对齐脚底并更新图集…');
            setProgress(92);
        }
        await persistPackedFrames(snapshot, merged, config.modelName, signal);
        if (aliveRef.current) setProgress(100);
    }, true);

    const runLocalTween = (targetCount: 8 | 12) => void runAction(`正在本地光流补帧（${targetCount} 帧走路）…`, async signal => {
        if (!recipe) throw new Error('请先生成角色帧后再进行本地光流补帧。');
        const keys = frameKeysForMode(recipe.draft.frameMode);
        const frameBlobs: Partial<Record<SpriteHopFrameKey, Blob>> = {};
        for (const key of keys) {
            const asset = recipe.frames[key];
            if (asset) {
                signal.throwIfAborted();
                frameBlobs[key] = await matteOriginalBlob(asset.normalized);
            }
        }
        const cell = recipe.atlas.meta.cellSize || 512;
        const output = await buildOpticalFlowWalkCycle({
            frameBlobs,
            frameMode: recipe.draft.frameMode,
            cellSize: cell,
            targetCount,
            pixelated: recipe.draft.style === 'pixel',
            signal,
            onProgress: n => { if (aliveRef.current) setProgress(n); },
        });
        signal.throwIfAborted();
        if (aliveRef.current) {
            for (const u of tweenUrlsRef.current) URL.revokeObjectURL(u);
            const urls = output.frameBlobs.map(b => URL.createObjectURL(b));
            tweenUrlsRef.current = urls;
            setTweenWalk(output);
            setTweenWalkUrls(urls);
            setPinnedFrame(null);
            setStageTab('stage');
            setNotice(`已完成本地光流补帧：走路循环升级为 ${output.targetCount} 帧（${output.sheetWidth} × ${output.sheetHeight}，零 API 消耗）。`);
        }
    }, true);

    const restoreSession = (item: HistoryItem) => void runAction('正在恢复涂鸦精灵记录…', async signal => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) };
        const parsed = parseSpriteHopRecipe(full.spriteHop);
        if (!parsed) throw new Error('此记录的帧信息不完整，请选择其他记录。');
        const restored = await restoreSpriteHopPreviews(parsed);
        signal.throwIfAborted();
        if (aliveRef.current) {
            clearTempUrls();
            clearTweenWalk();
            rawFramesRef.current = {};
            setResult({ ...full, spriteHop: restored });
            setDraft({ ...restored.draft, resultId: item.id });
            const keys = frameKeysForMode(restored.draft.frameMode);
            const urls: Partial<Record<SpriteHopFrameKey, string>> = {};
            const states: Partial<Record<SpriteHopFrameKey, FrameStatus>> = {};
            for (const key of keys) {
                const f = restored.frames[key];
                if (f?.preview) {
                    urls[key] = f.preview;
                    states[key] = 'ready';
                } else {
                    states[key] = 'idle';
                }
            }
            setLiveFrameUrls(urls);
            setFrameStates(states);
            setPinnedFrame(null);
            setStageTab('stage');
            setPicker(null);
            setNotice(`已恢复角色设置、${keys.length} 帧透明精灵与图集。`);
        }
    });

    const downloadAsset = (kind: 'png' | 'json' | 'gif' | 'zip' | 'tween-png' | 'tween-gif') => void runAction('正在导出精灵素材…', async signal => {
        if (!recipe || !result) return;
        const actionName = sanitizeActionLabel(recipe.draft.actionLabel);
        const keys = frameKeysForMode(recipe.draft.frameMode);
        const actualCell = recipe.atlas.meta.cellSize || Math.round((result.width || 1024) / keys.length);
        let blob: Blob;
        let filename: string;
        if (kind === 'tween-png' && tweenWalk) {
            blob = tweenWalk.sheetBlob;
            filename = `Atelier-涂鸦精灵-光流走路${tweenWalk.targetCount}帧-${tweenWalk.sheetWidth}x${tweenWalk.sheetHeight}.png`;
        } else if (kind === 'tween-gif' && tweenWalk) {
            blob = tweenWalk.gifBlob;
            filename = `Atelier-涂鸦精灵-光流走路${tweenWalk.targetCount}帧.gif`;
        } else if (kind === 'png') {
            blob = await matteOriginalBlob({
                url: result.originalUrl || result.url,
                assetId: result._assetId,
                width: result.width || actualCell * keys.length,
                height: result.height || actualCell,
            });
            filename = `Atelier-涂鸦精灵-${actionName}-${actualCell * keys.length}x${actualCell}.png`;
        } else if (kind === 'json') {
            blob = new Blob([JSON.stringify(recipe.atlas, null, 2)], { type: 'application/json' });
            filename = `Atelier-涂鸦精灵-${actionName}-atlas.json`;
        } else if (kind === 'gif') {
            const images: Partial<Record<SpriteHopFrameKey, Awaited<ReturnType<typeof blobToProcessImage>>>> = {};
            for (const key of keys) {
                const asset = recipe.frames[key] || recipe.frames.idle!;
                const frameBlob = await matteOriginalBlob(asset.normalized);
                signal.throwIfAborted();
                images[key] = await blobToProcessImage(frameBlob);
            }
            blob = buildSpriteHopGif(images, actualCell, recipe.draft.style === 'pixel', recipe.draft.frameMode);
            filename = `Atelier-涂鸦精灵-${actionName}.gif`;
        } else {
            const sheetBlob = await matteOriginalBlob({
                url: result.originalUrl || result.url,
                assetId: result._assetId,
                width: result.width || actualCell * keys.length,
                height: result.height || actualCell,
            });
            const frameBlobs: Partial<Record<SpriteHopFrameKey, Blob>> = {};
            for (const key of keys) {
                const asset = recipe.frames[key];
                if (asset) {
                    signal.throwIfAborted();
                    frameBlobs[key] = await matteOriginalBlob(asset.normalized);
                }
            }
            blob = await buildSpriteHopZip({
                sheetBlob,
                atlas: recipe.atlas,
                frameBlobs,
                prompts: recipe.prompts,
                tweenWalk,
            });
            filename = `Atelier-涂鸦精灵-${actionName}.zip`;
        }
        signal.throwIfAborted();
        const saved = await downloadBlobToUserFolder(blob, filename, 'image');
        if (!saved.ok) throw new Error(saved.error || '导出未完成。');
        if (aliveRef.current) setNotice(saved.hint);
    });

    const previewEntry = result ? studioHistoryImageEntry(result) : null;
    const disabled = !!busy;
    const hasGeneratedFrames = Boolean(liveFrameUrls.idle);
    const activeFrameMode: SpriteHopFrameMode = (processing ? draft.frameMode : recipe?.draft.frameMode) || draft.frameMode;
    const displayFrameKeys = frameKeysForMode(activeFrameMode);
    const plannedFrameCount = draft.frameMode === '6' ? 6 : 4;
    const actualCellSize = recipe?.atlas?.meta?.cellSize || (draft.cellSize === 'auto' ? null : draft.cellSize);
    const sheetSizeSummary = actualCellSize
        ? `${actualCellSize * displayFrameKeys.length} × ${actualCellSize} RGBA`
        : tUi('自适应分辨率 RGBA');

    if (!host) return null;

    return createPortal(
        <section
            className={`ed-workspace im-workspace sh-workspace ${isDark ? 'is-dark' : 'is-light'}`}
            aria-label={tUi('涂鸦精灵')}
            onPaste={handlePaste}
            onKeyDown={event => {
                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !disabled && !problem && config && !picker && !sketchOpen && !lightbox) {
                    event.preventDefault();
                    generateAll();
                }
            }}
        >
            <input
                hidden
                ref={inputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={e => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) upload(file);
                }}
            />

            <header className="ed-header">
                <button type="button" className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}>
                    <ArrowLeft size={18} />
                </button>
                <div>
                    <h1>{tUi('涂鸦精灵')}</h1>
                    <p>{tUi('游戏 / 照片或手绘涂鸦生成 4 帧/6 帧透明角色，60fps 试玩、本地光流补帧并导出图集')}</p>
                </div>
                <button type="button" disabled={disabled} onClick={() => setPicker('results')}>
                    <History size={15} />
                    {tUi('生成记录')}
                </button>
            </header>

            <div className="ed-body">
                <main className="ed-main">
                    <div className="ed-stage-head">
                        <div className="ed-segment">
                            <button
                                type="button"
                                aria-pressed={stageTab === 'stage'}
                                onClick={() => setStageTab('stage')}
                            >
                                {tUi('互动试玩')}
                            </button>
                            <button
                                type="button"
                                disabled={!result}
                                aria-pressed={stageTab === 'sheet'}
                                onClick={() => setStageTab('sheet')}
                            >
                                {tUi('序列图集')}
                            </button>
                        </div>
                        <small>
                            {`${sheetSizeSummary} · ${displayFrameKeys.length} ${tUi('帧')} · ${SPRITE_HOP_VIEWS.find(v => v.id === draft.view)?.label || ''}`}
                        </small>
                    </div>

                    <div className="sh-stage-wrap">
                        {stageTab === 'stage' || !previewEntry ? (
                            <SpriteHopStage
                                active={Boolean(host) && stageTab === 'stage' && !sketchOpen && !picker && !lightbox}
                                view={draft.view}
                                frameMode={activeFrameMode}
                                actionLabel={sanitizeActionLabel(draft.actionLabel)}
                                pixelated={draft.style === 'pixel'}
                                backdrop={backdrop}
                                onBackdropChange={setBackdrop}
                                frameUrls={liveFrameUrls}
                                tweenWalkUrls={tweenWalkUrls}
                                pinnedFrame={pinnedFrame}
                                onUnpinFrame={() => setPinnedFrame(null)}
                                hasGeneratedFrames={hasGeneratedFrames}
                            />
                        ) : (
                            <div
                                className={`sh-sheet-preview ${backdrop === 'checker' ? 'im-bg-checker' : ''} ${draft.style === 'pixel' ? 'is-pixel' : ''}`}
                                style={backdrop === 'dark' ? { background: '#14161c' } : backdrop === 'studio' ? { background: '#ece8df' } : undefined}
                            >
                                <StudioGenerationMedia thumbnailOnly entry={previewEntry} />
                            </div>
                        )}

                        {processing && (
                            <div className="sh-progress-overlay">
                                <ToolGenerationProgress label={tUi(busy)} progress={progress} />
                            </div>
                        )}
                    </div>

                    {/* 4-frame or 6-frame Sprite Strip with single-frame inspect & regenerate */}
                    <div className={`sh-strip${displayFrameKeys.length === 6 ? ' is-six' : ''}`} aria-label={tUi('精灵帧条')}>
                        {displayFrameKeys.map(key => {
                            const url = liveFrameUrls[key];
                            const status = frameStates[key] || 'idle';
                            const title = frameDisplayLabel(key, draft.actionLabel, activeFrameMode);
                            const pinned = pinnedFrame === key;
                            return (
                                <div key={key} className={`sh-strip-cell${pinned ? ' is-pinned' : ''}`}>
                                    <button
                                        type="button"
                                        className={`sh-strip-main ${backdrop === 'checker' ? 'im-bg-checker' : `is-backdrop-${backdrop}`} ${draft.style === 'pixel' ? 'is-pixel' : ''}`}
                                        disabled={!url}
                                        aria-pressed={pinned}
                                        onClick={() => {
                                            setStageTab('stage');
                                            setPinnedFrame(prev => (prev === key ? null : key));
                                        }}
                                    >
                                        {status === 'drawing' ? (
                                            <span className="sh-strip-placeholder">
                                                <Loader2 size={18} className="ed-spin" />
                                                {tUi('绘制中…')}
                                            </span>
                                        ) : url ? (
                                            <img src={url} alt={title} />
                                        ) : (
                                            <span className="sh-strip-placeholder">{tUi('待生成')}</span>
                                        )}
                                    </button>
                                    <div className="sh-strip-foot">
                                        <span title={title}>{tUi(title)}</span>
                                        {recipe && url && (
                                            <button
                                                type="button"
                                                className="sh-reroll-btn"
                                                disabled={disabled}
                                                title={tUi('单独重绘「{0}」帧', title)}
                                                onClick={() => regenerateFrame(key)}
                                            >
                                                <RefreshCw size={11} />
                                                {tUi('重绘')}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {result && (
                        <>
                            <div className="sh-tween-bar" role="group" aria-label={tUi('本地光流补帧')}>
                                <strong>
                                    <FastForward size={13} />
                                    {tUi('本地光流补帧')}
                                </strong>
                                <button
                                    type="button"
                                    disabled={disabled}
                                    aria-pressed={!tweenWalk}
                                    onClick={clearTweenWalk}
                                >
                                    {tUi('原关键帧')}
                                </button>
                                <button
                                    type="button"
                                    disabled={disabled}
                                    aria-pressed={tweenWalk?.targetCount === 8}
                                    onClick={() => runLocalTween(8)}
                                >
                                    {tUi('补帧 · 8 帧走路')}
                                </button>
                                <button
                                    type="button"
                                    disabled={disabled}
                                    aria-pressed={tweenWalk?.targetCount === 12}
                                    onClick={() => runLocalTween(12)}
                                >
                                    {tUi('补帧 · 12 帧走路')}
                                </button>
                                {tweenWalk && (
                                    <>
                                        <button type="button" disabled={disabled} onClick={() => downloadAsset('tween-png')}>
                                            <Download size={12} />
                                            {tUi('导出补帧 PNG')}
                                        </button>
                                        <button type="button" disabled={disabled} onClick={() => downloadAsset('tween-gif')}>
                                            <Download size={12} />
                                            {tUi('导出补帧 GIF')}
                                        </button>
                                    </>
                                )}
                            </div>

                            <div className="sh-export-bar">
                                <p className="ed-hint">
                                    {tUi(tweenWalk
                                        ? `已启用本地 ${tweenWalk.targetCount} 帧光流走路（零 API 费用）；完整 ZIP 会同时打包原图集与补帧走路序列。`
                                        : '点击上方任意单帧可定格验边或单独重绘；支持本地一键光流补帧与标准 RGBA8888 图集导出。')}
                                </p>
                            <button type="button" disabled={disabled} onClick={() => downloadAsset('png')}>
                                <Download size={12} />
                                {tUi('导出 PNG')}
                            </button>
                            <button type="button" disabled={disabled} onClick={() => downloadAsset('json')}>
                                <Download size={12} />
                                {tUi('导出 JSON')}
                            </button>
                            <button type="button" disabled={disabled} onClick={() => downloadAsset('gif')}>
                                <Download size={12} />
                                {tUi('导出 GIF')}
                            </button>
                            <button type="button" disabled={disabled} onClick={() => downloadAsset('zip')}>
                                <Download size={12} />
                                {tUi('完整 ZIP')}
                            </button>
                            <button
                                type="button"
                                disabled={disabled || !previewEntry}
                                onPointerEnter={preloadLightbox}
                                onFocus={preloadLightbox}
                                onClick={event => previewEntry && setLightbox(studioMediaPreview(previewEntry, event.currentTarget, { title: '涂鸦精灵图集' }))}
                            >
                                <Maximize2 size={12} />
                                {tUi('查看原图')}
                            </button>
                            <button
                                type="button"
                                disabled={disabled || !onSendToCanvas}
                                onClick={() => void runAction('正在发送精灵图集到画布…', async () => {
                                    if (await onSendToCanvas?.([result]) === false) throw new Error('发送未完成，请重试。');
                                    if (aliveRef.current) setNotice('透明精灵图集已发送到画布。');
                                })}
                            >
                                <ArrowUpRight size={13} />
                                {tUi('发送到画布')}
                            </button>
                        </div>
                        </>
                    )}
                </main>

                <aside className="ed-sidebar">
                    <div className="ed-settings">
                        <section>
                            <div className="ed-row">
                                <strong>{tUi('角色图片或涂鸦')}</strong>
                                {draft.source && (
                                    <button
                                        type="button"
                                        className="ed-icon"
                                        disabled={disabled}
                                        aria-label={tUi('移除角色图片')}
                                        onClick={() => update({ source: undefined })}
                                    >
                                        <X size={13} />
                                    </button>
                                )}
                            </div>
                            <button
                                type="button"
                                className="ed-upload"
                                disabled={disabled}
                                onClick={() => inputRef.current?.click()}
                                onDragOver={e => e.preventDefault()}
                                onDrop={e => {
                                    e.preventDefault();
                                    if (!disabled && e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]);
                                }}
                            >
                                {draft.source ? (
                                    <StudioGenerationMedia thumbnailOnly entry={mediaEntry(draft.source)} />
                                ) : (
                                    <>
                                        <Upload size={22} />
                                        {tUi('上传、拖入或 Ctrl+V 粘贴角色图')}
                                    </>
                                )}
                            </button>
                            <div className="ed-input-actions">
                                <button type="button" disabled={disabled} onClick={() => setSketchOpen(true)}>
                                    <Pencil size={12} />
                                    {tUi('手绘涂鸦')}
                                </button>
                                <button type="button" disabled={disabled} onClick={() => { setSourceTab('history'); setPicker('input'); }}>
                                    {tUi('从素材选')}
                                </button>
                            </div>
                            <p className="ed-hint">{tUi('支持真实照片、手绘草图、立绘或任意物体；将自动转成标准透明角色精灵。')}</p>
                        </section>

                        <section>
                            <strong>{tUi('游戏视角')}</strong>
                            <div className="ed-targets" role="group" aria-label={tUi('游戏视角')}>
                                {SPRITE_HOP_VIEWS.map(item => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        disabled={disabled}
                                        aria-pressed={draft.view === item.id}
                                        onClick={() => update({ view: item.id })}
                                    >
                                        {tUi(item.label)}
                                    </button>
                                ))}
                            </div>
                            <p className="ed-hint">{tUi(SPRITE_HOP_VIEWS.find(v => v.id === draft.view)?.hint || '')}</p>
                        </section>

                        <section>
                            <strong>{tUi('走路帧数模式')}</strong>
                            <div className="ed-targets" role="group" aria-label={tUi('走路帧数模式')}>
                                {([
                                    { id: '4', label: '标准 4 帧' },
                                    { id: '6', label: '丝滑 6 帧' },
                                ] as const).map(item => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        disabled={disabled}
                                        aria-pressed={draft.frameMode === item.id}
                                        onClick={() => update({ frameMode: item.id })}
                                    >
                                        {tUi(item.label)}
                                    </button>
                                ))}
                            </div>
                            <p className="ed-hint">
                                {draft.frameMode === '6'
                                    ? tUi('独立生成 4 帧完整走路（跨出 A → 过渡 A → 跨出 B → 过渡 B）+ 待机 + 动作，并对照跨出 A 防左右脚画重。')
                                    : tUi('原版轻快 4 帧（待机 + 迈步 1/2 + 动作），走路自动以待机作过渡帧拼 4 拍，迈步 2 对照迈步 1 防画重。')}
                            </p>
                        </section>

                        <section>
                            <strong>{tUi('自定义动作帧')}</strong>
                            <input
                                type="text"
                                className="sh-action-input"
                                maxLength={32}
                                disabled={disabled}
                                aria-label={tUi('自定义动作名称')}
                                placeholder={tUi('例如：跳跃、挥手、旋转、攻击、欢呼')}
                                value={draft.actionLabel}
                                onChange={e => update({ actionLabel: e.target.value })}
                            />
                            <div className="sh-chip-row">
                                {SPRITE_HOP_ACTION_PRESETS.map(preset => (
                                    <button
                                        key={preset}
                                        type="button"
                                        className="sh-chip"
                                        disabled={disabled}
                                        aria-pressed={draft.actionLabel.trim() === preset}
                                        onClick={() => update({ actionLabel: preset })}
                                    >
                                        {tUi(preset)}
                                    </button>
                                ))}
                            </div>
                        </section>

                        <section>
                            <strong>{tUi('画风与透明通道')}</strong>
                            <div className="ed-targets">
                                {(['reference', 'pixel'] as const).map(style => (
                                    <button
                                        key={style}
                                        type="button"
                                        disabled={disabled}
                                        aria-pressed={draft.style === style}
                                        onClick={() => update({ style })}
                                    >
                                        {tUi(style === 'reference' ? '沿用参考画风' : '像素精灵风')}
                                    </button>
                                ))}
                            </div>
                            <div className="ed-targets">
                                {([
                                    { id: 'auto', label: '自动透明' },
                                    { id: 'native', label: '原生透明' },
                                    { id: 'chroma', label: '纯色去背' },
                                ] as const).map(mode => (
                                    <button
                                        key={mode.id}
                                        type="button"
                                        disabled={disabled}
                                        aria-pressed={draft.backgroundMode === mode.id}
                                        onClick={() => update({ backgroundMode: mode.id })}
                                    >
                                        {tUi(mode.label)}
                                    </button>
                                ))}
                            </div>
                            {effectiveNative ? (
                                <p className="sh-alpha-status is-native">
                                    {tUi(nativeSupported
                                        ? '✓ 当前模型支持原生透明通道，将直出 RGBA 透明图'
                                        : '已强制原生透明模式；若返回实色底将自动按四角去背兜底')}
                                </p>
                            ) : (
                                <>
                                    <label className="ed-field">
                                        {tUi('去背底色')}
                                        <input
                                            type="color"
                                            aria-label={tUi('去背底色')}
                                            disabled={disabled}
                                            value={draft.chromaColor}
                                            onChange={e => update({ chromaColor: e.target.value })}
                                        />
                                    </label>
                                    <p className="ed-hint">
                                        {tUi('当前模型暂不支持原生透明底，将使用纯色底生成 + 本地自动去背修边。')}
                                    </p>
                                </>
                            )}
                            <div className="ed-targets" role="group" aria-label={tUi('输出单帧分辨率')}>
                                {SPRITE_HOP_CELL_SIZE_OPTIONS.map(size => (
                                    <button
                                        key={String(size)}
                                        type="button"
                                        disabled={disabled}
                                        aria-pressed={draft.cellSize === size}
                                        onClick={() => update({ cellSize: size })}
                                    >
                                        {size === 'auto' ? tUi('自适应') : `${size}²`}
                                    </button>
                                ))}
                            </div>
                            <p className="ed-hint">
                                {draft.cellSize === 'auto'
                                    ? tUi('输出单帧尺寸自动匹配模型生成分辨率（最高 2048²，无损保留清晰度）。')
                                    : tUi('固定单帧 {0} × {0}，导出 {1} × {0} 透明图集。', draft.cellSize, draft.cellSize * 4)}
                            </p>
                        </section>

                        <details className="ed-prompt">
                            <summary>{tUi('查看生成提示词（基准帧）')}</summary>
                            <pre>{buildSpriteHopPrompt('idle', draft, effectiveNative)}</pre>
                        </details>
                    </div>

                    <footer className="ed-generate-panel">
                        <div className="ed-model-row">
                            {config ? (
                                <ChatModelDropdown
                                    scopeId="sprite-hop"
                                    value={config.id}
                                    models={models}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    onSelect={modelId => update({ modelId })}
                                    dropdownType="sprite-hop-model"
                                    className="ed-model-picker"
                                    logoKind="image"
                                    showChannelBar
                                    channelKind="gen"
                                    menuPlacement="above"
                                    disabled={disabled}
                                />
                            ) : (
                                <p className="ed-hint">{tUi('请先配置图像模型。')}</p>
                            )}
                            {config && (
                                <PlatformGroupPicker
                                    modelId={config.id}
                                    modelConfigId={config.id}
                                    modelName={config.modelName}
                                    uiResolution={resolution}
                                    platformGroup={keyValue}
                                    onGroupChange={value => {
                                        const savedApiKeyId = savedApiKeyIdFromPlatformGroup(value);
                                        update(savedApiKeyId ? { savedApiKeyId } : { savedApiKeyId: '', group: value });
                                    }}
                                    isDark={isDark}
                                    compact
                                    plainTextButtonLabel
                                    buttonVariant="bare"
                                    persistModelSettings={false}
                                    className="ed-key-picker"
                                    disabled={disabled}
                                />
                            )}
                        </div>

                        <StudioGenerationParameters
                            scopeId="sprite-hop"
                            draft={{ kind: 'image', ratio: '1:1', resolution, count: 1, duration: '' }}
                            model={disabled ? undefined : config}
                            options={{ ratios: ['1:1'], resolutions: resolutions.length ? resolutions : ['1K'], durations: [] }}
                            counts={[1]}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onChange={value => update({ resolution: value.resolution || draft.resolution })}
                            isDark={isDark}
                        />

                        <button
                            type="button"
                            className="ed-primary"
                            disabled={disabled || !config || !!problem}
                            onClick={generateAll}
                        >
                            <Gamepad2 size={15} />
                            {tUi(result ? `重新生成 ${plannedFrameCount} 帧精灵` : `生成 ${plannedFrameCount} 帧精灵`)}
                        </button>
                        {processing && (
                            <button type="button" className="im-stop" onClick={() => abortRef.current?.abort()}>
                                <Square size={12} />
                                {tUi('停止')}
                            </button>
                        )}
                        <p className="ed-hint">
                            {tUi(problem || (draft.cellSize === 'auto'
                                ? `三步 ${plannedFrameCount} 次调用（待机 → 迈步 A & 动作 → 对照补全走路）· 透明图集自适应分辨率`
                                : `三步 ${plannedFrameCount} 次调用 · 输出 ${draft.cellSize * plannedFrameCount} × ${draft.cellSize} 透明图集`))}
                        </p>
                        {busy && !processing && <p role="status" className="ed-notice">{tUi(busy)}</p>}
                        {notice && <p role="status" className="ed-notice">{tUi(notice)}</p>}
                    </footer>
                </aside>
            </div>

            <SpriteHopSketchModal
                open={sketchOpen}
                onClose={() => setSketchOpen(false)}
                onConfirm={upload}
            />

            <dialog
                className="ed-picker"
                ref={dialogRef}
                onCancel={() => setPicker(null)}
                onClick={e => { if (e.target === e.currentTarget) setPicker(null); }}
            >
                <header>
                    <strong>{tUi(picker === 'results' ? '涂鸦精灵生成记录' : '选择角色参考')}</strong>
                    <button type="button" className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}>
                        <X size={18} />
                    </button>
                </header>
                {picker === 'input' && (
                    <div className="ed-segment">
                        {(['history', 'canvas'] as const).map(tab => (
                            <button key={tab} type="button" aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>
                                {tUi(tab === 'history' ? '图片历史' : '当前画布')}
                            </button>
                        ))}
                    </div>
                )}
                <input
                    className="ed-search"
                    aria-label={tUi('搜索记录或素材')}
                    placeholder={tUi('搜索记录或素材名称')}
                    value={query}
                    onChange={e => { setQuery(e.target.value); setLimit(48); }}
                />
                <div className="ed-picker-grid">
                    {picker === 'results'
                        ? sessions.slice(0, limit).map(item => (
                            <button key={item.id} type="button" disabled={disabled} onClick={() => restoreSession(item)}>
                                <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} />
                                <span>{label(item)}</span>
                            </button>
                        ))
                        : assets.slice(0, limit).map(asset => (
                            <button key={asset.id} type="button" disabled={disabled} onClick={() => pickSource(asset)}>
                                {asset.history
                                    ? <StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(asset.history)} />
                                    : <StudioGenerationMedia thumbnailOnly entry={{ id: asset.id, createdAt: 0, content: asset.node?.content || '', originalUrl: asset.node?.content || '', assetId: asset.assetId, thumbnailUrl: asset.node?.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} />}
                                <span>{asset.name}</span>
                            </button>
                        ))}
                </div>
                {loading
                    ? <p className="ed-hint">{tUi('正在读取历史…')}</p>
                    : !(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}
                {(picker === 'results' ? sessions.length : assets.length) > limit && (
                    <button type="button" onClick={() => setLimit(n => n + 48)}>{tUi('显示更多')}</button>
                )}
            </dialog>

            {lightbox && createPortal(
                <LightboxHost
                    item={lightbox.item}
                    openingMotion={lightbox.motion}
                    quickOpen
                    showPromptCopy={false}
                    onClose={() => setLightbox(null)}
                    toastLoading={toastLoading}
                    toastSuccess={toastSuccess}
                    toastError={toastError}
                    removeToast={removeToast}
                />,
                document.body,
            )}
        </section>,
        host,
    );
}
