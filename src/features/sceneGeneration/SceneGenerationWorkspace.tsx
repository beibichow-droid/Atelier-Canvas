import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Copy, Download, History, Image, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { GenerationBridgeApi } from '../../app/generationBridgeTypes';
import { apiConfigManager } from '../../config';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { StudioGenerationParameters } from '../../app/studioShell/StudioGenerationParameters';
import { StudioGenerationMedia, studioHistoryImageEntry, studioMediaPreview } from '../../app/studioShell/StudioGenerationMedia';
import { studioGenerationOptions } from '../../app/studioShell/studioGeneration';
import { studioGenerationHistoryIndex, studioGenerationTaskView } from '../../app/studioShell/studioGenerationTask';
import { studioResultHistory } from '../../app/studioShell/studioGenerationResult';
import { LightboxHost, preloadLightbox } from '../../app/LightboxHost';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { useGlobalGeneratingVersion, useNodeRuntimeTask, taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { teachingDraftKey } from '../../utils/teachingMode';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, resolveHistoryItemPrompt } from '../../utils/historyPersistence';
import { isHistoryPromptPreview } from '../../utils/historyListLoadPolicy';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { buildSceneNodes, parseSceneDraft, sceneModelDraft, scenePrompt, sceneRecipe, SCENE_STYLES, SCENE_VIEWS, type SceneDraft } from './sceneGeneration';
import './sceneGeneration.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_scene_generation_v1');
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const loadDraft = () => { try { return parseSceneDraft(localStorage.getItem(draftKey())); } catch { return parseSceneDraft(null); } };

function SceneSketch({ view }: { view: SceneDraft['view'] }) {
    return <svg viewBox="0 0 400 240" aria-hidden="true" className={`sc-sketch sc-sketch--${view}`} fill="none">
        <g stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
            {view === 'front' ? <>
                <path className="sc-sketch-ground" d="M35 45H365V200H35Z" />
                <path d="M35 145H365M185 45V200M215 45V200" strokeDasharray="5 5" />
                {[70, 250].map(x => <g key={x}><path className="sc-sketch-roof" d={`M${x} 90l35-30 35 30v12h-70Z`} /><path d={`M${x + 5} 102v25h60v-25M${x + 28} 127v-18h14v18`} /><path d={`M${x} 174h70M${x} 181h70`} /></g>)}
            </> : view === 'isometric' ? <>
                <path className="sc-sketch-ground" d="M30 130 200 45 370 130 200 215Z" />
                <path d="m30 130 170 85 170-85M115 88l170 85M115 173 285 88" strokeDasharray="5 5" />
                {[0, 100].map(x => <g key={x} transform={`translate(${x} ${x ? -15 : 0})`}><path d="m95 120 35 18 35-18v40l-35 18-35-18ZM130 138v40" /><path className="sc-sketch-roof" d="m85 115 30-36 60 30-45 29Z" /></g>)}
            </> : <>
                <path className="sc-sketch-ground" d={view === 'terraria' ? 'M25 130h90v-15h75v28h80v-18h105v80H25Z' : 'M25 175h350v30H25Z'} />
                {view === 'terraria' ? <><path d="M25 150h75l22 20h55l25-15h53l25 25h95M100 130V78m-24 0 24-40 24 40ZM310 125V68m-22 0 22-35 22 35Z" /><path className="sc-sketch-roof" d="M145 188v-18h35l15 18Z" /><path d="m245 185 8-8 8 8-8 8Z" /></> : <><path opacity=".35" d="M25 110h40V70h35v40h40V45h40v65h40V60h55v50h40V80h60v30" /><path d="M65 175v-42h70v42M250 175V95h70v80M275 95V70h20v25M155 175v-17h45v17" /><path className="sc-sketch-roof" d="M55 133v-13h90v13ZM240 95V83h90v12Z" /><path d="M25 200h350M350 200V145h25" /></>}
            </>}
        </g>
    </svg>;
}

