import { lazy, Suspense, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Box, Download, FolderOpen, History, Maximize2, Square, Upload, X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { createHistoryTimeFields, getHistoryItemSortTime } from '../../utils/historySort';
import { filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { glbUrl } from '../threeD/threeDModel';
import { isThreeDInputImageNode, readThreeDInputNodeMeta } from '../threeD/threeDInputDrop';
import { goStudioCanvas } from '../../app/studioShell/studioShellStore';
import { closeThreeDOverlay, getThreeDOverlayState, makeAssetPreviewEntry, openThreeDOverlay } from '../threeD/threeDOverlayStore';
import { HD2D_BALANCED, HD2D_SLIM, hd2dProblem, hd2dSignature, modelBytes, parseHd2dDraft, parseHd2dRecipe, type Hd2dDraft, type Hd2dOptions, type ModelMedia, type ModelStats } from './hd2dOptimize';
import { historyModelMedia, modelOriginalBlob, modelPreviewUrl, outputModelHistory, runHd2d, storeModelMedia } from './hd2dOptimizeRuntime';
import type { Hd2dOutput } from './hd2dOptimize.worker';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './hd2dOptimize.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_hd2d_optimize_v1');
const loadDraft = () => { try { return parseHd2dDraft(localStorage.getItem(draftKey())); } catch { return parseHd2dDraft(null); } };
type Pending = { id: string; draft: Hd2dDraft; output: Hd2dOutput };
type PickAsset = { id: string; name: string; media: ModelMedia };
const title = (item: HistoryItem) => item.prompt || 'HD2D 模型优化';
const Hd2dEditor = lazy(() => import('./Hd2dEditor'));

export default function Hd2dOptimizeWorkspace({ host, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>; getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); const { isDark } = useStudioContentTheme();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [result, setResult] = useState<HistoryItem | null>(null), [pending, setPending] = useState<Pending | null>(null), [epoch, setEpoch] = useState(0);
    const [editorMedia, setEditorMedia] = useState<ModelMedia | null>(null), editorSaving = useRef(false);
    const [beforeThumb, setBeforeThumb] = useState(''), [afterThumb, setAfterThumb] = useState('');
    const [busy, setBusy] = useState(''), [progress, setProgress] = useState(0), [processing, setProcessing] = useState(false), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState<'input' | 'results' | null>(null), [tab, setTab] = useState<'history' | 'canvas'>('history'), [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [limit, setLimit] = useState(48), [loading, setLoading] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null), folderInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), alive = useRef(true), lock = useRef(false), unsaved = useRef(false), abort = useRef<AbortController | null>(null), owner = useRef(`hd2d-optimize-${crypto.randomUUID()}`);
    const disabled = !!busy || !!pending, options = draft.options, source = draft.source, recipe = result?.hd2dOptimize, changed = !recipe || hd2dSignature(recipe.draft) !== hd2dSignature(draft), problem = hd2dProblem(draft);
    const closeOwnedPreview = () => { if (getThreeDOverlayState().entry?.sourceNodeId.startsWith(owner.current)) closeThreeDOverlay(); };
    const change = (patch: Partial<Hd2dOptions>) => { if (!lock.current && !unsaved.current) setDraft(value => ({ ...value, options: { ...value.options, ...patch } })); };

    useEffect(() => { try { localStorage.setItem(draftKey(), JSON.stringify(draft)); } catch { setNotice('草稿保存失败，当前设置仍保留，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current || unsaved.current || editorSaving.current || editorMedia) throw new Error('请先返回模型预览，再切换存储位置。'); localStorage.setItem(draftKey(), JSON.stringify(draftRef.current)); }), [editorMedia]);
    useEffect(() => {
        alive.current = true;
        const reset = () => { setActiveDropdown(null); setDraft(loadDraft()); setResult(null); setPending(null); setEditorMedia(null); unsaved.current = false; setOlder([]); setPicker(null); setNotice(''); closeOwnedPreview(); setEpoch(n => n + 1); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        return () => { alive.current = false; abort.current?.abort(); closeOwnedPreview(); setStudioBusy('canvas', owner.current, false); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reset); };
    }, []);
    useEffect(() => { folderInput.current?.setAttribute('webkitdirectory', ''); if (!host) { setActiveDropdown(null); setPicker(null); closeOwnedPreview(); } }, [host]);
    useEffect(() => {
        if (!draft.resultId || result?.id === draft.resultId) return; let current = true;
        void lookupHistoryItemByIdFromAuthority(draft.resultId).then(item => { const parsed = parseHd2dRecipe(item?.hd2dOptimize); if (current && item && parsed) setResult({ ...item, hd2dOptimize: parsed }); }).catch(() => { if (current) setNotice('暂时无法读取上次结果，可从处理记录重试。'); });
        return () => { current = false; };
    }, [draft.resultId, epoch]);
    useEffect(() => {
        let current = true; setBeforeThumb(''); if (host && source) void modelPreviewUrl(source.model).then(url => { if (current) setBeforeThumb(url); }); return () => { current = false; };
    }, [host, source?.model.assetId, source?.model.url, epoch]);
    useEffect(() => {
        let current = true, url = ''; setAfterThumb('');
        if (host && pending) { url = URL.createObjectURL(pending.output.thumbnail); setAfterThumb(url); }
        else if (host && result) void modelPreviewUrl(historyModelMedia(result)).then(value => { if (current) setAfterThumb(value); });
        return () => { current = false; if (url) URL.revokeObjectURL(url); };
    }, [host, result, pending, epoch]);
    useEffect(() => {
        if (!picker || !host) { dialog.current?.close(); return; }
        setQuery(''); setLimit(48); dialog.current?.showModal(); let current = true; setLoading(true);
        void loadAllHistoryPages({ mediaType: '3d' }).then(page => { if (current) setOlder(page.items); }).catch(() => { if (current) setNotice('历史读取失败，请稍后重试。'); }).finally(() => { if (current) setLoading(false); });
        return () => { current = false; };
    }, [picker, host, epoch]);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems(Array.from(new Map([...older, ...history].map(item => [item.id, item])).values()))).filter(item => item.type === '3d' && item.status === 'completed').sort((a, b) => getHistoryItemSortTime(b) - getHistoryItemSortTime(a)), [history, older]);
    const sessions = records.filter(item => item.studioTool === 'hd2d-optimize' && item.hd2dOptimize && title(item).toLowerCase().includes(query.toLowerCase()));
    const assets: PickAsset[] = (tab === 'history'
        ? records.filter(item => !item.threeDFormat || /^(glb|gltf)$/i.test(item.threeDFormat)).map(item => ({ id: item.id, name: title(item), media: historyModelMedia(item) }))
        : (picker === 'input' ? getCanvasNodes() : []).filter(isThreeDInputImageNode).flatMap(node => { const meta = readThreeDInputNodeMeta(node), url = glbUrl(meta); return meta && (url || meta.source_asset_id) ? [{ id: node.id, name: node.nodeName || node.prompt || '画布模型', media: { url: url || '', assetId: meta.source_asset_id, name: '画布模型.glb', bytes: 0, thumbnailUrl: meta.src_thumbnail_url || meta.rendered_image_url } }] : []; }))
        .filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));

    const action = async (message: string, task: (signal: AbortSignal) => Promise<void>, showProgress = false) => {
        if (lock.current) return; if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后重试。'); return; }
        lock.current = true; const controller = new AbortController(); abort.current = controller; setActiveDropdown(null); setBusy(message); setProcessing(showProgress); setProgress(0); setNotice(''); setStudioBusy('canvas', owner.current, true);
        try { await task(controller.signal); } catch (error) { if (alive.current) setNotice(controller.signal.aborted ? '已停止处理，原始模型、设置和已保存结果仍保留。' : error instanceof Error ? error.message : String(error)); }
        finally { lock.current = false; abort.current = null; setStudioBusy('canvas', owner.current, false); if (alive.current) { setBusy(''); setProcessing(false); } }
    };
    const report = (n: number, label: string) => { if (alive.current) { setProgress(n * .9); setBusy(label); } };
    const importFiles = async (files: File[], signal: AbortSignal) => {
        if (!files.length) return;
        const models = files.filter(file => /\.(glb|gltf)$/i.test(file.name));
        if (models.length !== 1) throw new Error('每次请选择一个 GLB / GLTF 模型；GLTF 的 BIN 与贴图可一并选择。');
        const inputs = files.map(file => ({ name: file.webkitRelativePath || file.name, blob: file })), entry = models[0].webkitRelativePath || models[0].name;
        const output = await runHd2d({ mode: 'import', files: inputs, entry }, signal, report); signal.throwIfAborted();
        const id = crypto.randomUUID(), originals: ModelMedia[] = [];
        for (const [index, input] of inputs.entries()) { signal.throwIfAborted(); originals.push(await storeModelMedia(input.blob, input.name, `${id}-raw-${index}`)); }
        const model = await storeModelMedia(output.blob, models[0].name.replace(/\.(gltf|glb)$/i, '.glb'), `${id}-source`, output.thumbnail); signal.throwIfAborted();
        if (alive.current) { closeOwnedPreview(); setDraft(value => ({ ...value, source: { model, originals, stats: output.after }, working: undefined, resultId: undefined })); setResult(null); setPicker(null); setNotice('原始文件已单独保存，可优化或打开完整编辑器。'); }
    };
    const upload = (files: File[]) => { if (!unsaved.current) void action('正在读取模型与关联资源…', signal => importFiles(files, signal), true); };
    const pickAsset = (asset: PickAsset) => void action('正在读取原始模型…', async signal => { const blob = await modelOriginalBlob(asset.media); signal.throwIfAborted(); await importFiles([new File([blob], '素材模型.glb', { type: 'model/gltf-binary' })], signal); }, true);
    const save = async (value: Pending, signal: AbortSignal) => {
        const media = await storeModelMedia(value.output.blob, `${value.draft.source!.model.name.replace(/\.glb$/i, '')}-优化.glb`, value.id, value.output.thumbnail); signal.throwIfAborted();
        const snapshot = { ...value.draft, resultId: value.id }, item: HistoryItem = { id: value.id, type: '3d', status: 'completed', progress: 100, ...outputModelHistory(media), threeDFormat: 'glb', studioTool: 'hd2d-optimize', modelName: 'HD2D 模型优化 · 本地', prompt: `HD2D 优化 · ${snapshot.source!.model.name}`, hd2dOptimize: { version: 1, draft: snapshot, before: value.output.before, after: value.output.after, warnings: value.output.warnings }, ...teachingTag(), ...createHistoryTimeFields() };
        await persistHistoryToStorage([item], { force: true });
        if (alive.current) { setHistory(items => [item, ...items.filter(old => old.id !== item.id)]); setResult(item); setDraft(snapshot); setPending(null); unsaved.current = false; setNotice('优化模型、原始资源与参数已保存到画布模型历史。'); }
    };
    const optimize = () => void action('正在优化模型…', async signal => {
        const snapshot = structuredClone(draftRef.current), issue = hd2dProblem(snapshot); if (issue) throw new Error(issue);
        const blob = await modelOriginalBlob(snapshot.working || snapshot.source!.model); signal.throwIfAborted(); const output = await runHd2d({ mode: 'optimize', source: blob, options: snapshot.options }, signal, report); signal.throwIfAborted();
        const value = { id: crypto.randomUUID(), draft: snapshot, output }; if (alive.current) { unsaved.current = true; setPending(value); setBusy('正在保存模型…'); await save(value, signal); }
    }, true);
    const restore = (item: HistoryItem) => void action('正在恢复模型与优化设置…', async signal => { const full = await lookupHistoryItemByIdFromAuthority(item.id); signal.throwIfAborted(); const parsed = parseHd2dRecipe(full?.hd2dOptimize); if (!full || !parsed) throw new Error('处理记录不完整，请重新导入模型。'); if (alive.current) { closeOwnedPreview(); setDraft(parsed.draft); setResult({ ...full, hd2dOptimize: parsed }); setPicker(null); setNotice('已恢复原始模型、优化设置与处理结果。'); } });
    const checkpointEditor = async (blob: Blob, signal: AbortSignal) => {
        if (unsaved.current) throw new Error('上一次结果尚未写入历史，请先点击保存重试，或返回预览重试保存。');
        if (isStorageTransactionActive()) throw new Error('存储位置正在切换，请稍后重试。');
        editorSaving.current = true;
        try { const working = await storeModelMedia(blob, source?.model.name || '编辑模型.glb', `edit-${crypto.randomUUID()}`); signal.throwIfAborted(); if (!alive.current) return; const next = { ...draftRef.current, working }; localStorage.setItem(draftKey(), JSON.stringify(next)); draftRef.current = next; setDraft(next); }
        finally { editorSaving.current = false; }
    };
    const saveEditor = async (blob: Blob, signal: AbortSignal) => {
        if (unsaved.current && pending) { await save(pending, signal); return; }
        editorSaving.current = true;
        try { const snapshot = structuredClone(draftRef.current), output = await runHd2d({ mode: 'import', files: [{ name: 'model.glb', blob }], entry: 'model.glb' }, signal, () => {}); signal.throwIfAborted(); output.before = snapshot.source!.stats; const value = { id: crypto.randomUUID(), draft: snapshot, output }; unsaved.current = true; setPending(value); await save(value, signal); }
        finally { editorSaving.current = false; }
    };
    const viewModel = (media: ModelMedia, label: string) => { goStudioCanvas(); openThreeDOverlay(makeAssetPreviewEntry({ sourceNodeId: `${owner.current}-${label}`, resourceKind: 'object', sourceMeta: { asset_source: 'imported', imported_asset_kind: 'object', source_url: media.url || undefined, source_asset_id: media.assetId, source_format: 'glb', rendered_image_url: media.thumbnailUrl, display_name: media.name }, title: `${label} · ${media.name}`, canCreateStudio: false })); };
    const download = (original = false) => void action('正在读取模型原始数据…', async signal => {
        let blob: Blob, name: string;
        if (original && source) {
            if (source.originals.length === 1) { blob = await modelOriginalBlob(source.originals[0]); name = source.originals[0].name.replace(/.*[/\\]/, ''); }
            else { const { default: JSZip } = await import('jszip'), zip = new JSZip(); for (const media of source.originals) { signal.throwIfAborted(); zip.file(media.name.replace(/\\/g, '/').replace(/^(?:\.\.\/|\/)+/g, ''), await modelOriginalBlob(media)); } blob = await zip.generateAsync({ type: 'blob' }); name = 'HD2D-原始资源.zip'; }
        } else { if (!result) return; blob = await modelOriginalBlob(historyModelMedia(result)); name = `${source?.model.name.replace(/\.glb$/i, '') || 'HD2D'}-优化.glb`; }
        signal.throwIfAborted(); const saved = await downloadBlobToUserFolder(blob, name, 'image'); if (!saved.ok) throw new Error(saved.error || '模型下载未完成。'); if (alive.current) setNotice(saved.hint);
    });
    const check = (key: 'simplify' | 'walls' | 'quantize' | 'compressTextures' | 'removeReflections', label: string, hint: string) => <label className="hd-check"><input type="checkbox" checked={options[key]} disabled={disabled} onChange={event => change({ [key]: event.target.checked })} /><span><strong>{tUi(label)}</strong><small>{tUi(hint)}</small></span></label>;
    const slider = (label: string, value: number, low: number, high: number, update: (n: number) => void, suffix = '%') => <label className="hd-slider"><span>{tUi(label)}<output>{Math.round(value)}{suffix}</output></span><input type="range" min={low} max={high} value={value} disabled={disabled} onChange={event => update(Number(event.target.value))} /></label>;
    const metrics = (stats: ModelStats) => <dl className="hd-metrics"><div><dt>{tUi('体积')}</dt><dd>{modelBytes(stats.bytes)}</dd></div><div><dt>{tUi('三角形')}</dt><dd>{stats.triangles.toLocaleString()}</dd></div><div><dt>{tUi('顶点')}</dt><dd>{stats.vertices.toLocaleString()}</dd></div><div><dt>{tUi('贴图')}</dt><dd>{stats.textures} · {modelBytes(stats.textureBytes)}</dd></div></dl>;
    const after = pending?.output.after || recipe?.after, before = pending?.output.before || recipe?.before, warnings = pending?.output.warnings || recipe?.warnings || [];

    if (!host) return null;
    return createPortal(<section className={`ed-workspace im-workspace hd-workspace ${isDark ? '' : 'ed-light'}`} onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={event => { if (event.dataTransfer.files.length) { event.preventDefault(); if (!disabled && !editorMedia) upload(Array.from(event.dataTransfer.files)); } }}>
        <input ref={fileInput} type="file" hidden multiple accept=".glb,.gltf,.bin,.png,.jpg,.jpeg,.webp,.ktx2" onChange={event => { upload(Array.from(event.target.files || [])); event.target.value = ''; }} />
        <input ref={folderInput} type="file" hidden multiple onChange={event => { upload(Array.from(event.target.files || [])); event.target.value = ''; }} />
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><strong>{tUi('HD2D 模型优化')}</strong><p>{tUi('优化、建模、UV、骨骼与动画，整理游戏模型。')}</p></div>{source && <button disabled={disabled} onClick={() => setEditorMedia(draft.working || (result && !changed ? historyModelMedia(result) : source.model))}>{tUi(draft.working ? '继续编辑模型' : '打开完整编辑器')}</button>}<button disabled={disabled} onClick={() => setPicker('results')}><History size={14} />{tUi('处理记录')}</button></header>
        <div className="ed-body"><main className="ed-main hd-main">
            <div className="ed-stage-head"><strong>{tUi('模型结构预览')}</strong><small>{tUi('缩略图仅展示结构，完整材质请打开 3D 预览')}</small></div>
            <div className={`hd-comparison ${after ? 'has-output' : ''}`}>
                {!source ? <button className="hd-empty" disabled={disabled} onClick={() => fileInput.current?.click()}><Box size={44} strokeWidth={1} /><strong>{tUi('导入 HD2D 模型')}</strong><span>{tUi('GLB / GLTF · 拖入文件或从画布模型选择')}</span></button> : <article className="hd-preview"><header><strong>{tUi('原始模型')}</strong><span title={source.model.name}>{source.model.name}</span></header><button className="hd-model" disabled={disabled} aria-label={tUi('打开原始模型 3D 预览')} onClick={() => viewModel(source.model, '原始模型')}>{beforeThumb ? <img src={beforeThumb} alt={tUi('原始模型结构缩略图')} /> : <Box size={40} strokeWidth={1} />}</button>{metrics(source.stats)}<div className="hd-actions"><button disabled={disabled} onClick={() => viewModel(source.model, '原始模型')}><Maximize2 size={13} />3D {tUi('预览')}</button><button disabled={disabled} onClick={() => download(true)}><Download size={13} />{tUi('原始文件')}</button></div></article>}
                {after && <article className="hd-preview"><header><strong>{tUi(pending ? '待保存结果' : changed ? '上次处理结果' : '优化结果')}</strong><span>{before && before.bytes > 0 ? `${after.bytes < before.bytes ? '↓' : '↑'} ${Math.abs((1 - after.bytes / before.bytes) * 100).toFixed(1)}%` : ''}</span></header><button className="hd-model" disabled={disabled || !result} aria-label={tUi('打开优化模型 3D 预览')} onClick={() => result && viewModel(historyModelMedia(result), '优化结果')}>{afterThumb ? <img src={afterThumb} alt={tUi('优化模型结构缩略图')} /> : <Box size={40} strokeWidth={1} />}</button>{metrics(after)}<div className="hd-actions"><button disabled={disabled || !result} onClick={() => result && viewModel(historyModelMedia(result), '优化结果')}><Maximize2 size={13} />3D {tUi('预览')}</button><button disabled={disabled || !result} onClick={() => download()}><Download size={13} />GLB</button></div></article>}
            </div>
            {processing && <ToolGenerationProgress progress={progress} label={tUi(busy)} />}
            {after && <div className="hd-result-actions"><small>{tUi('动画')} {after.animations} · {tUi('骨骼组')} {after.skins}{changed && !pending ? ` · ${tUi('设置已更改，可重新优化')}` : ''}</small><button disabled={disabled || changed || !result || !onSendToCanvas} onClick={() => void action('正在发送优化模型到画布…', async () => { if (await onSendToCanvas?.([result!]) === false) throw new Error('发送未完成，请重试。'); if (alive.current) setNotice('优化模型已发送到画布。'); })}><ArrowUpRight size={14} />{tUi('发送到画布')}</button></div>}
            {!!warnings.length && <details className="hd-report"><summary>{tUi('处理说明')} · {warnings.length}</summary>{warnings.map((warning, index) => <p key={index}>{tUi(warning)}</p>)}</details>}
        </main><aside className="ed-sidebar"><div className="ed-settings">
            <section><strong>{tUi('模型来源')}</strong><div className="hd-source-actions"><button disabled={disabled} onClick={() => fileInput.current?.click()}><Upload size={13} />{tUi('导入文件')}</button><button disabled={disabled} onClick={() => folderInput.current?.click()} aria-label={tUi('选择 GLTF 资源文件夹')}><FolderOpen size={13} />{tUi('文件夹')}</button><button disabled={disabled} onClick={() => setPicker('input')}>{tUi('从素材选')}</button></div><p className="ed-hint">{tUi('GLTF 请连同 BIN 与贴图一起选择。处理在本地完成，原始文件单独保留。')}</p></section>
            <section><div className="ed-row"><strong>{tUi('优化方案')}</strong><div className="hd-presets"><button disabled={disabled} onClick={() => change(HD2D_BALANCED)}>{tUi('均衡')}</button><button disabled={disabled} onClick={() => change(HD2D_SLIM)}>{tUi('深度瘦身')}</button></div></div>
                {check('simplify', '整体减面', '保留边界与 UV 接缝，按误差限制收敛。')}{options.simplify && slider('目标保留面数', options.keepRatio * 100, 2, 100, value => change({ keepRatio: value / 100 }))}
                {check('walls', '墙面简化', '识别竖直面，保护屋顶与水平面交界。')}{options.walls && slider('墙面目标保留', options.wallRatio * 100, 1, 50, value => change({ wallRatio: value / 100 }))}
                {(options.simplify || options.walls) && <label className="ed-check"><input type="checkbox" disabled={disabled} checked={options.lockBorder} onChange={event => change({ lockBorder: event.target.checked })} />{tUi('锁定网格边界，减少拼接裂缝')}</label>}
                {check('quantize', '顶点量化', '16 位位置与 UV、8 位法线，减少显存占用。')}
                {check('compressTextures', '贴图压缩', '限制尺寸与编码体积，透明及数据贴图保留 PNG。')}
                {options.compressTextures && <div className="hd-texture-options"><div className="ed-field"><span>{tUi('最大边长')}</span><NodeParamDropdown scopeId="hd2d-optimize" dropdownType="texture-size" ariaLabel={tUi('最大边长')} disabled={disabled} value={String(options.textureSize)} options={[256, 512, 1024, 2048, 4096].map(size => ({ value: String(size), label: `${size} px` }))} onSelect={value => change({ textureSize: Number(value) })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div><div className="ed-field"><span>{tUi('彩色贴图编码')}</span><NodeParamDropdown scopeId="hd2d-optimize" dropdownType="texture-format" ariaLabel={tUi('彩色贴图编码')} disabled={disabled} value={options.textureFormat} options={[{ value: 'auto', label: 'JPEG / 透明 PNG' }, { value: 'png', label: 'PNG' }, { value: 'webp', label: 'WebP' }]} onSelect={value => change({ textureFormat: value as Hd2dOptions['textureFormat'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>{slider('编码质量', options.textureQuality * 100, 40, 100, value => change({ textureQuality: value / 100 }))}</div>}
                {check('removeReflections', '移除反光贴图', '去掉金属、镜面与清漆贴图，保留底色和法线。')}
            </section><p className="ed-hint">{tUi('减面与贴图压缩可能改变细节。目标比例受误差、边界与拓扑限制；蒙皮和形变网格保留拓扑。深度瘦身适合远景或低细节资产。')}</p>
        </div><footer className="ed-generate-panel"><button className="ed-primary" disabled={disabled || !!problem} onClick={optimize}><Box size={15} />{tUi('优化并保存模型')}</button>{processing && <button className="im-stop" onClick={() => abort.current?.abort()}><Square size={12} />{tUi('停止处理')}</button>}{pending && <button className="im-stop" disabled={!!busy} onClick={() => void action('正在重试保存模型…', signal => save(pending, signal), true)}>{tUi('重试保存结果')}</button>}<p className="ed-hint">{tUi(problem || '本地处理 · 使用画布现有模型历史与存储位置')}</p>{busy && !processing && <p className="ed-notice" role="status">{tUi(busy)}</p>}{notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}</footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={event => { if (event.target === event.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'results' ? 'HD2D 模型优化记录' : '选择 GLB / GLTF 模型')}</strong><button className="ed-icon" aria-label={tUi('关闭模型选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'input' && <div className="ed-segment">{(['history', 'canvas'] as const).map(value => <button key={value} aria-pressed={tab === value} onClick={() => { setTab(value); setLimit(48); }}>{tUi(value === 'history' ? '模型历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索模型')} placeholder={tUi('搜索模型名称')} value={query} onChange={event => { setQuery(event.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker === 'results' ? sessions.slice(0, limit).map(item => <button disabled={disabled} key={item.id} onClick={() => restore(item)}>{item.thumbnailUrl ? <img src={item.thumbnailUrl} loading="lazy" decoding="async" alt="" /> : <Box size={32} />}<span>{title(item)}</span></button>) : assets.slice(0, limit).map(asset => <button disabled={disabled} key={asset.id} onClick={() => pickAsset(asset)}>{asset.media.thumbnailUrl ? <img src={asset.media.thumbnailUrl} loading="lazy" decoding="async" alt="" /> : <Box size={32} />}<span>{asset.name}</span></button>)}</div>{loading ? <p className="ed-hint">{tUi('正在读取模型历史…')}</p> : !(picker === 'results' ? sessions.length : assets.length) && <p className="ed-hint">{tUi('暂无匹配记录')}</p>}{(picker === 'results' ? sessions.length : assets.length) > limit && <button onClick={() => setLimit(n => n + 48)}>{tUi('显示更多')}</button>}</dialog>
        {editorMedia && <Suspense fallback={<div className="hd-editor">正在加载模型工作台…</div>}><Hd2dEditor media={editorMedia} visible={!!host} onClose={() => setEditorMedia(null)} onCheckpoint={checkpointEditor} onSave={saveEditor} onOptimize={async (blob, options, signal) => (await runHd2d({ mode: 'optimize', source: blob, options }, signal, () => {})).blob} /></Suspense>}
    </section>, host);
}
