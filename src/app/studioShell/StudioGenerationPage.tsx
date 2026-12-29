import { teachingDraftKey } from '../../utils/teachingMode';
import { acknowledgeStudioGenerationPrompt, getStudioGenerationPromptRequest, subscribeStudioGenerationPrompt } from './studioGenerationPromptTransfer';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { ArrowDown, ArrowUp, Box, Check, Download, History, ImagePlus, Images, Info, Loader2, Music2, KeyRound, Paintbrush, Plus, RotateCcw, Search, Send, SquarePen, Star, Upload, Video, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { getModelProviderDisplayLabel } from '../../config/api.constants';
import { getCompactGenResultEntries, isSafeMediaElementSrc, type CompactGenResultEntry } from '../../utils/compactGenVersions';
import { createNode } from '../../utils/nodeFactory';
import { assetStore } from '../../utils/assetStore';
import { StudioGenerationMedia, studioHistoryImageEntry, studioHistoryVideoEntry, studioMediaPreview } from './StudioGenerationMedia';
import { resolveHistoryItemForInputImageCanvas, resolveLocalUrlForInputImageCanvas } from '../../utils/inputImageCanvasDrop';
import { buildUrlOnlyNodePatch, isGlobalOssUploadEnabled, uploadGlobalMaterialFile } from '../../utils/globalOssMaterial';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ModelBrandLogo } from '../../components/UI/ModelBrandLogo';
import type { LightboxItem } from '../../components/UI/Lightbox';
import type { UploadLightboxMotion } from '../../components/nodes/inputImage/UploadFullscreenView';
import { LightboxHost, preloadLightbox } from '../LightboxHost';
import { conversationMediaModels } from '../../utils/chatAgentGenPrefs';
import { isFlowWebModel } from '../../config/flowWebModels';
import { geminiMediaMode } from '../../config/geminiWebModels';
import { GEMINI_WEB_MUSIC_CONFIG, GEMINI_WEB_MUSIC_MODEL } from '../../config/geminiWebMusic';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { apiConfigManager } from '../../config';
import { shouldShowGatewayKeyPicker, isPlatformGroupModelKey, PLATFORM_GROUP_AUTO, formatPlatformGroupDisplayLabel } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { StudioGenerationLoading } from './StudioGenerationLoading';
import { taskRuntimeStore, useGlobalGeneratingVersion, useNodeRuntimeTask } from '../../stores/taskRuntimeStore';
import { ChatConversationLocator } from '../../components/panels/ChatConversationLocator';
import { studioGenerationErrorDismissible, studioGenerationHistoryIndex, studioGenerationLocatorItems, studioGenerationTaskView } from './studioGenerationTask';
import { StudioGenerationPrompt } from './StudioGenerationPrompt';
import { buildGenPromptTextWithInsert, extractGenNodePromptFromContentEditable, GEN_PROMPT_FLUSH_EVENT } from '../../utils/genNodePromptContentEditable';
import { dispatchGenPromptAtMentionApply } from '../../utils/atMentionPromptApply';
import { StudioGenerationParameters } from './StudioGenerationParameters';
import { StudioGenerationKindControls } from './StudioGenerationKindControls';
import { STUDIO_GENERATION_WORKSPACE_ID } from './studioGenerationStorage';
import { openSettingsPanel } from '../../utils/settingsStorageModalStore';
import { removeToast, toastCanvasNotice, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { createDownloadNotifications, downloadFolderHint } from '../download/downloadNotifications';
import { startThreeDGeneration } from '../../features/threeD/startThreeDGeneration';
import { applyStudioVideoMode, buildStudioGenerationReference, buildStudioGenerationRound, changeStudioGenerationModel, hideStudioGenerationSession, readHiddenStudioGenerationSessions, readStudioGenerationDraft, readStudioGenerationSessions, removeStudioGenerationReference, saveStudioGenerationDraft, studioGenerationDraft, studioGenerationFailure, studioGenerationHasInput, studioGenerationKindFromNode, studioGenerationMeta, studioGenerationModelType, studioGenerationOptions, studioReferenceKind, validateStudioGeneration, type StudioGenerationDraft, type StudioGenerationKind, type StudioGenerationReference } from './studioGeneration';
import './studioGeneration.css';
import { useStudioContentTheme } from './studioContentTheme';
import { StudioReferenceDeck } from './StudioReferenceDeck';
import { StudioConversationMenu } from './StudioConversationMenu';
import { StudioGenerationResultInfo } from './StudioGenerationResultInfo';
import { showLibraryDialog } from './contentLibraryDialogStore';
import { captureGenerationContent } from './contentLibraryGeneration';
import { librarySourceStamp } from './contentLibrarySource';
import { LIBRARY_GENERATION_OPEN } from './contentLibraryGenerationBridge';
import { isStudioResultFavorite, studioResultHistory, toggleStudioResultFavorite } from './studioGenerationResult';
import { openStudioToolboxImage } from './studioToolboxSession';
import { goStudioCanvas } from './studioShellStore';
import { StudioGenerationImageToolbar } from './StudioGenerationImageToolbar';
import { buildStudioMultiAngleDraft, resolveStudioImageToolSource, resolveStudioResultOriginal, type StudioImageTool, type StudioImageToolOpen } from './studioImageTools';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type StudioGenerationPageProps = {
    workspaceId?: string;
    nodes: CanvasNode[];
    connections: Connection[];
    history: HistoryItem[];
    models: ApiConfig[];
    loading: boolean;
    storageError?: string;
    document: GenerationDocumentSession;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    generate: (node: CanvasNode) => unknown;
    beforeGenerate?: () => Promise<void>;
    apiConfigs?: ApiConfig[];
    globalApiKey?: string;
    setHistory?: Dispatch<SetStateAction<HistoryItem[]>>;
    onSendToCanvas?: (items: HistoryItem[]) => Promise<boolean>;
    onImageTool?: (request: StudioImageToolOpen) => void;
};

function readSession(workspaceId: string | null): string {
    try {
        const saved = localStorage.getItem(teachingDraftKey(`qiaodoumayi_generation_session:${workspaceId}`)) || '';
        const hidden = new Set(workspaceId ? readHiddenStudioGenerationSessions(workspaceId) : []);
        if (saved && !hidden.has(saved)) return saved;
        const visible = workspaceId ? readStudioGenerationSessions(workspaceId).filter(item => !hidden.has(item.id)).sort((a, b) => b.time - a.time) : [];
        return visible[0]?.id || crypto.randomUUID();
    } catch { return crypto.randomUUID(); }
}
const modelLabel = (model?: ApiConfig) => model ? getModelProviderDisplayLabel(model.provider) || model.modelName : '模型不可用';
const credentialLabel = (group: string) => isPlatformGroupModelKey(group) ? '模型 Key' : group === PLATFORM_GROUP_AUTO ? '自动分组' : formatPlatformGroupDisplayLabel(group);
const displayUrl = (value: string) => isSafeMediaElementSrc(value) ? value : '';
const musicPlaybackUrl = (node: CanvasNode) => displayUrl(String(node.settings?.audioUrl || node.settings?._ossRemoteUrl || node.content || ''));
const ASSET_CLICK_DELAY_MS = 500;

function studioNodePreviewEntry(node: CanvasNode): CompactGenResultEntry {
    const kind = studioReferenceKind(node);
    return getCompactGenResultEntries(node)[0] || {
        id: node.id, createdAt: 0, mediaType: kind === 'video' ? 'video' : 'image',
        content: node.content || '', originalUrl: String(node.settings?._ossRemoteUrl || node.content || ''),
        thumbnailUrl: String(node.settings?._ossThumbnailUrl || node.content || ''),
        assetId: String(node._contentAssetId || node.settings?._assetId || node.settings?._localCacheAssetId || '') || undefined,
        videoPosterUrl: node.videoPosterUrl, generatedImages: [],
    };
}

function StudioRoundFrame({ feed, roundId, eager, children }: { feed: RefObject<HTMLDivElement | null>; roundId: string; eager: boolean; children: () => ReactNode }) {
    useUiLanguage();
    const [node, setNode] = useState<HTMLElement | null>(null);
    const [near, setNear] = useState(eager || typeof IntersectionObserver === 'undefined');
    const height = useRef(360);
    useLayoutEffect(() => {
        if (!node || !near) return;
        const measure = () => { height.current = node.getBoundingClientRect().height; };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, [node, near]);
    useLayoutEffect(() => {
        if (!node || !feed.current || typeof IntersectionObserver === 'undefined') return;
        const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root: feed.current, rootMargin: '640px 0px' });
        observer.observe(node);
        return () => observer.disconnect();
    }, [feed, node]);
    return <article ref={setNode} className={`sg-round${near ? '' : ' is-held'}`} style={near ? undefined : { height: height.current }} data-round-id={roundId}>{near ? children() : null}</article>;
}