function SceneProgress({ nodes, historyIndex }: { nodes: CanvasNode[]; historyIndex: Map<string, HistoryItem> }) {
    const subscribe = useCallback((listener: () => void) => {
        const cleanups = nodes.map(node => taskRuntimeStore.subscribeNode(node.id, listener));
        return () => cleanups.forEach(cleanup => cleanup());
    }, [nodes]);
    const snapshot = useCallback(() => Math.round(nodes.reduce((sum, node) => {
        const view = studioGenerationTaskView(node, historyIndex.get(node.id), taskRuntimeStore.getNodeSnapshot(node.id));
        return sum + (view.error ? 100 : view.progress);
    }, 0) / Math.max(1, nodes.length)), [nodes, historyIndex]);
    const progress = useSyncExternalStore(subscribe, snapshot, snapshot);
    return <ToolGenerationProgress label={tUi('场景生成中…')} progress={progress} />;
}

function SceneError({ node, history, onRetry }: {
    node: CanvasNode; history?: HistoryItem; onRetry: () => void;
}) {
    const runtime = useNodeRuntimeTask(node.id);
    const view = studioGenerationTaskView(node, history, runtime);
    if (!view.error) return null;
    return <div className="sc-result-error"><small role="alert">{errorText(view.error)}</small><button onClick={onRetry}>{tUi('重试这张')}</button></div>;
}

