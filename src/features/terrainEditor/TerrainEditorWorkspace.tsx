import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Box, Download, History, Mountain, Plus, Redo2, Save, Sparkles, Trash2, Undo2, Upload, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { platformGroupForSavedApiKey, savedApiKeyIdFromPlatformGroup } from '../../utils/savedApiKeys';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { createHistoryTimeFields } from '../../utils/historySort';
import { filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { blobToDataURL } from '../../hooks/useGeneration/helpers';
import { loadLocalImage } from '../localEdit/localEditRuntime';
import { storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { modelOriginalBlob, outputModelHistory, storeModelMedia } from '../hd2dOptimize/hd2dOptimizeRuntime';
import { BLENDS, NOISE_TYPES, packTerrain, readTerrainSettings, TERRAIN_RESOLUTIONS, terrainPreset, terrainPrompt, unpackTerrain, type NoiseLayer, type TerrainBrush, type TerrainDocument, type TerrainRecipe, type TerrainSettings, type TerrainView } from './terrain';
import { runTerrain, runTerrainConcept } from './terrainRuntime';
import type { TerrainExportKind, TerrainFile } from './terrain.worker';
import TerrainStage from './TerrainStage';
import '../eightDirections/eightDirections.css';
import './terrainEditor.css';

type AiSettings = { modelId: string; group: string; savedKey: string; ratio: string; resolution: string; style: string; note: string; prompt: string };
type ConceptOutput = { document: TerrainDocument; blob: Blob; width: number; height: number; prompt: string; modelName: string };
const defaultAi: AiSettings = { modelId: '', group: PLATFORM_GROUP_AUTO, savedKey: '', ratio: '1:1', resolution: '2K', style: '风格化手绘', note: '', prompt: '' };
const draftKey = () => teachingDraftKey('qiaodoumayi_terrain_editor_v1');
function loadDraft() {
    try {
        const text = localStorage.getItem(draftKey()), raw = text ? JSON.parse(text) : {}, doc = raw.project ? unpackTerrain(JSON.stringify(raw.project)) : null;
        const ai = { ...defaultAi }; for (const key of Object.keys(ai) as (keyof AiSettings)[]) if (typeof raw.ai?.[key] === 'string') ai[key] = raw.ai[key].slice(0, 8000);
        return { doc, settings: readTerrainSettings(raw.settings || doc?.settings), ai, resultId: typeof raw.resultId === 'string' ? raw.resultId : '', error: '' };
    } catch { return { doc: null, settings: terrainPreset(), ai: defaultAi, resultId: '', error: '上次草稿读取失败，尚未覆盖。可重新导入导出的工程。' }; }
}

export default function TerrainEditorWorkspace({ host, apiConfigs, runEditImage, history, setHistory, onBack, onSendToCanvas }: {
    host: HTMLElement | null; apiConfigs: ApiConfig[]; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useOpenRouterSendPlatform(); const { isDark } = useStudioContentTheme();
    const [initial] = useState(loadDraft), [doc, setDoc] = useState<TerrainDocument | null>(initial.doc), [settings, setSettings] = useState(initial.settings), [ai, setAi] = useState(initial.ai), [resultId, setResultId] = useState(initial.resultId);
    const [view, setView] = useState<TerrainView | '3d' | 'concept'>('color'), [brush, setBrush] = useState<TerrainBrush>('raise'), [radius, setRadius] = useState(.06), [strength, setStrength] = useState(.06), [target, setTarget] = useState(.4);
    const [busy, setBusy] = useState(''), [progress, setProgress] = useState(0), [notice, setNotice] = useState(initial.error), [revision, setRevision] = useState(0), [stackRevision, setStackRevision] = useState(0);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null), [result, setResult] = useState<HistoryItem | null>(null), [pending, setPending] = useState<HistoryItem | null>(null);
    const [conceptOutput, setConceptOutput] = useState<ConceptOutput | null>(null);
    const [picker, setPicker] = useState(false), [older, setOlder] = useState<HistoryItem[]>([]), [limit, setLimit] = useState(40), [loadingHistory, setLoadingHistory] = useState(false);
    const file = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), alive = useRef(true), lock = useRef(false), abort = useRef<AbortController | null>(null), owner = useRef(`terrain-${crypto.randomUUID()}`);
    const past = useRef<TerrainDocument[]>([]), future = useRef<TerrainDocument[]>([]), docRef = useRef(doc); docRef.current = doc;
    const packed = useMemo(() => doc ? packTerrain(doc) : null, [doc]);
    const saveRef = useRef(() => {});
    saveRef.current = () => { if (initial.error && !doc) return; localStorage.setItem(draftKey(), JSON.stringify({ project: packed, settings, ai, resultId })); };
    useEffect(() => { const timer = window.setTimeout(() => { try { saveRef.current(); } catch { setNotice('自动保存失败，当前地形仍保留，请导出工程 JSON。'); } }, 700); return () => clearTimeout(timer); }, [packed, settings, ai, resultId]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current || pending || conceptOutput) throw new Error('地形正在处理或等待保存，请完成后再切换存储位置。'); saveRef.current(); }), [pending, conceptOutput]);
    useEffect(() => {
        alive.current = true;
        const refresh = () => setRevision(n => n + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        const reset = () => { const next = loadDraft(); setDoc(next.doc); setSettings(next.settings); setAi(next.ai); setResultId(next.resultId); setResult(null); setPending(null); setOlder([]); setPicker(false); setView('color'); past.current = []; future.current = []; setStackRevision(n => n + 1); setNotice(next.error); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        return () => { alive.current = false; abort.current?.abort(); try { saveRef.current(); } catch { /* 导出工程仍可手动保存。 */ } setStudioBusy('canvas', owner.current, false); unsubscribe(); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reset); };
    }, []);
    useEffect(() => { if (!host) { setPicker(false); setActiveDropdown(null); } }, [host]);
    useEffect(() => {
        if (!resultId || result?.id === resultId) return; let valid = true;
        void lookupHistoryItemByIdFromAuthority(resultId).then(item => { if (valid && item) setResult(item); }).catch(() => { if (valid) setNotice('上次图片暂时不可读，可从地形记录重新打开。'); }); return () => { valid = false; };
    }, [resultId]);
    useEffect(() => {
        if (!picker || !host) { dialog.current?.close(); return; }
        dialog.current?.showModal(); setLimit(40); setLoadingHistory(true); let valid = true;
        void Promise.all([loadAllHistoryPages({ mediaType: 'image' }), loadAllHistoryPages({ mediaType: '3d' })]).then(pages => { if (valid) setOlder(pages.flatMap(page => page.items)); }).catch(() => { if (valid) setNotice('历史读取失败，请重试。'); }).finally(() => { if (valid) setLoadingHistory(false); });
        return () => { valid = false; };
    }, [picker, host]);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()])).filter(item => item.studioTool === 'terrain-editor' && item.status === 'completed' && item.terrainEditor).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const models = useMemo(() => buildEditImageConfigList(apiConfigs.filter(config => config.enabled !== false)), [apiConfigs, revision]);
    const config = models.find(model => model.id === ai.modelId) || models[0], ratios = getRatiosForModel(config?.id || ''), resolutions = config?.resolutions?.length ? config.resolutions : getResolutionsForModel(config?.id || '');
    const ratio = ratios.includes(ai.ratio) ? ai.ratio : ratios.includes('1:1') ? '1:1' : ratios[0] || '1:1', resolution = resolutions.includes(ai.resolution) ? ai.resolution : resolutions[0] || '2K';
    const keyValue = ai.savedKey ? platformGroupForSavedApiKey(ai.savedKey) : ai.group;
    const prompt = ai.prompt || terrainPrompt(doc?.settings || settings, ai.style, ai.note);
    const patchAi = (patch: Partial<AiSettings>) => { if (!lock.current) setAi(value => ({ ...value, ...patch })); };
    const patch = (change: Partial<TerrainSettings>) => { if (!lock.current) setSettings(value => ({ ...value, ...change })); };
    const replace = (next: TerrainDocument) => { const previous = docRef.current; if (previous) { past.current.push(previous); if (past.current.length > 20) past.current.shift(); } future.current = []; docRef.current = next; setDoc(next); setStackRevision(n => n + 1); };
    const undo = (redo = false) => { if (lock.current) return; const source = redo ? future : past, destination = redo ? past : future, next = source.current.pop(); if (!next) return; if (docRef.current) destination.current.push(docRef.current); docRef.current = next; setDoc(next); setSettings(next.settings); setView(v => v === 'concept' ? 'color' : v); setStackRevision(n => n + 1); };
    const action = async (label: string, operation: (signal: AbortSignal) => Promise<void>) => {
        if (lock.current) return; if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return; }
        lock.current = true; const controller = new AbortController(); abort.current = controller; setBusy(label); setProgress(0); setNotice(''); setActiveDropdown(null); setStudioBusy('canvas', owner.current, true);
        try { await operation(controller.signal); } catch (error) { if (alive.current) setNotice(controller.signal.aborted ? '已停止，原地形和上次结果仍保留。' : sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error))); }
        finally { lock.current = false; abort.current = null; setStudioBusy('canvas', owner.current, false); if (alive.current) setBusy(''); }
    };
    const report = (n: number) => { if (alive.current) setProgress(n); };
    const generate = () => void action('正在生成地形…', async signal => {
        if (!settings.layers.some(l => l.enabled)) throw new Error('请至少启用一个噪声层。');
        const output = await runTerrain<{ document: TerrainDocument }>({ mode: 'generate', settings }, signal, report); signal.throwIfAborted();
        if (alive.current) { replace(output.document); setSettings(output.document.settings); setView('color'); setNotice('地形已生成，可手绘调整，也可切换到 3D 检查。'); }
    });
    const exportFile = (kind: TerrainExportKind) => void action('正在导出地形…', async signal => {
        if (!doc) return; const out = await runTerrain<TerrainFile>({ mode: 'export', document: doc, kind }, signal, report); signal.throwIfAborted();
        const saved = await downloadBlobToUserFolder(out.blob, out.name, 'image'); if (!saved.ok) throw new Error(saved.error || '导出未完成。'); if (alive.current) setNotice(saved.hint);
    });
    const persist = async (item: HistoryItem) => {
        if (!alive.current) return; setPending(item);
        await persistHistoryToStorage([item], { force: true });
        if (!alive.current) return; setHistory(items => [item, ...items.filter(old => old.id !== item.id)]); setResult(item); setResultId(item.id); setPending(null); setNotice('已保存地形工程和结果，可从记录继续编辑。');
    };
    const snapshot = async (kind: TerrainRecipe['kind'], signal: AbortSignal, concept?: ConceptOutput) => {
        const document = concept?.document || docRef.current; if (!document) throw new Error('请先生成或导入地形。');
        const id = crypto.randomUUID(), projectFile = await runTerrain<TerrainFile>({ mode: 'export', document, kind: 'json' }, signal), preview = await runTerrain<TerrainFile>({ mode: 'export', document, kind: 'color' }, signal);
        signal.throwIfAborted(); const project = await storeModelMedia(projectFile.blob, 'terrain.json', `${id}-project`); signal.throwIfAborted();
        const recipe: TerrainRecipe = { version: 1, kind, project, prompt: concept?.prompt || terrainPrompt(document.settings, ai.style, ai.note) };
        const base = { status: 'completed' as const, progress: 100, modelName: concept?.modelName || '地形编辑 · 本地', ...createHistoryTimeFields() };
        let item: HistoryItem;
        if (kind === 'model') {
            const file = await runTerrain<TerrainFile>({ mode: 'export', document, kind: 'glb' }, signal), media = await storeModelMedia(file.blob, 'terrain.glb', id, preview.blob); signal.throwIfAborted();
            item = { ...base, id, type: '3d', threeDFormat: 'glb', ...outputModelHistory(media), prompt: `地形模型 · ${document.settings.worldSize} 米` };
        } else {
            const image = concept || { blob: preview.blob, width: document.settings.resolution, height: document.settings.resolution }, media = await storeMatteMedia(image.blob, '地形', id, image.width, image.height);
            signal.throwIfAborted(); item = { ...base, id, type: 'image', ...outputModelHistory({ ...media, name: media.name || '地形.png', bytes: image.blob.size }), width: image.width, height: image.height, prompt: concept?.prompt || `地形俯视图 · 种子 ${document.settings.seed}` };
        }
        item = { ...item, studioTool: 'terrain-editor', terrainEditor: recipe, ...teachingTag() };
        if (alive.current && kind === 'concept') setConceptOutput(null);
        await persist(item); return item;
    };
    const save = (kind: 'preview' | 'model', send = false) => void action(send ? '正在发送到画布…' : '正在保存地形记录…', async signal => { const item = await snapshot(kind, signal); signal.throwIfAborted(); if (send) { await onSendToCanvas?.([item]); if (alive.current) setNotice('已发送到画布。'); } });
    const concept = () => void action('正在生成地形概念图…', async signal => {
        if (!doc || !config) return;
        const source = await runTerrain<TerrainFile>({ mode: 'export', document: doc, kind: 'color' }, signal);
        const output = await runTerrainConcept(await blobToDataURL(source.blob), prompt, config, ratio, resolution, ai.group, ai.savedKey, runEditImage, signal, report); signal.throwIfAborted();
        if (!output?.[0]) throw new Error('模型未返回图片，地形和上次结果已保留。');
        const image = await loadLocalImage({ url: output[0] });
        try {
            signal.throwIfAborted(); if (image.width * image.height > 4096 * 4096) throw new Error('返回图片超过 1677 万像素。');
            const context = image.getContext('2d', { willReadFrequently: true })!;
            if (!context.getImageData(0, 0, image.width, image.height).data.some((value, i) => i % 4 === 3 && value)) throw new Error('模型返回空图片，上次结果已保留。');
            const blob = await new Promise<Blob>((resolve, reject) => image.toBlob(blob => blob ? resolve(blob) : reject(new Error('图片保存失败。')), 'image/png'));
            const output = { document: doc, blob, width: image.width, height: image.height, prompt, modelName: config.modelName };
            if (alive.current) setConceptOutput(output);
            await snapshot('concept', signal, output); if (alive.current) setView('concept');
        } finally { image.width = image.height = 1; }
    });
    const importFile = (input: File) => void action('正在读取地形…', async signal => {
        if (input.size > 20 * 1024 * 1024 || !input.size) throw new Error('请选择不超过 20 MB 的地形工程或高度图。');
        let next: TerrainDocument;
        if (/\.json$/i.test(input.name)) next = unpackTerrain(await input.text());
        else {
            const { readHeightImage } = await import('./terrainImport'); next = await readHeightImage(input, settings);
        }
        signal.throwIfAborted(); if (alive.current) { replace(next); setSettings(next.settings); setView('height'); setNotice('已导入地形，可继续手绘。'); }
    });
    const restore = (item: HistoryItem) => void action('正在恢复地形工程…', async signal => {
        const full = await lookupHistoryItemByIdFromAuthority(item.id) || item, recipe = full.terrainEditor;
        if (!recipe || recipe.version !== 1) throw new Error('这条记录没有可恢复的地形工程。');
        const next = unpackTerrain(await (await modelOriginalBlob(recipe.project)).text()); signal.throwIfAborted();
        if (alive.current) { replace(next); setSettings(next.settings); setResult(full); setResultId(full.id); setView('color'); setPicker(false); setNotice('已恢复真实高度数据和手绘修改。'); }
    });
    const updateLayer = (id: string, change: Partial<NoiseLayer>) => patch({ layers: settings.layers.map(l => l.id === id ? { ...l, ...change } : l) });
    const field = (label: string, value: number, min: number, max: number, step: number, onChange: (n: number) => void) => <label className="te-field" key={label}><span>{label}</span><input aria-label={label} type="number" min={min} max={max} step={step} disabled={!!busy} value={value} onChange={event => { const n = Number(event.target.value); if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n))); }} /></label>;
    if (!host) return null;
    const disabled = !!busy, n = doc?.settings.resolution || 0;
    return createPortal(<section className={`ed-workspace te-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label="地形编辑" data-stack-revision={stackRevision}>
        <input ref={file} type="file" accept=".json,image/png,image/jpeg,image/webp" hidden onChange={event => { const input = event.target.files?.[0]; event.target.value = ''; if (input) importFile(input); }} />
        <header className="ed-header"><button className="ed-icon" aria-label="返回工具" onClick={onBack}><ArrowLeft size={18} /></button><div><h1>地形编辑</h1><p>游戏 <span>/</span> 塑造地貌，导出可用资源</p></div><button disabled={disabled} onClick={() => file.current?.click()}><Upload size={14} />导入</button><button disabled={disabled} onClick={() => setPicker(true)}><History size={14} />地形记录</button></header>
        <div className="ed-body"><main className="ed-main" onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !(event.target as HTMLElement).closest('input,textarea,select')) { event.preventDefault(); undo(event.shiftKey); } }}>
            <div className="te-stage-head"><div className="te-views">{([['color', '俯视'], ['3d', '3D'], ['height', '高度'], ['normal', '法线'], ['splat', '材质']] as const).map(([id, label]) => <button key={id} aria-pressed={view === id} disabled={!doc || disabled} onClick={() => setView(id)}>{label}</button>)}{result?.type === 'image' && result.terrainEditor?.kind === 'concept' && <button aria-pressed={view === 'concept'} onClick={() => setView('concept')}>概念图</button>}</div><div className="te-undo"><button aria-label="撤销地形修改" disabled={disabled || !past.current.length} onClick={() => undo()}><Undo2 size={15} /></button><button aria-label="重做地形修改" disabled={disabled || !future.current.length} onClick={() => undo(true)}><Redo2 size={15} /></button></div></div>
            <div className="te-stage" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const input = event.dataTransfer.files[0]; if (input && !lock.current) importFile(input); }}>
                {view === 'concept' && result ? <StudioGenerationMedia entry={studioHistoryImageEntry(result)} /> : doc ? <TerrainStage document={doc} view={view === 'concept' ? 'color' : view} brush={brush} radius={radius} strength={strength} target={target} disabled={disabled} onChange={replace} onError={message => { setView('color'); setNotice(message); }} /> : <div className="te-empty"><Mountain size={50} strokeWidth={1} /><strong>从一块地形开始</strong><p>选择地貌和种子生成，或导入高度图与工程。</p><button onClick={generate}>生成第一块地形</button></div>}
            </div>
            <div className="te-meta"><span>{doc ? `${n} × ${n}${n > 257 ? '（预览 257）' : ''} · ${(n - 1) ** 2 * 2} 三角面 · ${doc.settings.worldSize} 米` : '本地生成，无需模型'}</span><span>{view === '3d' ? '拖动旋转 · 滚轮缩放 · 右键平移' : view === 'concept' ? 'AI 概念图不会改变地形高度' : '左键绘制 · Esc 取消当前一笔 · Ctrl+Z 撤销'}</span></div>
            <div className="te-toolbar"><button disabled={disabled || !doc || !!pending} onClick={() => save('preview')}><Save size={14} />保存到记录</button><button disabled={disabled || !doc || !!pending || !onSendToCanvas} onClick={() => save('preview', true)}><ArrowUpRight size={14} />发送俯视图</button><button disabled={disabled || !doc || !!pending || !onSendToCanvas} onClick={() => save('model', true)}><Box size={14} />发送 3D 地形</button>{view === 'concept' && result && <button disabled={disabled || !!pending || !onSendToCanvas} onClick={() => void action('正在发送概念图…', async () => { await onSendToCanvas?.([result]); if (alive.current) setNotice('概念图已发送到画布。'); })}>发送概念图</button>}</div>
            {busy && <div className="te-progress"><ToolGenerationProgress label={busy} progress={progress} /><button onClick={() => abort.current?.abort()}>停止</button></div>}
            {pending && <div className="te-pending"><span>结果尚未保存，请重试后再发送。</span><button disabled={disabled} onClick={() => void action('正在重试保存…', async () => { await persist(pending); })}>重试保存</button></div>}
            {conceptOutput && !pending && <div className="te-pending"><span>概念图已生成，保存失败时可重试。关闭工具前请先保存或下载。</span><button disabled={disabled} onClick={() => void action('正在保存概念图…', async signal => { await snapshot('concept', signal, conceptOutput); if (alive.current) setView('concept'); })}>重试保存概念图</button><button disabled={disabled} onClick={() => void action('正在下载概念图…', async () => { const saved = await downloadBlobToUserFolder(conceptOutput.blob, '地形概念图.png', 'image'); if (!saved.ok) throw new Error(saved.error || '下载未完成。'); if (alive.current) setNotice(saved.hint); })}>下载概念图</button></div>}
            {notice && <p className="ed-notice" role="status">{notice}</p>}
        </main><aside className="ed-sidebar"><div className="ed-settings">
            <section><div className="ed-section-heading"><strong>生成地貌</strong><small>最多 8 个噪声层</small></div><div className="te-presets">{[['mountain', '山地'], ['island', '海岛'], ['desert', '沙丘'], ['terrace', '阶地']].map(([id, label]) => <button key={id} disabled={disabled} onClick={() => patch({ ...terrainPreset(id), seed: settings.seed, resolution: settings.resolution, worldSize: settings.worldSize, heightScale: settings.heightScale })}>{label}</button>)}</div>
                {field('种子', settings.seed, -2147483648, 2147483647, 1, value => patch({ seed: Math.round(value) }))}
                <label className="te-field"><span>采样分辨率</span><RoundedSelect isDark={isDark} aria-label="地形采样分辨率" value={settings.resolution} disabled={disabled} onValueChange={selectedValue => patch({ resolution: Number(selectedValue) })}>{TERRAIN_RESOLUTIONS.map(n => <option key={n}>{n}</option>)}</RoundedSelect></label>
                {field('范围（米）', settings.worldSize, 16, 8192, 16, value => patch({ worldSize: value }))}{field('高度（米）', settings.heightScale, 1, 4096, 1, value => patch({ heightScale: value }))}{field('水位', settings.water, 0, 1, .01, value => patch({ water: value }))}{field('雪线', settings.snow, .05, 1, .01, value => patch({ snow: value }))}
                <label className="ed-check"><input type="checkbox" checked={settings.island} disabled={disabled} onChange={event => patch({ island: event.target.checked })} />边缘沉入海面</label>
                <p className="ed-hint">参数在生成时应用。重新生成会替换手绘修改，可撤销。</p><button className="ed-primary" disabled={disabled} onClick={generate}><Mountain size={15} />{doc ? '重新生成地形' : '生成地形'}</button>
            </section>
            <details className="te-section"><summary>噪声层 <small>{settings.layers.length} 层</small></summary>{settings.layers.map((layer, index) => <div className="te-layer" key={layer.id}><div className="ed-section-heading"><label><input aria-label={`启用噪声层 ${index + 1}`} type="checkbox" checked={layer.enabled} disabled={disabled} onChange={event => updateLayer(layer.id, { enabled: event.target.checked })} /> 图层 {index + 1}</label><button className="ed-icon" aria-label={`删除噪声层 ${index + 1}`} disabled={disabled || settings.layers.length === 1} onClick={() => patch({ layers: settings.layers.filter(l => l.id !== layer.id) })}><Trash2 size={12} /></button></div><div className="te-layer-selects"><RoundedSelect isDark={isDark} aria-label={`图层 ${index + 1} 噪声`} value={layer.type} disabled={disabled} onValueChange={selectedValue => updateLayer(layer.id, { type: selectedValue as NoiseLayer['type'] })}>{Object.entries(NOISE_TYPES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</RoundedSelect><RoundedSelect isDark={isDark} aria-label={`图层 ${index + 1} 混合`} value={layer.blend} disabled={disabled} onValueChange={selectedValue => updateLayer(layer.id, { blend: selectedValue as NoiseLayer['blend'] })}>{Object.entries(BLENDS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</RoundedSelect></div>{field(`图层 ${index + 1} 频率`, layer.frequency, .1, 64, .1, frequency => updateLayer(layer.id, { frequency }))}{field(`图层 ${index + 1} 细节`, layer.octaves, 1, 7, 1, octaves => updateLayer(layer.id, { octaves: Math.round(octaves) }))}{field(`图层 ${index + 1} 强度`, layer.amplitude, 0, 1, .05, amplitude => updateLayer(layer.id, { amplitude }))}</div>)}<button disabled={disabled || settings.layers.length >= 8} onClick={() => patch({ layers: [...settings.layers, { id: crypto.randomUUID(), type: 'simplex', blend: 'add', enabled: true, frequency: 8, octaves: 3, amplitude: .15 }] })}><Plus size={13} />增加噪声层</button></details>
            <section><strong>手绘塑形</strong><div className="te-presets">{([['raise', '抬高'], ['lower', '降低'], ['smooth', '平滑'], ['flatten', '压平']] as const).map(([id, label]) => <button key={id} aria-pressed={brush === id} disabled={disabled} onClick={() => { setBrush(id); if (view === '3d' || view === 'concept') setView('color'); }}>{label}</button>)}</div>{field('笔刷半径', radius, .01, .3, .01, setRadius)}{field('笔刷力度', strength, .01, .3, .01, setStrength)}{brush === 'flatten' && field('压平高度', target, 0, 1, .01, setTarget)}<p className="ed-hint">在俯视贴图上绘制，一次按下到松开记为一笔。</p></section>
            <details className="te-section"><summary>侵蚀风化</summary>{field('雨滴数量', settings.erosion, 0, 20000, 1000, value => patch({ erosion: Math.round(value) }))}{field('热蚀次数', settings.thermal, 0, 30, 1, value => patch({ thermal: Math.round(value) }))}<button disabled={disabled || !doc || !settings.erosion && !settings.thermal} onClick={() => void action('正在侵蚀地形…', async signal => { if (!doc) return; const out = await runTerrain<{ document: TerrainDocument }>({ mode: 'erode', document: doc, rain: settings.erosion, thermal: settings.thermal }, signal, report); signal.throwIfAborted(); if (alive.current) { replace(out.document); setNotice('侵蚀已应用，可撤销。'); } })}>应用到当前地形</button><p className="ed-hint">重新生成也会应用当前侵蚀参数。</p></details>
            <details className="te-section"><summary>导出资源</summary><div className="te-export">{([['height', '16 位高度 PNG'], ['raw', '16 位 RAW'], ['normal', '法线 PNG'], ['splat', '材质权重 PNG'], ['color', '俯视 PNG'], ['glb', 'GLB 模型'], ['obj', 'OBJ 模型'], ['json', '工程 JSON'], ['zip', '完整资源 ZIP']] as const).map(([id, label]) => <button key={id} disabled={disabled || !doc} onClick={() => exportFile(id)}><Download size={12} />{label}</button>)}</div><p className="ed-hint">通用引擎素材；ZIP 内附 Unity、Unreal、Godot 和 Blender 导入说明。工程 JSON 可再次导入。</p></details>
            <details className="te-section"><summary><Sparkles size={13} /> AI 场景概念图</summary><label className="te-field"><span>画风</span><RoundedSelect isDark={isDark} aria-label="概念图画风" value={ai.style} disabled={disabled} onValueChange={selectedValue => patchAi({ style: selectedValue })}>{['风格化手绘', '写实', '像素', '低多边形'].map(style => <option key={style}>{style}</option>)}</RoundedSelect></label><textarea className="ed-textarea" rows={3} maxLength={2000} aria-label="地形场景描述" placeholder="例如：河谷村庄、松林、蜿蜒石路…" disabled={disabled} value={ai.note} onChange={event => patchAi({ note: event.target.value })} />
                <details className="ed-prompt"><summary>查看与编辑完整提示词</summary><textarea className="ed-textarea" aria-label="地形完整提示词" rows={8} maxLength={8000} disabled={disabled} value={prompt} onChange={event => patchAi({ prompt: event.target.value })} /><button disabled={disabled} onClick={() => patchAi({ prompt: '' })}>按当前地形重建提示词</button></details>
                {config ? <ChatModelDropdown scopeId="terrain-editor" value={config.id} models={models} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={modelId => patchAi({ modelId })} dropdownType="terrain-model" className="ed-model-picker" logoKind="image" showChannelBar channelKind="gen" menuPlacement="above" disabled={disabled} /> : <p className="ed-hint">在 API 接入中配置图像模型后，可按地形布局生成概念图。</p>}
                <div className="ed-field"><span>比例</span><NodeParamDropdown scopeId="terrain-editor" dropdownType="ratio" ariaLabel="概念图比例" value={ratio} options={(ratios.length ? ratios : ['1:1']).map(value => ({ value, label: value }))} onSelect={ratio => patchAi({ ratio })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={disabled} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div><div className="ed-field"><span>分辨率</span><NodeParamDropdown scopeId="terrain-editor" dropdownType="resolution" ariaLabel="概念图分辨率" value={resolution} options={(resolutions.length ? resolutions : ['2K']).map(value => ({ value, label: value }))} onSelect={resolution => patchAi({ resolution })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={disabled} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>
                {config && <PlatformGroupPicker modelId={config.id} modelConfigId={config.id} modelName={config.modelName} uiResolution={resolution} platformGroup={keyValue} onGroupChange={value => { const savedKey = savedApiKeyIdFromPlatformGroup(value); patchAi(savedKey ? { savedKey } : { savedKey: '', group: value }); }} isDark={isDark} compact plainTextButtonLabel buttonVariant="bare" persistModelSettings={false} disabled={disabled} />}
                <button className="ed-primary" disabled={disabled || !doc || !config || !!pending || !!conceptOutput} onClick={concept}><Sparkles size={14} />生成场景概念图</button><p className="ed-hint">以当前俯视图为参考，使用画布现有模型和渠道。结果是图片，高度数据保留。</p>
            </details>
        </div></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(false)} onClick={event => { if (event.target === event.currentTarget) setPicker(false); }}><header><strong>地形记录</strong><button className="ed-icon" aria-label="关闭地形记录" onClick={() => setPicker(false)}><X size={18} /></button></header>{loadingHistory && <p role="status">正在读取记录…</p>}<div className="ed-picker-grid">{records.slice(0, limit).map(item => <button key={item.id} disabled={disabled} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{item.terrainEditor?.kind === 'model' ? '3D 地形' : item.terrainEditor?.kind === 'concept' ? '场景概念图' : '地形俯视图'}</span></button>)}</div>{!loadingHistory && !records.length && <p>保存地形后，可在这里继续编辑。</p>}{records.length > limit && <button onClick={() => setLimit(n => n + 40)}>加载更多</button>}</dialog>
    </section>, host);
}