function StudioGenerationPending({ node, history, onEdit, onRetry, onDismiss }: { node: CanvasNode; history?: HistoryItem; onEdit: () => void; onRetry: () => void; onDismiss: () => void }) {
    useUiLanguage();
    const runtime = useNodeRuntimeTask(node.id);
    const task = studioGenerationTaskView(node, history, runtime);
    const failure = task.error && studioGenerationErrorDismissible(task) ? studioGenerationFailure(task.error) : null;
    return <div className={`sg-placeholder${failure ? ' is-error' : ' is-generating'}`} aria-busy={!failure}>
        {failure ? <><RotateCcw size={24} /><strong>{tUi(failure.title)}</strong><p>{tUi(failure.hint)}</p><div className="sg-error-actions"><button onClick={onEdit}>{tUi("编辑后重试")}</button><button onClick={onRetry}>{tUi("重试本张")}</button><button className="sg-error-dismiss" aria-label={tUi("删除失败任务")} title={tUi("只去掉这条失败显示，生成历史里的图片会保留")} onClick={onDismiss}>{tUi("删除")}</button></div><details><summary>{tUi("错误详情")}</summary><pre>{failure.detail}</pre></details></>
            : <StudioGenerationLoading label={tUi(task.label)} progress={task.progress} />}
    </div>;
}