export default function SceneGenerationWorkspace({ host, apiConfigs, nodes, setNodes, generate, history, setHistory, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; nodes: CanvasNode[]; setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    generate: GenerationBridgeApi['generate']; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); useOpenRouterSendPlatform(); useGlobalGeneratingVersion();
    const { isDark } = useStudioContentTheme();
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [revision, setRevision] = useState(0), [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [selectedSnapshot, setSelected] = useState<HistoryItem | null>(null), [notice, setNotice] = useState('');
    const [working, setWorking] = useState(false), [showHistory, setShowHistory] = useState(false), [older, setOlder] = useState<HistoryItem[]>([]);
    const [loadingHistory, setLoadingHistory] = useState(false), [query, setQuery] = useState(''), [limit, setLimit] = useState(48);
    const [preview, setPreview] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const alive = useRef(true), actionLock = useRef(false), submitLock = useRef(false), submitted = useRef(new Set<string>());
    const dialog = useRef<HTMLDialogElement>(null), owner = useRef(`scene-${crypto.randomUUID()}`);
    const sceneNodes = useMemo(() => nodes.filter(node => sceneRecipe(node)), [nodes]);
    const currentBatch = useMemo(() => {
        const batchId = sceneNodes.length ? sceneRecipe(sceneNodes[sceneNodes.length - 1])?.batchId : '';
        return sceneNodes.filter(node => sceneRecipe(node)?.batchId === batchId);
    }, [sceneNodes]);
    const latest = useRef({ nodes: sceneNodes, history }); latest.current = { nodes: sceneNodes, history };
    const historyIndex = useMemo(() => studioGenerationHistoryIndex(history), [history]);
    const selected = useMemo(() => {
        if (!selectedSnapshot) return null;
        const current = history.find(item => item.id === selectedSnapshot.id);
        return current ? { ...selectedSnapshot, ...current,
            url: selectedSnapshot.url || current.url, originalUrl: current.originalUrl || current._ossRemoteUrl || selectedSnapshot.originalUrl,
            thumbnailUrl: current.thumbnailUrl || selectedSnapshot.thumbnailUrl,
            prompt: selectedSnapshot.prompt || current.prompt, sceneGeneration: current.sceneGeneration || selectedSnapshot.sceneGeneration,
        } : selectedSnapshot;
    }, [selectedSnapshot, history]);
    const busy = sceneNodes.some(node => studioGenerationTaskView(node, historyIndex.get(node.id), taskRuntimeStore.getNodeSnapshot(node.id)).running);
    const busyRef = useRef(busy); busyRef.current = busy;
    const models = useMemo(() => apiConfigs.filter(c => c.enabled !== false && c.type === 'Image'), [apiConfigs, revision]);
    const model = models.find(c => c.id === draft.model) || (!draft.model ? models[0] : undefined);
    const effective = model ? sceneModelDraft(draft, model) : draft;
    const view = SCENE_VIEWS.find(v => v.id === draft.view)!;
    const prompt = scenePrompt(draft);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()]))
        .filter(item => item.type === 'image' && item.studioTool === 'scene-generation' && item.status === 'completed')
        .sort((a, b) => (b.timestamp || b.startTime || 0) - (a.timestamp || a.startTime || 0)), [older, history]);
    const recordLabel = (item: HistoryItem) => item.sceneGeneration?.draft.description || item.prompt || tUi('场景生成');
    const shownRecords = records.filter(item => recordLabel(item).toLowerCase().includes(query.toLowerCase()));
    const patch = (value: Partial<SceneDraft>) => setDraft(current => ({ ...current, ...value }));
    const saveDraft = () => localStorage.setItem(draftKey(), JSON.stringify(draftRef.current));
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (busyRef.current) throw new Error('场景正在生成，请完成后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => {
        const refresh = () => setRevision(n => n + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        const changed = () => { setDraft(loadDraft()); setSelected(null); setOlder([]); setShowHistory(false); setNodes(old => old.filter(node => !sceneRecipe(node))); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { unsubscribe(); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
    }, [setNodes]);
    useEffect(() => { setStudioBusy('canvas', owner.current, busy); return () => setStudioBusy('canvas', owner.current, false); }, [busy]);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            const ids = new Set(latest.current.nodes.map(node => node.id));
            for (const nodeId of ids) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { nodeId } }));
            for (const item of latest.current.history) if (ids.has(item.sourceNodeId || '') && item.status === 'generating') {
                window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: item.remoteTaskId || item.id, nodeId: item.sourceNodeId } }));
            }
            setHistory(old => old.map(item => ids.has(item.sourceNodeId || '') && item.status === 'generating'
                ? { ...item, status: 'failed', errorMsg: '场景工具已关闭，已停止等待生成。' } : item));
            setStudioBusy('canvas', owner.current, false);
        };
    }, [setHistory]);
    // Dispatch only after nodes enter the shared document. A resolved submission is not a completed image.
    useEffect(() => {
        for (const node of sceneNodes) {
            if (submitted.current.has(node.id)) continue;
            submitted.current.add(node.id);
            void generate(node).catch(error => { if (alive.current) setNodes(old => old.map(n => n.id === node.id ? { ...n, isGenerating: false, errorMsg: errorText(error) } : n)); });
        }
        if (sceneNodes.length) submitLock.current = false;
    }, [sceneNodes, generate, setNodes]);
    useEffect(() => {
        if (!selected) {
            const batchId = sceneNodes.length ? sceneRecipe(sceneNodes[sceneNodes.length - 1])?.batchId : '';
            const node = sceneNodes.find(n => sceneRecipe(n)?.batchId === batchId && studioGenerationTaskView(n, historyIndex.get(n.id)).entries.length);
            const entry = node && studioGenerationTaskView(node, historyIndex.get(node.id)).entries[0];
            if (node && entry) {
                const stored = historyIndex.get(node.id), result = studioResultHistory(node, entry, stored?.modelName || '');
                setSelected({ ...result, id: stored?.id || result.id, thumbnailUrl: stored?.thumbnailUrl || stored?._ossThumbnailUrl || result.thumbnailUrl, studioTool: 'scene-generation', sceneGeneration: sceneRecipe(node) });
            }
        }
    }, [sceneNodes, selected, historyIndex]);
    useEffect(() => { if (!host) { setShowHistory(false); setActiveDropdown(null); setPreview(null); } }, [host]);
    useEffect(() => { if (showHistory && host) dialog.current?.showModal(); else dialog.current?.close(); }, [showHistory, host]);
    useEffect(() => {
        if (!showHistory) return;
        let current = true; setLoadingHistory(true); setQuery(''); setLimit(48);
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (current) setOlder(page.items); })
            .catch(error => { if (current) setNotice(errorText(error)); }).finally(() => { if (current) setLoadingHistory(false); });
        return () => { current = false; };
    }, [showHistory]);
    const submit = (input = effective) => {
        if (submitLock.current || busyRef.current || actionLock.current) return;
        const config = models.find(m => m.id === input.model);
        if (!config) { setNotice('请先在 API 接入中启用图像模型，再选择模型。'); return; }
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return; }
        try {
            const snapshot = sceneModelDraft(input, config), output = buildSceneNodes(snapshot, config);
            submitLock.current = true; busyRef.current = true; setDraft(snapshot); setNotice(''); setActiveDropdown(null); setSelected(null);
            setNodes(old => [...old, ...output]);
        } catch (error) { submitLock.current = false; setNotice(errorText(error)); }
    };
    const runAction = async (action: () => Promise<void>) => {
        if (actionLock.current) return;
        actionLock.current = true; setWorking(true); setNotice('');
        try { await action(); } catch (error) { if (alive.current) setNotice(errorText(error)); }
        finally { actionLock.current = false; if (alive.current) setWorking(false); }
    };
    const restore = (item: HistoryItem) => void runAction(async () => {
        const restored = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) };
        restored.prompt = await resolveHistoryItemPrompt(restored);
        if (restored.sceneGeneration && isHistoryPromptPreview(restored.prompt)) restored.prompt = scenePrompt(restored.sceneGeneration.draft);
        if (!alive.current) return;
        setSelected(restored);
        if (restored.sceneGeneration) setDraft(parseSceneDraft(JSON.stringify(restored.sceneGeneration.draft)));
        setShowHistory(false);
        setNotice(restored.sceneGeneration ? '已恢复场景参数，可修改后再生成。' : '已恢复场景图片，旧记录未保存场景参数。');
    });
    if (!host) return null;
    return createPortal(<section className="sc-workspace" aria-label={tUi('场景生成')}>
        <header className="sc-header"><button className="sc-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('场景生成')}</h1><p>{tUi('把一个地点，变成游戏里的世界。')}</p></div><button onClick={() => setShowHistory(true)}><History size={15} />{tUi('生成记录')}</button></header>
        <div className="sc-body"><main className="sc-main"><div className="sc-stage-heading"><span>{selected ? tUi('场景预览') : tUi('构图示意')}</span><small>{tUi(SCENE_VIEWS.find(v => v.id === selected?.sceneGeneration?.draft.view)?.hint || view.hint)}</small></div>
            <div className="sc-stage" aria-busy={busy}>{busy ? <SceneProgress nodes={currentBatch} historyIndex={historyIndex} /> : selected ? <button className="sc-preview" aria-label={tUi('放大查看场景')} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={e => setPreview(studioMediaPreview(studioHistoryImageEntry(selected), e.currentTarget, { title: '场景生成', prompt: selected.prompt }))}><StudioGenerationMedia entry={studioHistoryImageEntry(selected)} thumbnailOnly /></button>
                : <div className="sc-empty"><SceneSketch view={draft.view} /><strong>{tUi(view.hint)}</strong><p>{tUi('描述环境与物件，视角和画风交给场景设置。')}</p><small>{tUi('构图示意，非生成结果')}</small></div>}
            </div>
            <div className="sc-result-bar">
                <button disabled={!selected || working} onClick={() => void runAction(async () => {
                    if (!selected) return;
                    const { downloadLightboxToUserFolder } = await import('../../utils/lightboxDownload');
                    const result = await downloadLightboxToUserFolder(selected.originalUrl || selected.url, `场景-${Date.now()}`, 'image', { assetId: selected._assetId });
                    if (!result.ok) throw new Error(result.error || '下载未完成，请重试。');
                    if (alive.current) setNotice(result.hint);
                })}><Download size={15} />{tUi('下载原图')}</button>
                <button disabled={!selected || working || !onSendToCanvas} onClick={() => void runAction(async () => {
                    if (!selected || !onSendToCanvas) return;
                    const sent = await onSendToCanvas([selected]);
                    if (sent === false) throw new Error('未能发送到画布，请检查原图后重试。');
                    if (alive.current) setNotice('场景已发送到画布。');
                })}><ArrowUpRight size={15} />{tUi('发送到画布')}</button>
            </div>
            {!!sceneNodes.length && <div className="sc-errors" aria-label={tUi('场景生成错误')}>{sceneNodes.slice(-16).map(node => <SceneError key={node.id} node={node} history={historyIndex.get(node.id)} onRetry={() => submit({ ...sceneRecipe(node)!.draft, count: 1 })} />)}</div>}
        </main><aside className="sc-sidebar"><div className="sc-settings">
            <section><div className="sc-section-heading"><strong>{tUi('场景视角')}</strong><small>01</small></div><div className="sc-view-options">{SCENE_VIEWS.map(option => <button key={option.id} aria-pressed={draft.view === option.id} onClick={() => patch({ view: option.id })}><SceneSketch view={option.id} /><strong>{tUi(option.label)}</strong><small>{tUi(option.hint)}</small></button>)}</div></section>
            <section><div className="sc-section-heading"><label htmlFor="scene-description">{tUi('场景描述')}</label><button className="sc-text-button" onClick={() => patch({ description: view.example })}>{tUi('填入示例')}</button></div><textarea id="scene-description" value={draft.description} maxLength={4000} rows={5} placeholder={tUi(view.example)} onChange={e => patch({ description: e.target.value })} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); submit(); } }} /><small className="sc-hint">{tUi('写下地点、建筑、地形和光线；无需重复描述视角。')}</small></section>
            <section><div className="sc-section-heading"><strong>{tUi('画面风格')}</strong><small>03</small></div><div className="sc-styles">{SCENE_STYLES.map(style => <button key={style.id} aria-pressed={draft.style === style.id} onClick={() => patch({ style: style.id })}>{tUi(style.label)}</button>)}</div></section>
            <details className="sc-prompt"><summary>{tUi('查看生成提示词')}</summary><pre>{prompt}</pre><button onClick={() => void runAction(async () => { await navigator.clipboard.writeText(prompt); if (alive.current) setNotice('生成提示词已复制。'); })}><Copy size={13} />{tUi('复制提示词')}</button></details>
        </div><footer className="sc-generate"><div className="sc-model-row"><ChatModelDropdown scopeId="scene-generation" value={model?.id || draft.model} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={id => { const next = models.find(m => m.id === id); if (next) setDraft(d => sceneModelDraft(d, next)); }} logoKind="image" className="sc-model-picker" showChannelBar channelKind="gen" menuPlacement="above" />
            {model && <PlatformGroupPicker modelId={model.id} modelConfigId={model.id} modelName={model.modelName} platformGroup={effective.platformGroup} onGroupChange={platformGroup => patch({ platformGroup })} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} />}
            </div><StudioGenerationParameters scopeId="scene-generation" draft={{ kind: 'image', ratio: effective.ratio, resolution: effective.resolution, count: draft.count, duration: '' }} model={model} options={model ? studioGenerationOptions(model) : undefined} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onChange={value => patch(value)} counts={[1, 2, 3, 4, 5, 6, 7, 8]} isDark={isDark} />
            <button className="sc-primary" disabled={busy || working || !model || !draft.description.trim()} onClick={() => submit()}>{!busy && <Image size={16} />}{tUi(busy ? '场景生成中…' : '生成场景')}{!busy && draft.count > 1 && ` · ${draft.count}`}</button>
            <p className="sc-hint">{tUi(model ? 'Ctrl / ⌘ + Enter 生成 · 每张独立保存' : '请先在 API 接入中配置并启用图像模型。')}</p>{notice && <p className="sc-notice" role="status">{tUi(notice)}</p>}
        </footer></aside></div>
        <dialog ref={dialog} className="sc-history" onCancel={() => setShowHistory(false)} onClick={e => { if (e.target === e.currentTarget) setShowHistory(false); }}><header><strong>{tUi('场景生成记录')}</strong><button className="sc-icon" aria-label={tUi('关闭生成记录')} onClick={() => setShowHistory(false)}><X size={18} /></button></header><input aria-label={tUi('搜索场景')} placeholder={tUi('搜索场景描述')} value={query} onChange={e => { setQuery(e.target.value); setLimit(48); }} /><div className="sc-history-grid">{showHistory && shownRecords.slice(0, limit).map(item => <button key={item.id} disabled={working} onClick={() => restore(item)}><StudioGenerationMedia entry={studioHistoryImageEntry(item)} thumbnailOnly /><span>{recordLabel(item)}</span></button>)}</div>{loadingHistory ? <p role="status">{tUi('正在读取历史…')}</p> : !shownRecords.length && <p>{tUi('暂无场景生成记录')}</p>}{shownRecords.length > limit && <button onClick={() => setLimit(n => n + 48)}>{tUi('显示更多')}</button>}</dialog>
        {preview && createPortal(<LightboxHost item={preview.item} openingMotion={preview.motion} quickOpen showPromptCopy={false} onClose={() => setPreview(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