export default function StudioGenerationPage(props: StudioGenerationPageProps) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const { nodes, models, loading, document: generationDocument } = props;
    const workspaceId = props.workspaceId || STUDIO_GENERATION_WORKSPACE_ID;
    const ports = useRef(props); ports.current = props;
    const modelOptions = useMemo(() => {
        const available = conversationMediaModels(models, 'all');
        const media = available.filter(model => model.enabled !== false && model.id !== 'abot-world-0-fal' && (model.type === 'Image' || model.type === 'Video' || model.type === 'Music' || model.type === '3D'));
        if (isTauriEnvironment() && !media.some(model => model.id === GEMINI_WEB_MUSIC_MODEL)) media.push(GEMINI_WEB_MUSIC_CONFIG);
        return media;
    }, [models]);
    const restoreImageSize = (saved: StudioGenerationDraft) => {
        const model = saved.kind === 'image' && modelOptions.find(item => item.id === saved.model);
        if (!model) return saved;
        const { ratio, resolution, platformGroup } = changeStudioGenerationModel(saved, model);
        return { ...saved, ratio, resolution, platformGroup };
    };
    const restoreDraft = (id: string) => {
        const saved = readStudioGenerationDraft(workspaceId, id);
        return saved ? restoreImageSize(saved) : studioGenerationDraft(modelOptions.find(model => model.type === 'Image'));
    };
    const [sessionId, setSessionId] = useState(() => readSession(workspaceId));
    const [draft, setDraft] = useState<StudioGenerationDraft>(() => restoreDraft(sessionId));
    const draftState = useRef({ draft, sessionId }); draftState.current = { draft, sessionId };
    const [notice, setNotice] = useState('');
    const [preparing, setPreparing] = useState(false);
    const busy = useRef(false);
    const submitted = useRef(new Set<string>());
    const mounted = useRef(true);
    const [filter, setFilter] = useState('all');
    const [query, setQuery] = useState('');
    const [showAssets, setShowAssets] = useState(false);
    const [assetTab, setAssetTab] = useState<'materials' | 'history'>('materials');
    const [assetQuery, setAssetQuery] = useState('');
    const [assetKind, setAssetKind] = useState('all');
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [dragActive, setDragActive] = useState(false);
    const dragDepth = useRef(0);
    const [preview, setPreview] = useState<{ item: LightboxItem; motion: UploadLightboxMotion | null } | null>(null);
    const [pageSize, setPageSize] = useState(20);
    const [hiddenRevision, setHiddenRevision] = useState(0);
    const [historyLimit, setHistoryLimit] = useState(80);
    const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
    const [resultInfo, setResultInfo] = useState<{ node: CanvasNode; entry: CompactGenResultEntry } | null>(null);
    const [resultBusy, setResultBusy] = useState('');
    const resultWorking = useRef(false);
    const downloading = useRef(new Set<string>());
    const fileInput = useRef<HTMLInputElement>(null);
    const assetClickTimer = useRef<number | null>(null);
    const promptInput = useRef<HTMLDivElement>(null);
    const feed = useRef<HTMLDivElement>(null);
    const roundsElement = useRef<HTMLDivElement>(null);
    const follow = useRef(true);
    const userScrolling = useRef(false);
    const readingAnchor = useRef<{ element: HTMLElement; top: number } | null>(null);
    const [atLatest, setAtLatest] = useState(true);
    const model = modelOptions.find(item => item.id === draft.model);
    useOpenRouterSendPlatform();
    const hasPlatformGroups = !!model && shouldShowGatewayKeyPicker(model, apiConfigManager.getGlobalBaseUrl());
    const parameters = model ? studioGenerationOptions(model, draft) : { ratios: [], resolutions: [], durations: [], frames: false, modes: [] as Array<{ value: string; label: string }> };
    const creations = useMemo(() => nodes.filter(node => (node.type === 'gen-image' || node.type === 'gen-video' || node.type === 'gen-music' || node.type === 'gen-3d') && studioGenerationMeta(node)), [nodes]);
    const hiddenSessions = useMemo(() => new Set(readHiddenStudioGenerationSessions(workspaceId)), [workspaceId, hiddenRevision]);
    const sessions = useMemo(() => {
        const map = new Map<string, { id: string; title: string; time: number }>();
        if (workspaceId) for (const session of readStudioGenerationSessions(workspaceId)) if (!hiddenSessions.has(session.id)) map.set(session.id, session);
        for (const node of creations) {
            const meta = studioGenerationMeta(node)!;
            if (hiddenSessions.has(meta.sessionId)) continue;
            const previous = map.get(meta.sessionId);
            if (!previous || meta.createdAt < previous.time) map.set(meta.sessionId, { id: meta.sessionId, title: meta.prompt.slice(0, 24) || '未命名创作', time: meta.createdAt });
        }
        return [...map.values()].sort((a, b) => b.time - a.time);
    }, [creations, workspaceId, hiddenSessions]);
    const pageIds = [...new Set([sessionId, ...sessions.map(item => item.id)])].filter(id => !hiddenSessions.has(id));
    const rounds = useMemo(() => {
        const map = new Map<string, CanvasNode[]>();
        for (const node of creations) {
            const meta = studioGenerationMeta(node)!;
            if (meta.sessionId !== sessionId) continue;
            if (filter === 'favorites' && !node.settings?.studioGenerationFavorite) continue;
            if (filter === 'image' && node.type !== 'gen-image' || filter === 'video' && node.type !== 'gen-video') continue;
            if (query && !meta.prompt.toLocaleLowerCase().includes(query.toLocaleLowerCase())) continue;
            const row = map.get(meta.roundId) || []; row.push(node); map.set(meta.roundId, row);
        }
        return [...map.values()].sort((a, b) => studioGenerationMeta(a[0])!.createdAt - studioGenerationMeta(b[0])!.createdAt);
    }, [creations, sessionId, filter, query]);
    const generatingVersion = useGlobalGeneratingVersion();
    const historyByNode = useMemo(() => studioGenerationHistoryIndex(props.history), [props.history]);
    const toolModelName = (node: CanvasNode) => node.settings?.studioImageTool ? historyByNode.get(node.id)?.modelName : undefined;
    const nodesById = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
    const taskViews = useMemo(() => new Map(creations.map(node => [node.id, studioGenerationTaskView(node, historyByNode.get(node.id), taskRuntimeStore.getNodeSnapshot(node.id))])), [creations, historyByNode, generatingVersion]);
    const taskView = (node: CanvasNode) => taskViews.get(node.id) || studioGenerationTaskView(node, historyByNode.get(node.id), taskRuntimeStore.getNodeSnapshot(node.id));
    const sessionTasks = useMemo(() => creations.filter(node => studioGenerationMeta(node)?.sessionId === sessionId), [creations, sessionId]);
    const activeCount = sessionTasks.filter(node => taskView(node).running).length;
    const failedCount = sessionTasks.filter(node => studioGenerationErrorDismissible(taskView(node))).length;
    const visibleAssets = useMemo(() => !showAssets || assetTab !== 'materials' ? [] : nodes.filter(node => !node.settings?.studioImageToolSource && !node.settings?.studioImageToolAux && ['input-image', 'video-input', 'gen-image', 'gen-video', 'preview'].includes(node.type) && (node.content || getCompactGenResultEntries(node).length) && !node.isGenerating && (assetKind === 'all' || studioReferenceKind(node) === assetKind) && (node.nodeName || '').toLocaleLowerCase().includes(assetQuery.trim().toLocaleLowerCase())), [nodes, showAssets, assetTab, assetKind, assetQuery]);
    const visibleHistory = useMemo(() => !showAssets || assetTab !== 'history' ? [] : props.history.filter(item => item.type !== '3d' && (assetKind === 'all' || item.type === assetKind) && `${item.prompt || ''} ${item.modelName || ''}`.toLocaleLowerCase().includes(assetQuery.trim().toLocaleLowerCase())), [props.history, showAssets, assetTab, assetKind, assetQuery]);
    const selectedHistory = useMemo(() => new Set(draft.references.map(ref => nodesById.get(ref.nodeId)?.settings?.studioHistoryId)), [nodesById, draft.references]);
    useEffect(() => { setHistoryLimit(80); }, [assetTab, assetKind, assetQuery]);
    useEffect(() => {
        if (!showAssets) return;
        const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowAssets(false); };
        window.addEventListener('keydown', close);
        return () => window.removeEventListener('keydown', close);
    }, [showAssets]);

    useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (assetClickTimer.current) window.clearTimeout(assetClickTimer.current); }; }, []);
    useEffect(() => {
        if (!workspaceId) return;
        try {
            saveStudioGenerationDraft(workspaceId, sessionId, draft);
            localStorage.setItem(teachingDraftKey(`qiaodoumayi_generation_session:${workspaceId}`), sessionId);
        } catch { setNotice('草稿暂时无法保存，请保留当前页面。'); }
    }, [workspaceId, sessionId, draft]);
    useEffect(() => {
        if (!draft.model && modelOptions.length) setDraft(old => changeStudioGenerationModel(old, modelOptions.find(item => item.type === studioGenerationModelType(old.kind)) || modelOptions[0]));
    }, [draft.model, modelOptions]);
    useEffect(() => {
        if (loading || preparing) return;
        const accept = () => {
            const request = getStudioGenerationPromptRequest();
            if (!request || busy.current) return;
            const selected = modelOptions.find(item => item.type === studioGenerationModelType(request.kind) && (!request.modelId || item.id === request.modelId));
            if (request.modelId && !selected) {
                setNotice('所选模型不可用，请检查渠道设置。');
                acknowledgeStudioGenerationPrompt(request.id);
                return;
            }
            // Save the outgoing draft, including text not yet committed by the editor.
            try { saveStudioGenerationDraft(workspaceId, sessionId, { ...draft, prompt: promptInput.current ? extractGenNodePromptFromContentEditable(promptInput.current) : draft.prompt }); }
            catch { setNotice('当前草稿未能保存，请稍后重试接收剧本。'); return; }
            setSessionId(request.id);
            setDraft({ ...studioGenerationDraft(selected), kind: request.kind, prompt: request.prompt });
            setPageSize(20); setFilter('all'); setQuery(''); setActiveDropdown(null);
            setNotice(request.modelId ? '已选择生成模型，可调整内容后生成。' : '已接收提示词，可调整模型和内容后生成。');
            acknowledgeStudioGenerationPrompt(request.id);
        };
        accept();
        return subscribeStudioGenerationPrompt(accept);
    }, [loading, preparing, workspaceId, sessionId, draft, modelOptions]);
    useLayoutEffect(() => {
        const element = feed.current;
        const content = roundsElement.current;
        if (!element || !content) return;
        const followLatest = () => {
            if (follow.current) element.scrollTop = element.scrollHeight;
            else if (readingAnchor.current?.element.isConnected) element.scrollTop += readingAnchor.current.element.getBoundingClientRect().top - readingAnchor.current.top;
        };
        followLatest();
        const observer = new ResizeObserver(followLatest);
        observer.observe(content);
        observer.observe(element);
        return () => observer.disconnect();
    }, [rounds.length, sessionId, loading]);

    const patch = (value: Partial<StudioGenerationDraft>) => { setNotice(''); setDraft(old => ({ ...old, ...value })); };
    const openPreview = (node: CanvasNode, entry: CompactGenResultEntry, button: HTMLButtonElement) => {
        setNotice('');
        setPreview(studioMediaPreview(entry, button, { title: node.nodeName, prompt: node.prompt }));
    };
    const queueAssetReference = (action: () => void) => {
        if (assetClickTimer.current) window.clearTimeout(assetClickTimer.current);
        assetClickTimer.current = window.setTimeout(() => { assetClickTimer.current = null; if (mounted.current) action(); }, ASSET_CLICK_DELAY_MS);
    };
    const openAssetPreview = (entry: CompactGenResultEntry, button: HTMLButtonElement, meta: { title?: string; prompt?: string }) => {
        if (assetClickTimer.current) { window.clearTimeout(assetClickTimer.current); assetClickTimer.current = null; }
        setNotice('');
        setPreview(studioMediaPreview(entry, button, meta));
    };
    const chooseSession = (id: string) => {
        if (busy.current) return;
        readingAnchor.current = null;
        userScrolling.current = false;
        flushSync(() => patch({ prompt: currentPrompt() }));
        setActiveDropdown(null); setShowAssets(false);
        setSessionId(id); setPageSize(20); setFilter('all'); setQuery(''); setNotice(''); follow.current = true; setAtLatest(true);
        setDraft(restoreDraft(id));
    };
    const dismissPage = (id: string) => {
        if (id === sessionId && busy.current) { setNotice('当前页面正在提交，请稍后再移除。'); return; }
        try { hideStudioGenerationSession(workspaceId, id); }
        catch { setNotice('页面暂时无法从列表移除。'); return; }
        setHiddenRevision(value => value + 1);
        if (id !== sessionId) return;
        const next = sessions.find(item => item.id !== id);
        chooseSession(next?.id || crypto.randomUUID());
    };
    const addReference = (nodeId: string) => {
        setDraft(old => old.references.some(ref => ref.nodeId === nodeId) ? old : { ...old, references: [...old.references, { nodeId, label: Math.max(0, ...old.references.map(ref => ref.label)) + 1, port: 'default' }] });
    };
    const changeKind = (kind: StudioGenerationKind) => {
        if (kind === draft.kind) return;
        const next = modelOptions.find(item => item.type === studioGenerationModelType(kind));
        setDraft(old => next ? changeStudioGenerationModel(old, next) : { ...old, kind, model: '' });
        setNotice(next ? '' : '请先在设置中启用对应类型的模型。');
    };
    const currentPrompt = () => promptInput.current ? extractGenNodePromptFromContentEditable(promptInput.current) : draft.prompt;
    useEffect(() => {
        const open = (event: Event) => chooseSession((event as CustomEvent<string>).detail);
        window.addEventListener(LIBRARY_GENERATION_OPEN, open);
        return () => window.removeEventListener(LIBRARY_GENERATION_OPEN, open);
    });
    const saveSessionToLibrary = () => showLibraryDialog({ mode: 'save', source: { kind: 'generation', sourceId: `${workspaceId}:${sessionId}`,
        name: sessions.find(item => item.id === sessionId)?.title || draft.prompt.slice(0, 32) || '言绘创作', capture: async () => {
            promptInput.current?.dispatchEvent(new Event(GEN_PROMPT_FLUSH_EVENT));
            const current = draftState.current;
            const saved = { ...current.draft, prompt: currentPrompt() };
            saveStudioGenerationDraft(workspaceId, current.sessionId, saved);
            const content = captureGenerationContent(workspaceId, current.sessionId, ports.current.nodes, ports.current.connections, ports.current.history, saved);
            return { content, sourceStamp: librarySourceStamp('generation', `${workspaceId}:${current.sessionId}`) };
        } } });
    const preserveDraft = () => {
        const saved = { ...draftState.current.draft, prompt: currentPrompt() };
        saveStudioGenerationDraft(workspaceId, draftState.current.sessionId, saved);
        setDraft(saved);
    };
    const insertReference = (label: number) => {
        const editor = promptInput.current;
        if (!editor) return;
        const insertion = buildGenPromptTextWithInsert(editor, `@${label}`);
        editor.focus({ preventScroll: true });
        dispatchGenPromptAtMentionApply(editor, { ...insertion, pillUpgrade: true });
        patch({ prompt: insertion.text });
    };
    const removeReference = (nodeId: string) => {
        const next = removeStudioGenerationReference({ ...draft, prompt: currentPrompt() }, nodeId, nodes);
        if (promptInput.current) dispatchGenPromptAtMentionApply(promptInput.current, { text: next.prompt, cursor: next.prompt.length, pillUpgrade: true });
        setDraft(next);
    };
    const submit = (next = { ...draft, prompt: currentPrompt() }) => {
        if (busy.current) return;
        const p = ports.current;
        const requestKey = JSON.stringify(next);
        const key = `${sessionId}:${requestKey}`;
        if (submitted.current.has(key) || p.nodes.some(node => studioGenerationMeta(node)?.sessionId === sessionId && studioGenerationMeta(node)?.requestKey === requestKey && taskView(node).running)) {
            setNotice('这组参数的作品仍在生成，请等待完成或调整提示词后再提交。'); return;
        }
        const selected = modelOptions.find(item => item.id === next.model);
        const error = validateStudioGeneration(next, selected, p.nodes);
        if (error) { setNotice(error); return; }
        if (p.loading) { setNotice('创作记录正在读取，请稍候。'); return; }
        busy.current = true;
        let output: CanvasNode[] = [];
        try {
            const lease = p.document.lease(); lease.assertCurrent();
            const graph = buildStudioGenerationRound({ draft: next, model: selected!, nodes: p.nodes, sessionId, id: () => crypto.randomUUID() });
            output = graph.nodes;
            // Commit references and outputs before the shared generator reads its connection closures.
            flushSync(() => {
                p.setNodes(old => { lease.assertCurrent(); return [...old, ...graph.nodes]; });
                p.setConnections(old => { lease.assertCurrent(); return [...old, ...graph.connections]; });
            });
            lease.assertCurrent();
            const saved = p.beforeGenerate?.() || Promise.resolve();
            const updateNode = (id: string, patch: Partial<CanvasNode>) => p.setNodes(old => lease.isCurrent() ? old.map(item => item.id === id ? { ...item, ...patch, settings: patch.settings ?? item.settings } : item) : old);
            const calls = output.map(node => {
                const run = () => {
                    lease.assertCurrent();
                    if (next.kind !== '3d') return ports.current.generate(node);
                    return startThreeDGeneration({
                        node, nodes: ports.current.nodes, connections: ports.current.connections,
                        apiConfigs: ports.current.apiConfigs?.length ? ports.current.apiConfigs : ports.current.models,
                        globalApiKey: ports.current.globalApiKey || '', updateNode, setHistory: ports.current.setHistory,
                        generateId: () => crypto.randomUUID(), modelLabel: selected?.provider,
                    });
                };
                return saved.then(run).catch(error => {
                    if (lease.isCurrent()) p.setNodes(old => lease.isCurrent() ? old.map(item => item.id === node.id ? { ...item, isGenerating: false, errorMsg: error instanceof Error ? error.message : '生成未能启动', settings: { ...item.settings, isGenerating: false } } : item) : old);
                });
            });
            submitted.current.add(key);
            void Promise.allSettled(calls).finally(() => submitted.current.delete(key));
            setNotice(''); setFilter('all'); setQuery(''); follow.current = true; userScrolling.current = false; setAtLatest(true);
            if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
        } catch (error) { setNotice(error instanceof Error ? error.message : '未能启动生成'); }
        finally { busy.current = false; }
    };
    const edit = (node: CanvasNode, count = 1) => {
        const meta = studioGenerationMeta(node)!;
        const selected = modelOptions.find(item => item.id === node.settings?.model);
        const saved = { ...studioGenerationDraft(selected), prompt: meta.prompt, model: String(node.settings?.model || ''), ratio: String(node.settings?.gptImage2AspectRatio || node.settings?.ratio || ''), resolution: String(node.settings?.resolution || ''), duration: String(node.settings?.duration || ''), platformGroup: String(node.settings?.platformGroup || PLATFORM_GROUP_AUTO), kind: studioGenerationKindFromNode(node), references: meta.references || [], ...meta.draft, count };
        // 先结束旧输入的防抖回写，再显式回填；聚焦中的编辑器不会仅凭 value 替换正文。
        promptInput.current?.dispatchEvent(new CustomEvent(GEN_PROMPT_FLUSH_EVENT));
        const next = restoreImageSize(saved);
        setDraft(next);
        if (promptInput.current) dispatchGenPromptAtMentionApply(promptInput.current, { text: next.prompt, cursor: next.prompt.length, pillUpgrade: true });
        setNotice('已载入本轮提示词和参考素材，编辑后生成会保留原作品。'); promptInput.current?.focus();
        return next;
    };
    const useResult = (node: CanvasNode, kind: StudioGenerationKind, entry = getCompactGenResultEntries(node)[0]) => {
        const next = model?.type === studioGenerationModelType(kind) ? model : modelOptions.find(item => item.type === studioGenerationModelType(kind));
        if (!next) { setNotice('请先在设置中启用对应类型的模型。'); return; }
        if (!entry) { setNotice('作品尚未完成，暂时无法用作参考。'); return; }
        const lease = ports.current.document.lease();
        if (!lease.isCurrent()) return;
        const reference = buildStudioGenerationReference({ source: node, entry, id: crypto.randomUUID(), existingNodes: ports.current.nodes });
        // Freeze the chosen version so regenerating the original node cannot change this reference.
        ports.current.setNodes(old => lease.isCurrent() ? [...old, reference] : old);
        const saved = { ...changeStudioGenerationModel(draft, next), count: 1, references: [{ nodeId: reference.id, label: 1, port: 'default' as const }], prompt: kind === 'video' ? '以 @1 为画面参考，保持主体和场景一致，镜头缓慢推进，加入自然细腻的动态。' : kind === '3d' ? '以 @1 为参考，生成对应的三维模型。' : '在 @1 的基础上，' };
        promptInput.current?.dispatchEvent(new CustomEvent(GEN_PROMPT_FLUSH_EVENT));
        setDraft(saved);
        if (promptInput.current) dispatchGenPromptAtMentionApply(promptInput.current, { text: saved.prompt, cursor: saved.prompt.length, pillUpgrade: true });
        setPreview(null); setNotice(''); promptInput.current?.focus();
    };
    const openImageTool = async (tool: StudioImageTool, node: CanvasNode, entry: CompactGenResultEntry) => {
        if (resultWorking.current || !props.onImageTool) return;
        resultWorking.current = true; setResultBusy(entry.id); setNotice('');
        const lease = generationDocument.lease();
        let ownedUrl: string | undefined;
        try {
            preserveDraft();
            const source = await resolveStudioImageToolSource(node, entry);
            ownedUrl = source.ownedUrl;
            if (!mounted.current || !lease.isCurrent() || draftState.current.sessionId !== sessionId) return;
            props.onImageTool({ tool, node, entry, ...source, sessionId, onAngleConfirm: tool === 'angle' ? config => {
                lease.assertCurrent();
                if (draftState.current.sessionId !== sessionId) return;
                promptInput.current?.dispatchEvent(new Event(GEN_PROMPT_FLUSH_EVENT));
                const reference = buildStudioGenerationReference({ source: node, entry, id: crypto.randomUUID(), existingNodes: ports.current.nodes });
                reference.settings = { ...reference.settings, multiAngle: { ...config, isActive: false } };
                const next = buildStudioMultiAngleDraft({ ...draftState.current.draft, prompt: currentPrompt() }, ports.current.models, reference.id, config);
                ports.current.setNodes(old => lease.isCurrent() ? [...old, reference] : old);
                setDraft(next);
                if (promptInput.current) dispatchGenPromptAtMentionApply(promptInput.current, { text: next.prompt, cursor: next.prompt.length, pillUpgrade: true });
                setActiveDropdown(null);
                setNotice(next.model.startsWith('jimeng-cli-') ? '已填入多角度提示词和原图，默认使用即梦，可调整模型后发送。' : '已填入多角度提示词和原图；即梦模型未启用，请选择模型后发送。');
                promptInput.current?.focus({ preventScroll: true });
            } : undefined });
            ownedUrl = undefined;
        } catch (error) { if (mounted.current) setNotice(error instanceof Error ? error.message : '无法打开图片工具。'); }
        finally { if (ownedUrl) URL.revokeObjectURL(ownedUrl); resultWorking.current = false; if (mounted.current) setResultBusy(''); }
    };
    const reopenImageTool = (node: CanvasNode) => {
        const source = ports.current.nodes.find(item => item.id === node.settings?.studioImageToolSourceId);
        const entry = source && getCompactGenResultEntries(source)[0];
        if (!source || !entry) { setNotice('编辑原图暂不可用，请从作品的悬浮工具栏重新打开。'); return; }
        void openImageTool(node.settings?.studioImageTool as StudioImageTool, source, entry);
    };
    const resultAction = async (action: string, node: CanvasNode, entry: CompactGenResultEntry, entries: CompactGenResultEntry[]) => {
        if (action === 'edit' && props.onImageTool) { await openImageTool('smart', node, entry); return; }
        if (action === 'favorite') {
            props.setNodes(old => old.map(item => item.id === node.id ? toggleStudioResultFavorite(item, entry, entries) : item));
            return;
        }
        if (action === 'info') { setResultInfo({ node, entry }); return; }
        if (resultWorking.current) return;
        resultWorking.current = true; setResultBusy(entry.id); setNotice('');
        const lease = generationDocument.lease();
        try {
            preserveDraft();
            if (action === 'canvas') {
                const item = studioResultHistory(node, entry, toolModelName(node) || modelLabel(modelOptions.find(item => item.id === node.settings?.model)));
                const sent = await props.onSendToCanvas?.([item]);
                if (sent && mounted.current && lease.isCurrent() && draftState.current.sessionId === sessionId) { preserveDraft(); goStudioCanvas(); }
                else if (!sent && mounted.current && lease.isCurrent()) setNotice('作品未发送，请检查素材是否可用后重试。');
            } else if (action === 'edit') {
                const original = await resolveStudioResultOriginal(node, entry);
                if (!mounted.current || !lease.isCurrent() || draftState.current.sessionId !== sessionId) return;
                preserveDraft();
                openStudioToolboxImage(original, original);
            }
        } catch (error) { if (mounted.current) setNotice(error instanceof Error ? error.message : '作品操作失败，请重试。'); }
        finally { resultWorking.current = false; if (mounted.current) setResultBusy(''); }
    };
    const downloadEntries = async (key: string, entries: CompactGenResultEntry[], mediaType?: 'image' | 'video' | 'audio') => {
        if (!entries.length || downloading.current.has(key)) return;
        downloading.current.add(key);
        let cancelled = false;
        const notifications = createDownloadNotifications(() => ({
            loading: () => '',
            update: (_id, patch) => { if (mounted.current) setDownloadProgress(old => ({ ...old, [key]: patch.progress })); },
            remove: () => {},
            success: () => {},
            error: (message) => { if (message) toastCanvasNotice(message, { type: 'error', duration: 4000, noticeKey: 'download' }); },
            isCancelled: () => cancelled,
            cancel: () => { cancelled = true; },
            folderHint: () => downloadFolderHint(localStorage.getItem('qiaodoumayi_download_directory'), navigator.userAgent),
        }));
        const closed = (event: Event) => notifications.close((event as CustomEvent<{ id?: string }>).detail?.id);
        window.addEventListener('qdm-loading-toast-closed', closed);
        setDownloadProgress(old => ({ ...old, [key]: 0 }));
        notifications.onDownloadStart(entries.length);
        let success = 0;
        let failed = 0;
        try {
            const { downloadLightboxToUserFolder } = await import('../../utils/lightboxDownload');
            for (let index = 0; index < entries.length; index++) {
                if (cancelled) return;
                const entry = entries[index];
                const result = await downloadLightboxToUserFolder(entry.originalUrl || entry.content, `言绘-${Date.now()}${entries.length > 1 ? `-${index + 1}` : ''}`, mediaType || entry.mediaType, { assetId: entry.assetId });
                if (cancelled) return;
                if (result.ok) success++; else failed++;
                notifications.onDownloadProgress(index + 1, entries.length, result.ok ? result.filename : '下载失败');
            }
            if (!cancelled) notifications.onDownloadComplete(success, failed);
        } catch (error) {
            if (!cancelled) notifications.onDownloadError(error instanceof Error ? error.message : '下载失败，请重试。');
        } finally {
            window.removeEventListener('qdm-loading-toast-closed', closed);
            downloading.current.delete(key);
            if (mounted.current) setDownloadProgress(old => { const next = { ...old }; delete next[key]; return next; });
        }
    };
    const importFiles = async (files: File[]) => {
        if (busy.current || loading) return;
        const lease = generationDocument.lease();
        busy.current = true; setPreparing(true); setNotice('');
        try {
            for (const file of files) {
                lease.assertCurrent();
                if (!/^(image|video|audio)\//.test(file.type)) throw new Error(`${file.name} 不是支持的图片、视频或音频。`);
                if (file.size > 200 * 1024 * 1024) throw new Error(`${file.name} 超过 200 MB，请压缩后导入。`);
                const id = crypto.randomUUID(), assetId = `studio-reference-${id}`;
                const kind = file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'image';
                let media: Partial<CanvasNode>;
                if (isGlobalOssUploadEnabled()) media = buildUrlOnlyNodePatch(await uploadGlobalMaterialFile(file));
                else {
                    if (!await assetStore.saveBlobAsset(assetId, file, file.name, 'local')) throw new Error(`${file.name} 保存失败，请重试。`);
                    const url = await assetStore.getAssetUrl(assetId);
                    if (!url) throw new Error(`${file.name} 无法读取。`);
                    const drop = kind === 'image' ? await resolveLocalUrlForInputImageCanvas(url, { assetId, nodeName: file.name }) : null;
                    media = { content: drop?.content || url, _contentAssetId: assetId, settings: { _assetId: assetId, _localCacheAssetId: assetId, ...drop?.settings, mediaType: kind } };
                }
                lease.assertCurrent();
                const currentNodes = ports.current.nodes;
                const node: CanvasNode = { ...createNode(id, 'input-image', -280, Math.max(80, ...currentNodes.map(item => item.y + item.height + 30)), file.name), ...media };
                flushSync(() => ports.current.setNodes(old => { lease.assertCurrent(); return [...old, node]; }));
                if (mounted.current) addReference(id);
            }
        } catch (error) { if (mounted.current) setNotice(error instanceof Error ? error.message : '素材导入失败'); }
        finally { busy.current = false; if (mounted.current) setPreparing(false); }
    };
    const useHistory = async (item: HistoryItem) => {
        if (busy.current || loading) return;
        const existing = ports.current.nodes.find(node => node.settings?.studioHistoryId === item.id);
        if (existing) { addReference(existing.id); return; }
        busy.current = true; setPreparing(true);
        const lease = generationDocument.lease();
        try {
            const drop = await resolveHistoryItemForInputImageCanvas(item);
            lease.assertCurrent();
            if (!drop) throw new Error('原始素材暂不可用，请检查缓存目录或 OSS 连接。');
            const node = { ...createNode(crypto.randomUUID(), 'input-image', -280, 80, item.prompt?.slice(0, 40) || '历史素材'), content: drop.content, settings: { ...drop.settings, studioHistoryId: item.id } };
            flushSync(() => ports.current.setNodes(old => lease.isCurrent() ? [...old, node] : old));
            if (mounted.current) addReference(node.id);
        } catch (error) { if (mounted.current) setNotice(error instanceof Error ? error.message : '历史素材读取失败'); }
        finally { busy.current = false; if (mounted.current) setPreparing(false); }
    };
    const dismissFailed = (node: CanvasNode) => {
        if (!studioGenerationErrorDismissible(taskView(node))) return;
        const lease = ports.current.document.lease();
        if (!lease.isCurrent()) return;
        if (node.settings?.studioImageToolHistoryId) props.setHistory?.(old => old.map(item => item.id === node.settings?.studioImageToolHistoryId && item.studioImageTool
            ? { ...item, studioImageTool: { ...item.studioImageTool, dismissed: true } } : item));
        ports.current.setNodes(old => lease.isCurrent() ? old.filter(item => item.id !== node.id) : old);
        ports.current.setConnections(old => lease.isCurrent() ? old.filter(edge => edge.from !== node.id && edge.to !== node.id) : old);
    };

    const menu = (type: string, value: string, values: string[], onSelect: (value: string) => void, label: string, placement: 'above' | 'below' = 'above', labels?: string[]) => <NodeParamDropdown
        scopeId="studio-generation" dropdownType={type} value={value} options={values.map((value, index) => ({ value, label: labels?.[index] || value }))} translateLabels={type !== 'session'}
        isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={onSelect} onOptionDismiss={type === 'session' ? dismissPage : undefined} disabled={type === 'session' && preparing}
        ariaLabel={tUi(label)} menuPlacement={placement} buttonVariant="bare" menuClassName="sg-popup" maxMenuHeight={280}
    />;
    const openAssets = (tab: 'materials' | 'history') => { setAssetTab(tab); setShowAssets(true); setActiveDropdown(null); };
    const referencePreview = (node: CanvasNode) => studioReferenceKind(node) === 'audio' ? <Music2 size={22} /> : <StudioGenerationMedia entry={studioNodePreviewEntry(node)} />;

    const shownRounds = rounds.slice(-pageSize);
    const locatorItems = useMemo(() => studioGenerationLocatorItems(rounds.map(round => {
        const views = round.map(node => taskViews.get(node.id)!);
        const running = views.some(view => view.running);
        return { id: studioGenerationMeta(round[0])!.roundId, prompt: studioGenerationMeta(round[0])!.prompt, running, failed: !running && views.every(view => view.entries.length === 0 && !!view.error) };
    })), [rounds, taskViews]);
    const jumpToRound = (id: string) => {
        readingAnchor.current = null;
        follow.current = false;
        setAtLatest(false);
        const index = rounds.findIndex(round => studioGenerationMeta(round[0])?.roundId === id);
        if (index < 0) return;
        const need = rounds.length - index;
        if (need > pageSize) flushSync(() => setPageSize(need));
        feed.current?.querySelector(`[data-round-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'start', behavior: 'instant' });
    };
    const jumpToTask = (failed: boolean) => {
        const target = [...sessionTasks].reverse().find(node => failed ? studioGenerationErrorDismissible(taskView(node)) : taskView(node).running);
        if (!target) return;
        readingAnchor.current = null;
        follow.current = false; setAtLatest(false);
        const targetTime = studioGenerationMeta(target)!.createdAt;
        const need = new Set(sessionTasks.filter(node => studioGenerationMeta(node)!.createdAt >= targetTime).map(node => studioGenerationMeta(node)!.roundId)).size;
        flushSync(() => { setFilter('all'); setQuery(''); setPageSize(Math.max(20, need)); });
        feed.current?.querySelector(`[data-round-id="${CSS.escape(studioGenerationMeta(target)!.roundId)}"]`)?.scrollIntoView({ block: 'start', behavior: 'instant' });
    };
    const loadEarlier = () => {
        const element = feed.current;
        const anchor = element && Array.from(element.querySelectorAll<HTMLElement>('[data-round-id]')).find(round => round.getBoundingClientRect().bottom > element.getBoundingClientRect().top);
        readingAnchor.current = anchor ? { element: anchor, top: anchor.getBoundingClientRect().top } : null;
        follow.current = false; setAtLatest(false);
        flushSync(() => setPageSize(old => old + 20));
        if (element && readingAnchor.current) element.scrollTop += readingAnchor.current.element.getBoundingClientRect().top - readingAnchor.current.top;
    };
    const beginReading = () => { readingAnchor.current = null; userScrolling.current = true; };

    return <section className="studio-generation" aria-label={tUi("言绘")} data-chat-file-drop-zone="studio-generation"
        onDragOver={event => { event.preventDefault(); event.stopPropagation(); }}
        onDrop={event => { event.preventDefault(); event.stopPropagation(); void importFiles(Array.from(event.dataTransfer.files)); }}>
        <header className="sg-header">
            <div className="sg-heading">
                <div id="studio-generation-switch-slot" className="sg-switch-slot" />
                {menu('session', sessionId, pageIds, chooseSession, '创作会话', 'below', pageIds.map(id => sessions.find(item => item.id === id)?.title || tUi('新的创作')))}
                <button aria-label={tUi("新建创作会话")} title={tUi("新建创作")} disabled={preparing} onClick={() => chooseSession(crypto.randomUUID())}><Plus size={15} /></button>
            </div>
            <div className="sg-header-actions">
                {workspaceId === STUDIO_GENERATION_WORKSPACE_ID && <button type="button" className="scl-save-entry" disabled={loading} onClick={saveSessionToLibrary}>保存到项目库</button>}
                <label className="sg-search"><Search size={14} /><input aria-label={tUi("搜索创作记录")} placeholder={tUi("搜索创作")} value={query} onChange={event => setQuery(event.target.value)} /></label>
                {menu('filter', filter, ['all', 'image', 'video', 'favorites'], setFilter, '筛选作品', 'below', ['全部作品', '图片', '视频', '已收藏'])}
                <button className="sg-history-trigger" aria-label={tUi("生成历史")} aria-expanded={showAssets && assetTab === 'history'} aria-controls="sg-asset-sidebar" onClick={() => showAssets && assetTab === 'history' ? setShowAssets(false) : openAssets('history')}><History size={15} />{tUi("生成历史")}</button>
            </div>
        </header>
        <div className="sg-workspace"><div className="sg-main">
        <div className="sg-feed-wrap">
        <div className="sg-feed" ref={feed} onWheel={event => { beginReading(); if (event.deltaY < 0) follow.current = false; }} onPointerDown={beginReading} onTouchStart={beginReading} onKeyDown={beginReading} onScroll={event => {
            const element = event.currentTarget;
            const latest = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
            if (userScrolling.current) { follow.current = latest; if (latest) userScrolling.current = false; }
            setAtLatest(latest);
        }}>
            {loading ? <div className="sg-empty"><Loader2 className="sg-spin" /><h2>{tUi("正在读取创作记录")}</h2>{props.storageError && <p role="alert">{tUi(props.storageError)}</p>}</div> : rounds.length ? <div className="sg-rounds" ref={roundsElement}>
                {rounds.length > pageSize && <button className="sg-load-more" onClick={loadEarlier}>{tUi("加载更早的创作")}</button>}
                {shownRounds.map((round, index) => {
                    const meta = studioGenerationMeta(round[0])!;
                    const sentRefs = meta.references?.length ? meta.references : meta.draft?.references || [];
                    const selectedModel = modelOptions.find(item => item.id === round[0].settings?.model);
                    const ratio = String(meta.draft?.ratio || round[0].settings?.ratio || '');
                    const resolution = String(meta.draft?.resolution || round[0].settings?.resolution || '');
                    const duration = round[0].type === 'gen-video' ? String(meta.draft?.duration || round[0].settings?.duration || '') : '';
                    const isRunning = round.some(node => taskView(node).running);
                    const createdLabel = new Date(meta.createdAt).toLocaleString(getUiLocale(), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
                    return <StudioRoundFrame key={meta.roundId} feed={feed} roundId={meta.roundId} eager={index >= shownRounds.length - 4}>{() => <>
                        <div className="sg-sent-header">
                            {sentRefs.length > 0 && <div className="sg-sent-refs" aria-label={tUi("参考图")}>{sentRefs.map(ref => {
                                const source = nodesById.get(ref.nodeId);
                                return <span className="sg-sent-ref" key={`${ref.nodeId}-${ref.label}`} title={source?.nodeName || tUi("参考 {0}", ref.label)}>{source ? referencePreview(source) : <ImagePlus size={14} />}</span>;
                            })}</div>}
                            <div className="sg-sent-description">
                                <p className="sg-prompt-copy">{meta.prompt}</p>
                                <div className="sg-round-meta">
                                    <span className="sg-model-name"><ModelBrandLogo modelId={selectedModel?.id || String(round[0].settings?.model || "")} config={selectedModel} kind={studioGenerationKindFromNode(round[0]) === '3d' ? 'image' : studioGenerationKindFromNode(round[0]) === 'music' ? 'music' : studioGenerationKindFromNode(round[0]) === 'video' ? 'video' : 'image'} isDark={isDark} size={12} fallback={round[0].type === 'gen-music' ? <Music2 size={12} /> : round[0].type === 'gen-3d' ? <Box size={12} /> : round[0].type === 'gen-video' ? <Video size={12} /> : <Images size={12} />} />{toolModelName(round[0]) || (selectedModel ? modelLabel(selectedModel) : String(round[0].settings?.model || '模型不可用'))}</span>
                                    {ratio && <><i aria-hidden>·</i><span>{ratio}</span></>}
                                    {resolution && <><i aria-hidden>·</i><span>{resolution}</span></>}
                                    {duration && <><i aria-hidden>·</i><span>{duration}</span></>}
                                    <i aria-hidden>·</i><time>{createdLabel}</time>
                                </div>
                            </div>
                            <div className="sg-round-actions">
                                <button type="button" onClick={() => round[0].settings?.studioImageTool ? reopenImageTool(round[0]) : edit(round[0], meta.draft?.count || round.length)}><SquarePen size={12} />{tUi("重新编辑")}</button>
                                <button type="button" disabled={isRunning} onClick={() => round[0].settings?.studioImageTool ? reopenImageTool(round[0]) : submit(edit(round[0], meta.draft?.count || round.length))}><RotateCcw size={12} />{tUi("再次生成")}</button>
                            </div>
                        </div>
                        <div className="sg-results" style={{ '--sg-result-count': round.length } as CSSProperties}>{round.map(node => {
                            const { entries } = taskView(node);
                            const audio = node.type === 'gen-music' ? musicPlaybackUrl(node) : '';
                            const audioEntry: CompactGenResultEntry[] = audio ? [{ id: node.id, createdAt: meta.createdAt, mediaType: 'image', content: audio, originalUrl: audio, thumbnailUrl: audio, assetId: String(node.settings?._assetId || node.settings?._localCacheAssetId || node._contentAssetId || '') || undefined, generatedImages: [] }] : [];
                            const allEntries = node.type === 'gen-music' ? audioEntry : entries;
                            const ready = filter === 'favorites' ? allEntries.filter(entry => isStudioResultFavorite(node, entry)) : allEntries;
                            return <div className="sg-result" key={node.id}>
                                {ready.length ? <div className="sg-result-media">{ready.map(entry => {
                                    const progress = downloadProgress[entry.id];
                                    const favorite = isStudioResultFavorite(node, entry);
                                    return <div className="sg-result-item" key={entry.id} data-result-id={entry.id}>
                                        {node.type === 'gen-music' ? <div className="sg-audio"><Music2 size={18} /><audio src={audio} controls preload="metadata" /></div> : <div className="sg-image-result">
                                            <button className="sg-media-button" data-node-id={`studio-${entry.id}`} aria-label={tUi("放大查看作品")} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => { if (entry.mediaType === 'video' || event.detail === 0) openPreview(node, entry, event.currentTarget); }} onDoubleClick={event => { if (entry.mediaType === 'image') openPreview(node, entry, event.currentTarget); }}><StudioGenerationMedia entry={entry} suspended={Boolean(preview || resultInfo)} /></button>
                                            {node.type === 'gen-image' && entry.mediaType === 'image' && <StudioGenerationImageToolbar disabled={!!resultBusy || !props.onImageTool} onOpen={tool => void openImageTool(tool, node, entry)} />}
                                        </div>}
                                        <div className="sg-result-actions">
                                            {node.type !== 'gen-music' && <button onClick={() => useResult(node, draft.kind, entry)}><ImagePlus size={13} />{tUi("用作参考")}</button>}
                                            {node.type === 'gen-image' && <button onClick={() => useResult(node, 'video', entry)}><Video size={13} />{tUi("转视频")}</button>}
                                            <button aria-label={progress === undefined ? tUi("下载作品") : tUi("下载中 {0}%", progress)} disabled={progress !== undefined} onClick={() => void downloadEntries(entry.id, [entry], node.type === 'gen-music' ? 'audio' : undefined)}>{progress === undefined ? <Download size={13} /> : <><Loader2 size={13} className="sg-spin" />{progress > 0 ? `${progress}%` : null}</>}</button>
                                            <StudioConversationMenu className={`sg-result-more${favorite ? ' is-favorite' : ''}`} label={tUi("作品更多操作")} icon={resultBusy === entry.id ? <Loader2 size={13} className="sg-spin" /> : undefined} items={[
                                                ...(node.type === 'gen-image' ? [{ id: 'edit', label: '去改图', icon: <Paintbrush size={14} />, disabled: !!resultBusy }] : []),
                                                ...(props.onSendToCanvas && node.type !== 'gen-3d' ? [{ id: 'canvas', label: '发送到画布', icon: <Send size={14} />, disabled: !!resultBusy }] : []),
                                                { id: 'favorite', label: favorite ? '取消收藏' : '收藏', icon: <Star size={14} fill={favorite ? 'currentColor' : 'none'} /> },
                                                { id: 'info', label: '生成信息', icon: <Info size={14} /> },
                                            ]} onChoose={action => void resultAction(action, node, entry, allEntries)} />
                                            {favorite && <Star className="sg-favorite-mark" size={11} fill="currentColor" aria-label={tUi("已收藏")} />}
                                        </div>
                                        {progress !== undefined && <div className={`sg-download-track${progress > 0 ? '' : ' is-wait'}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label={tUi("下载进度")}><i style={{ width: `${progress}%` }} /></div>}
                                    </div>;
                                })}</div> : <StudioGenerationPending node={node} history={historyByNode.get(node.id)} onEdit={() => node.settings?.studioImageTool ? reopenImageTool(node) : edit(node)} onRetry={() => node.settings?.studioImageTool ? reopenImageTool(node) : submit(edit(node))} onDismiss={() => dismissFailed(node)} />}
                            </div>;
                        })}</div>
                    </>}</StudioRoundFrame>;
                })}
            </div> : <div className="sg-empty"><h2>{query || filter !== 'all' ? tUi("还没有匹配的作品") : draft.kind === 'music' ? tUi("把一段描述，写成音乐") : draft.kind === '3d' ? tUi("把一句话，做成模型") : draft.kind === 'video' ? tUi("把一句话，拍成视频") : tUi("把一句话，绘成画面")}</h2><p>{draft.kind === 'music' ? tUi("写下风格、情绪和乐器。") : draft.kind === '3d' ? tUi("写下物体，也可以拖入一张参考图。") : draft.kind === 'video' ? tUi("写下镜头与动作，也可以拖入参考素材。") : tUi("写下画面，也可以直接拖入参考素材。")}</p>{!query && filter === 'all' && draft.kind === 'image' && <div className="sg-starters">{['电影感的雨夜街头，霓虹光映在积水中，低机位，宽银幕构图', '设计一张奇幻游戏角色设定图，统一呈现正面、侧面与背面，细腻材质', '极简产品摄影，暖白背景，柔和侧光，突出产品的质感与轮廓'].map((prompt, index) => <button key={prompt} onClick={() => { patch({ prompt }); promptInput.current?.focus(); }}><span>{tUi(['电影画面', '角色设定', '产品视觉'][index])}</span><span>{tUi("试试这个想法 ↗")}</span></button>)}</div>}</div>}
        </div>
        <ChatConversationLocator items={locatorItems} isDark={isDark} onJump={item => jumpToRound(item.id)} />
        {!atLatest && rounds.length > 0 && <button className="sg-latest" onClick={() => { readingAnchor.current = null; userScrolling.current = false; follow.current = true; setAtLatest(true); if (feed.current) feed.current.scrollTop = feed.current.scrollHeight; }}><ArrowDown size={14} />{tUi("回到最新作品")}</button>}
        </div>
        <div className="sg-bottom">
            {(activeCount > 0 || failedCount > 0) && <div className="sg-task-dock" aria-label={tUi("当前会话任务")}><span role="status">{activeCount > 0 ? tUi("{0} 个作品正在生成", activeCount) : tUi("有作品需要处理")}</span><div>{activeCount > 0 && <button onClick={() => jumpToTask(false)}><Loader2 size={13} className="sg-spin" />{tUi("查看进度")}</button>}{failedCount > 0 && <button className="sg-task-failed" onClick={() => jumpToTask(true)}>{failedCount}{tUi(" 个未完成 · 查看")}</button>}</div></div>}
            <div className="sg-composer-shell">
                <div data-chat-file-drop-zone="studio-generation" className={`sg-composer${dragActive ? ' is-dragging' : ''}`}
                    onPasteCapture={event => { const files = Array.from(event.clipboardData.files); if (files.length) { event.preventDefault(); event.stopPropagation(); void importFiles(files); } }}
                    onDragEnd={() => { dragDepth.current = 0; setDragActive(false); }}
                    onDragEnter={event => { if (Array.from(event.dataTransfer.types).includes('Files')) { event.preventDefault(); dragDepth.current++; setDragActive(true); } }}
                    onDragLeave={event => { event.preventDefault(); if (--dragDepth.current <= 0) { dragDepth.current = 0; setDragActive(false); } }}
                    onDragOver={event => { event.preventDefault(); event.stopPropagation(); }}
                    onDrop={event => { event.preventDefault(); event.stopPropagation(); dragDepth.current = 0; setDragActive(false); void importFiles(Array.from(event.dataTransfer.files)); }}>
                    {dragActive && <div className="sg-drop-hint"><Upload size={22} />{tUi("松开，添加为参考素材")}</div>}
                    <div className="sg-composer-content">
                    <StudioReferenceDeck expanded={activeDropdown?.type.startsWith('ref-')} disabled={preparing || loading} onAdd={() => fileInput.current?.click()} items={draft.references.map(ref => {
                        const node = nodesById.get(ref.nodeId);
                        return { id: ref.nodeId, title: node?.nodeName || tUi('素材已删除'), label: `@${ref.label}`,
                            selectLabel: tUi('插入参考 {0}', ref.label), onSelect: () => insertReference(ref.label),
                            removeLabel: tUi('移除参考 {0}', ref.label), onRemove: () => removeReference(ref.nodeId),
                            preview: node ? referencePreview(node) : <ImagePlus size={20} />,
                            details: <><span title={node?.nodeName}>{node?.nodeName || tUi("素材已删除")}</span>{(draft.videoMode === 'frames' || draft.videoMode === 'mixed' || (!draft.videoMode && parameters.frames)) && node && studioReferenceKind(node) === 'image' ? menu(`ref-${ref.label}`, ref.port, ['default', 'veo_start', 'veo_end'], value => patch({ references: draft.references.map(item => item.nodeId === ref.nodeId ? { ...item, port: value as StudioGenerationReference['port'] } : item) }), tUi('参考 {0} 的用途', ref.label), 'above', ['普通参考', '首帧', '尾帧']) : <small>{node ? tUi({ image: '图片参考', video: '视频参考', audio: '音频参考' }[studioReferenceKind(node)]) : tUi("请移除后重新添加")}</small>}</>,
                        };
                    })} />
                    <StudioGenerationPrompt isDark={isDark} key={sessionId} draft={draft} nodes={nodes} editorRef={promptInput} onChange={prompt => patch({ prompt })} onSubmit={() => submit()} />
                    </div>
                    <div className="sg-composer-bar"><div className="sg-bar-left">
                        <button className="sg-icon-button" aria-label={tUi("添加本地素材")} title={tUi("上传参考图片、视频或音频")} onClick={() => fileInput.current?.click()} disabled={preparing || loading}>{preparing ? <Loader2 size={16} className="sg-spin" /> : <Plus size={17} />}</button>
                        <span className="sg-toolbar-divider" aria-hidden="true" />
                        <div className="sg-mode" role="group" aria-label={tUi("创作类型")}>
                            <button type="button" title={tUi("图片")} aria-label={tUi("图片")} aria-pressed={draft.kind === 'image'} onClick={() => changeKind('image')}><Images size={14} strokeWidth={1.75} /><span>{tUi("图片")}</span></button>
                            <button type="button" title={tUi("视频")} aria-label={tUi("视频")} aria-pressed={draft.kind === 'video'} onClick={() => changeKind('video')}><Video size={14} strokeWidth={1.75} /><span>{tUi("视频")}</span></button>
                            <button type="button" title={tUi("音乐")} aria-label={tUi("音乐")} aria-pressed={draft.kind === 'music'} onClick={() => changeKind('music')}><Music2 size={14} strokeWidth={1.75} /><span>{tUi("音乐")}</span></button>
                            <button type="button" title="3D" aria-label="3D" aria-pressed={draft.kind === '3d'} onClick={() => changeKind('3d')}><Box size={14} strokeWidth={1.75} /><span>3D</span></button>
                        </div>
                        <span className="sg-toolbar-divider" aria-hidden="true" />
                        <ChatModelDropdown scopeId="studio-generation" dropdownType="model" value={draft.model} models={modelOptions.filter(item => item.type === studioGenerationModelType(draft.kind))}
                            isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={id => { const next = modelOptions.find(item => item.id === id); if (next) { setDraft(old => changeStudioGenerationModel(old, next)); setNotice(''); } }}
                            logoKind={draft.kind === '3d' ? 'image' : draft.kind} showChannelBar channelKind="gen" menuPlacement="above" buttonVariant="transparent" buttonTitle={tUi('选择生成模型')} className="sg-model-picker" menuClassName="sg-popup sg-model-popup" menuMaxHeight={330} />
                        <StudioGenerationParameters isDark={isDark} draft={draft} model={model} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onChange={value => value.videoMode ? setDraft(old => { setNotice(''); return applyStudioVideoMode(old, value.videoMode!); }) : patch(value)} />
                        <StudioGenerationKindControls isDark={isDark} draft={draft} model={model} models={modelOptions} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onChange={patch} onSelectModel={next => { setDraft(old => changeStudioGenerationModel(old, next)); setNotice(''); }} />
                    </div><div className="sg-bar-right">
                        <div className="sg-parameters">
                            {(draft.kind === 'image' || draft.kind === 'video') && !geminiMediaMode(model?.id) && !isFlowWebModel(model?.id) && (
                                <label className="sg-b64-toggle" title={tUi("图片改用 Base64 发送到 API，视频仍走链接")}>
                                    <input type="checkbox" checked={draft.ossImageBase64} onChange={(event) => patch({ ossImageBase64: event.target.checked })} />
                                    <span>B64</span>
                                </label>
                            )}
                            {model && !geminiMediaMode(model.id) && !isFlowWebModel(model.id) && model.id !== GEMINI_WEB_MUSIC_MODEL && model.id !== 'codex-image' && <div className="sg-key-picker" role="group" aria-label={tUi("模型 Key 与平台分组")}><KeyRound size={11} />
                                {hasPlatformGroups ? <PlatformGroupPicker platformGroup={draft.platformGroup || PLATFORM_GROUP_AUTO} modelId={model.id} modelConfigId={model.id}
                                    modelName={model.modelName || model.id} uiResolution={draft.resolution} isDark={isDark} onGroupChange={platformGroup => patch({ platformGroup })}
                                    persistModelSettings={false} buttonVariant="bare" menuPlacement="above" menuClassName="sg-popup" />
                                    : <button type="button" title={tUi("在模型设置中管理此接口的 Key")} onClick={() => openSettingsPanel(studioGenerationModelType(draft.kind))}>{tUi("模型 Key")}</button>}
                            </div>}
                        </div>
                        {activeCount > 0 && <span className="sg-muted">{activeCount}{tUi(" 个生成中")}</span>}
                        <button className="sg-submit" aria-label={tUi("开始生成")} disabled={loading || preparing || !model || !studioGenerationHasInput(draft)} onClick={() => submit()}><ArrowUp size={16} /></button>
                    </div></div>
                </div>
                <input ref={fileInput} type="file" accept="image/*,video/*,audio/*" multiple hidden onChange={event => { void importFiles(Array.from(event.target.files || [])); event.target.value = ''; }} />
            </div>
            {(props.storageError || notice) && <div className="sg-footer" aria-live="polite"><span className="sg-notice" role="status">{tUi(props.storageError || notice)}</span></div>}
        </div>
        </div>
        {showAssets && <aside id="sg-asset-sidebar" className="sg-asset-sidebar" aria-label={tUi("参考素材库")}>
            <div className="sg-asset-picker-head"><div className="sg-asset-tabs"><button aria-pressed={assetTab === 'materials'} onClick={() => setAssetTab('materials')}>{tUi("我的素材")}</button><button aria-pressed={assetTab === 'history'} onClick={() => setAssetTab('history')}>{tUi("生成历史")}</button></div><button aria-label={tUi("关闭素材选择")} onClick={() => setShowAssets(false)}><X size={16} /></button></div>
            <label className="sg-asset-search"><Search size={14} /><input aria-label={tUi("搜索参考素材")} placeholder={tUi("搜索素材或提示词")} value={assetQuery} onChange={event => setAssetQuery(event.target.value)} />{assetQuery && <button aria-label={tUi("清空素材搜索")} onClick={() => setAssetQuery('')}><X size={13} /></button>}</label>
            <div className="sg-asset-types" role="group" aria-label={tUi("素材类型")}>{['all', 'image', 'video', 'audio'].map((kind, index) => <button key={kind} aria-pressed={assetKind === kind} onClick={() => setAssetKind(kind)}>{tUi(['全部', '图片', '视频', '音频'][index])}</button>)}</div>
            <p className="sg-muted">{assetTab === 'history' ? tUi("与画布共用历史，点击添加为参考，双击查看大图") : tUi("独立保存的素材，点击添加为参考，双击查看大图")}</p>
            <div className="sg-asset-scroll">
                <div className="sg-asset-grid">
                    {assetTab === 'materials' ? <><button className="sg-import-tile" disabled={preparing || loading} onClick={() => fileInput.current?.click()}><Plus size={22} /><span>{tUi("本地上传")}</span></button>{visibleAssets.slice(0, historyLimit).map(node => {
                        const selected = draft.references.some(ref => ref.nodeId === node.id);
                        const entry = studioNodePreviewEntry(node);
                        const visual = entry.mediaType === 'image' || entry.mediaType === 'video';
                        return <button key={node.id} title={node.nodeName || tUi("未命名素材")} aria-label={tUi("引用素材：{0}", node.nodeName || '未命名素材')} aria-pressed={selected} onClick={event => { if (event.detail >= 2 && visual) { openAssetPreview(entry, event.currentTarget, { title: node.nodeName, prompt: node.prompt }); return; } queueAssetReference(() => addReference(node.id)); }}>{referencePreview(node)}<span className="sg-asset-caption">{node.nodeName || tUi("未命名素材")}</span>{selected && <i className="sg-asset-selected"><Check size={12} /></i>}</button>;
                    })}</> : visibleHistory.slice(0, historyLimit).map(item => {
                        const selected = selectedHistory.has(item.id);
                        const visual = item.type === 'image' || item.type === 'video';
                        return <button key={item.id} title={item.prompt || tUi("生成作品")} aria-label={tUi("引用历史：{0}", item.prompt || '生成作品')} aria-pressed={selected} disabled={item.status !== 'completed' || preparing || loading} onClick={event => { if (event.detail >= 2 && visual) { openAssetPreview(item.type === 'video' ? studioHistoryVideoEntry(item) : studioHistoryImageEntry(item), event.currentTarget, { title: item.modelName, prompt: item.prompt }); return; } queueAssetReference(() => void useHistory(item)); }}>
                            {item.type === 'audio' ? <Music2 size={24} /> : <StudioGenerationMedia entry={{ id: item.id, createdAt: 0, mediaType: item.type === 'video' ? 'video' : 'image', content: item.url, originalUrl: item.originalUrl || item.url, thumbnailUrl: item.thumbnailUrl || item.url, videoPosterUrl: item.videoPosterUrl, assetId: item._assetId, generatedImages: [] }} />}
                            <span className="sg-asset-caption">{item.prompt || tUi("生成作品")}</span>{selected ? <i className="sg-asset-selected"><Check size={12} /></i> : item.status !== 'completed' && <small className="sg-asset-status">{item.status === 'generating' ? tUi("生成中") : tUi("生成失败")}</small>}
                        </button>;
                    })}
                </div>
                {!(assetTab === 'history' ? visibleHistory : visibleAssets).length && <p className="sg-asset-empty">{assetQuery || assetKind !== 'all' ? tUi("没有匹配的素材") : assetTab === 'history' ? tUi("完成的作品会出现在这里") : tUi("从电脑拖入图片、视频或音频")}</p>}
                {(assetTab === 'history' ? visibleHistory : visibleAssets).length > historyLimit && <button className="sg-load-more" onClick={() => setHistoryLimit(value => value + 80)}>{tUi("加载更多")}</button>}
            </div>
        </aside>}
        </div>
        {preview && createPortal(<LightboxHost key={preview.item.id} item={preview.item} openingMotion={preview.motion} quickOpen showPromptCopy={false} onClose={() => setPreview(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
        {resultInfo && <StudioGenerationResultInfo {...resultInfo} nodes={nodes} history={historyByNode.get(resultInfo.node.id)} modelName={toolModelName(resultInfo.node) || modelLabel(modelOptions.find(item => item.id === resultInfo.node.settings?.model))} groupLabel={isFlowWebModel(resultInfo.node.settings?.model) ? '' : credentialLabel(String(resultInfo.node.settings?.platformGroup || PLATFORM_GROUP_AUTO))} onClose={() => setResultInfo(null)} />}
    </section>;
}
