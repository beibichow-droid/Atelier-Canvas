import { lazy, Suspense, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Download, History, Upload, FolderOpen, Play, Pause, Undo2, Redo2, Bone, Eye, EyeOff, Plus, Trash2, Maximize2, X, Save, Square } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { LightboxHost } from '../../app/LightboxHost';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { NodeParamDropdown, type NodeDropdownActive, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { flushDiskLocalStorage } from '../../utils/cacheDirLocalStorage';
import { readLocalPreviewThumbnailAsUrl } from '../../utils/historyLocalAssetResolve';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { createHistoryTimeFields } from '../../utils/historySort';
import { filterDeletedHistoryItems, loadAllHistoryPages, lookupHistoryItemByIdFromAuthority, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { SPINE_ROLES, autoSpineRig, emptySpineProject, pivotSpinePart, putSpineKey, readSpineProject, removeSpinePart, reparentSpinePart, spineKeyAt, spinePresets, type SpinePart, type SpineProject, type SpineClip, type SpineSourceBone } from './spineLab';
import { importSpineArchive, importSpineFiles, importSpineParts, renderSpinePose, spineArchive, spineDemo } from './spineLabRuntime';
import { collectSpineDrop } from './spineLabImport';
import SpineStage from './SpineStage';
import '../eightDirections/eightDirections.css';
import './spineLab.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_spine_lab_v1');
const SpineSourceStage = lazy(() => import('./SpineSourceStage'));
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
function load() {
    try {
        const raw = localStorage.getItem(draftKey()); if (!raw) return { project: emptySpineProject(), clipId: '', time: 0, animate: false, bones: true, error: '' };
        const v = JSON.parse(raw), project = readSpineProject(v.project), clip = project.clips.find(c => c.id === v.clipId);
        return { project, clipId: clip?.id || '', time: typeof v.time === 'number' && Number.isFinite(v.time) ? Math.max(0, Math.min(clip?.duration || 0, v.time)) : 0, animate: v.animate === true, bones: v.bones !== false, error: '' };
    } catch { return { project: emptySpineProject(), clipId: '', time: 0, animate: false, bones: true, error: '草稿暂时无法读取，原始草稿仍保留；可从历史或工程包恢复。' }; }
}
export default function SpineLabWorkspace({ host, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>; getCanvasNodes: () => CanvasNode[];
    onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); const { isDark } = useStudioContentTheme();
    const [initial] = useState(load), [project, setProject] = useState(initial.project), projectRef = useRef(project); projectRef.current = project;
    const [sourceBones, setSourceBones] = useState<SpineSourceBone[]>([]);
    const [selected, setSelected] = useState(initial.project.source ? 'source-bone-0' : ''), [clipId, setClipId] = useState(initial.clipId), [time, setTime] = useState(initial.time), [animate, setAnimate] = useState(initial.animate), [playing, setPlaying] = useState(false);
    const [scrubbing, setScrubbing] = useState(false), [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null), inspectionTime = useRef(time);
    const previewing = playing || scrubbing;
    if (!previewing) inspectionTime.current = time;
    const [bones, setBones] = useState(initial.bones), [zoom, setZoom] = useState(1), [busy, setBusy] = useState(''), [progress, setProgress] = useState(0), [notice, setNotice] = useState(initial.error);
    const [undo, setUndo] = useState<SpineProject[]>([]), [redo, setRedo] = useState<SpineProject[]>([]), gesture = useRef<SpineProject | null>(null);
    const [picker, setPicker] = useState<'parts' | 'history' | null>(null), [sourceTab, setSourceTab] = useState<'history' | 'canvas'>('history'), [query, setQuery] = useState(''), [limit, setLimit] = useState(48);
    const [older, setOlder] = useState<HistoryItem[]>([]), [loading, setLoading] = useState(false), [pending, setPending] = useState<HistoryItem | null>(null);
    const [lightbox, setLightbox] = useState<string | null>(null), lightboxUrl = useRef<string | null>(null);
    const files = useRef<HTMLInputElement>(null), folderInput = useRef<HTMLInputElement>(null), archiveInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null);
    const lock = useRef(false), alive = useRef(true), edited = useRef(false), abort = useRef<AbortController | null>(null), owner = useRef(`spine-${crypto.randomUUID()}`), draftTimer = useRef<number>();
    const uiRef = useRef({ clipId, time, animate, bones }); uiRef.current = { clipId, time, animate, bones };
    const saveDraft = () => { if (edited.current) localStorage.setItem(draftKey(), JSON.stringify({ project: projectRef.current, ...uiRef.current })); };
    const update = (next: SpineProject) => { edited.current = true; projectRef.current = next; setProject(next); };
    const commit = (next: SpineProject) => { if (lock.current) return; const previous = projectRef.current; setUndo(items => [...items.slice(-29), previous]); setRedo([]); update(next); setPlaying(false); };
    const replace = (next: SpineProject) => { const previous = projectRef.current; setUndo(items => [...items.slice(-29), previous]); setRedo([]); update(next); setSelected(next.source ? 'source-bone-0' : next.parts[0]?.id || ''); setClipId((next.source && next.clips.find(c => /^(idle|stand)$/i.test(c.name)) || next.clips[0])?.id || ''); setTime(0); setAnimate(!!next.source); setPlaying(false); setZoom(1); };
    const edit = (fn: () => SpineProject) => { try { commit(fn()); } catch (error) { setNotice(errorText(error)); } };
    const releaseLightbox = () => { if (lightboxUrl.current) URL.revokeObjectURL(lightboxUrl.current); lightboxUrl.current = null; setLightbox(null); };
    useEffect(() => {
        draftTimer.current = window.setTimeout(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请导出工程包并检查存储空间。'); } }, 350);
        return () => window.clearTimeout(draftTimer.current);
    }, [project, clipId, animate, bones]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current || pending) throw new Error('请先完成 Spine 工程的处理和历史保存，再切换存储位置。'); saveDraft(); }), [pending]);
    useEffect(() => {
        alive.current = true;
        const flush = () => { try { saveDraft(); } catch { /* The visible save status already reports storage failures. */ } };
        const changed = () => { edited.current = false; const next = load(); projectRef.current = next.project; setProject(next.project); setSelected(''); setClipId(next.clipId); setTime(next.time); setAnimate(next.animate); setBones(next.bones); setPlaying(false); setUndo([]); setRedo([]); setOlder([]); setPicker(null); setPending(null); releaseLightbox(); setNotice(next.error); };
        window.addEventListener('pagehide', flush); window.addEventListener(CACHE_DIRECTORY_READY_EVENT, changed);
        return () => { flush(); alive.current = false; abort.current?.abort(); if (lightboxUrl.current) URL.revokeObjectURL(lightboxUrl.current); setStudioBusy('canvas', owner.current, false); window.removeEventListener('pagehide', flush); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, changed); };
    }, []);
    useEffect(() => { if (!host) { setPlaying(false); setScrubbing(false); setActiveDropdown(null); setPicker(null); releaseLightbox(); abort.current?.abort(); } }, [host]);
    // Recover only list thumbnails. Original images are resolved exclusively by explicit export/zoom/save actions.
    useEffect(() => {
        let current = true;
        const missing = project.parts.filter(p => !p.media.thumbnailUrl && p.media.assetId);
        if (missing.length) void Promise.all(missing.map(async p => [p.id, await readLocalPreviewThumbnailAsUrl(p.media.assetId!)] as const)).then(values => {
            if (!current) return; const urls = new Map(values);
            setProject(previous => ({ ...previous, parts: previous.parts.map(p => urls.get(p.id) ? { ...p, media: { ...p.media, thumbnailUrl: urls.get(p.id)! } } : p) }));
        }).catch(error => { if (current) setNotice(errorText(error)); });
        return () => { current = false; };
    }, [project.parts.map(p => `${p.id}:${!!p.media.thumbnailUrl}`).join('|')]);
    const clip = project.clips.find(c => c.id === clipId), part = project.parts.find(p => p.id === selected), key = spineKeyAt(clip?.tracks[selected], inspectionTime.current);
    const sourceBone = project.source ? sourceBones.find(b => b.id === selected) : undefined;
    const hasProject = !!project.source || project.parts.length > 0;
    useEffect(() => {
        if (!playing || !host || !clip) return;
        let id = 0, last = performance.now(), cursor = time;
        const tick = (now: number) => { cursor += (now - last) / 1000; last = now;
            if (cursor >= clip.duration) { if (clip.loop) cursor %= clip.duration; else { setTime(clip.duration); setPlaying(false); return; } }
            setTime(cursor); id = requestAnimationFrame(tick);
        }; id = requestAnimationFrame(tick); return () => cancelAnimationFrame(id);
    }, [playing, host, clip]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return; let current = true; setLoading(true); setQuery(''); setLimit(48);
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (current) setOlder(page.items); }).catch(error => { if (current) setNotice(errorText(error)); }).finally(() => { if (current) setLoading(false); });
        return () => { current = false; };
    }, [picker]);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()])).filter(item => item.type === 'image' && item.status === 'completed').sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history]);
    const sessions = records.filter(item => item.studioTool === 'spine-lab' && item.spineLab && (item.prompt || '').toLowerCase().includes(query.toLowerCase()));
    const assets = (sourceTab === 'canvas' ? motionCanvasAssets(picker === 'parts' ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset)).filter(asset => asset.name.toLowerCase().includes(query.toLowerCase()));
    const action = async (message: string, task: (signal: AbortSignal) => Promise<void>) => {
        if (lock.current) return;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return; }
        lock.current = true; setBusy(message); setNotice(''); setPlaying(false); setScrubbing(false); setActiveDropdown(null); setProgress(0); setStudioBusy('canvas', owner.current, true);
        const controller = new AbortController(); abort.current = controller;
        try { await task(controller.signal); } catch (error) { if (alive.current) setNotice(controller.signal.aborted ? '已停止，当前工程和上一结果已保留。' : errorText(error)); }
        finally { abort.current = null; lock.current = false; setStudioBusy('canvas', owner.current, false); if (alive.current) setBusy(''); }
    };
    const importFiles = (input: File[] | ((signal: AbortSignal) => Promise<File[]>)) => void action('正在导入 Spine 素材…', async signal => {
        const list = typeof input === 'function' ? await input(signal) : input;
        const next = await importSpineFiles(list, projectRef.current, signal); if (!alive.current || signal.aborted) return;
        const firstNew = next.parts[projectRef.current.parts.length]?.id; replace(next); setSelected(next.source ? 'source-bone-0' : firstNew || next.parts[0]?.id || ''); setPicker(null);
        if (next.source) { setPlaying(next.clips.length > 0); setNotice(`已导入 Spine ${next.source.version}：${next.source.boneCount} 根骨骼、${next.clips.length} 个原始动作。`); }
        else setNotice('部件已导入，透明边缘已收紧并保留相对位置。请核对部位后建立骨骼。');
    });
    const pick = (asset: MotionAsset) => void action('正在读取素材部件…', async signal => {
        const file = await readMotionAssetFile(asset); signal.throwIfAborted(); const next = await importSpineParts([file], projectRef.current, signal);
        if (alive.current && !signal.aborted) { replace(next); setSelected(next.parts.at(-1)!.id); setPicker(null); }
    });
    const historyMedia = async (signal: AbortSignal) => {
        const snapshot = structuredClone(projectRef.current), state = { clipId, time, animate }, blob = await renderSpinePose(snapshot, animate ? clip : undefined, time, signal);
        signal.throwIfAborted(); const id = crypto.randomUUID(), media = await storeMatteMedia(blob, `${snapshot.name}.png`, id, snapshot.width, snapshot.height);
        const item: HistoryItem = { id, type: 'image', status: 'completed', progress: 100, url: media.url, originalUrl: media.url || undefined, thumbnailUrl: media.thumbnailUrl,
            _assetId: media.assetId, _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId,
            width: snapshot.width, height: snapshot.height, prompt: `Spine 动画 · ${snapshot.name} · ${snapshot.source ? `${snapshot.source.boneCount} 根骨骼` : `${snapshot.parts.length} 个部件`}`, modelName: 'Spine 动画 · 本地', studioTool: 'spine-lab', spineLab: { project: snapshot, ...state }, ...teachingTag(), ...createHistoryTimeFields() };
        return item;
    };
    const persistRecord = async (item: HistoryItem, signal: AbortSignal) => {
        signal.throwIfAborted();
        if (!alive.current) return; setPending(item);
        await persistHistoryToStorage([item], { force: true });
        if (!alive.current) return; setHistory(items => [item, ...items.filter(old => old.id !== item.id)]); setPending(null);
    };
    const save = () => void action(pending ? '正在重试保存…' : '正在保存工程到历史…', async signal => {
        await persistRecord(pending || await historyMedia(signal), signal);
        if (alive.current) setNotice('工程、部件、骨骼和全部动作已保存到画布 SQL 历史。');
    });
    const closeProject = () => void action('正在保存并关闭工程…', async signal => {
        if (pending) await persistRecord(pending, signal);
        await persistRecord(await historyMedia(signal), signal); signal.throwIfAborted();
        window.clearTimeout(draftTimer.current);
        const previous = localStorage.getItem(draftKey()), empty = emptySpineProject();
        try {
            localStorage.setItem(draftKey(), JSON.stringify({ project: empty, clipId: '', time: 0, animate: false, bones }));
            await flushDiskLocalStorage();
        } catch (error) {
            if (previous !== null) localStorage.setItem(draftKey(), previous);
            throw error;
        }
        if (!alive.current) return;
        replace(empty); setUndo([]); setRedo([]); releaseLightbox();
        setNotice('当前工程已关闭；部件、骨骼与动作已保存在工程历史，可随时重新打开。');
    });
    const restore = (item: HistoryItem) => void action('正在恢复动画工程…', async signal => {
        const full = { ...item, ...await lookupHistoryItemByIdFromAuthority(item.id) }; signal.throwIfAborted();
        if (!full.spineLab) throw new Error('这条记录没有可恢复的动画工程。');
        const next = readSpineProject(full.spineLab.project);
        if (!alive.current) return; replace(next); setClipId(full.spineLab.clipId); setTime(Math.min(next.clips.find(c => c.id === full.spineLab!.clipId)?.duration || 0, full.spineLab.time)); setAnimate(full.spineLab.animate); setPicker(null); setNotice('已恢复原始部件、父子关系、关节与动作关键帧。');
    });
    const download = async (blob: Blob, name: string) => { const saved = await downloadBlobToUserFolder(blob, name, 'image'); if (!saved.ok) throw new Error(saved.error || '导出未完成。'); if (alive.current) setNotice(saved.hint); };
    const patchPart = (patch: Partial<SpinePart>) => { if (part) commit({ ...project, parts: project.parts.map(p => p.id === part.id ? { ...p, ...patch } : p) }); };
    const patchClip = (patch: Partial<SpineClip>) => { if (clip) commit({ ...project, clips: project.clips.map(c => c.id === clip.id ? { ...c, ...patch } : c) }); };
    const transform = (field: 'x' | 'y' | 'angle', value: number) => { if (sourceBone && animate && clip) { commit(putSpineKey(project, clip.id, selected, { ...key, [field]: value })); return; } if (!part) return; if (animate && clip) commit(putSpineKey(project, clip.id, part.id, { ...key, [field]: value })); else patchPart({ [field]: value }); };
    const undoStep = (forward = false) => {
        if (lock.current) return; const list = forward ? redo : undo, previous = list.at(-1); if (!previous) return;
        if (forward) { setUndo(items => [...items.slice(-29), project]); setRedo(list.slice(0, -1)); } else { setRedo(items => [...items.slice(-29), project]); setUndo(list.slice(0, -1)); }
        update(previous); setPlaying(false); if (previous.source ? !/^source-bone-\d+$/.test(selected) : !previous.parts.some(p => p.id === selected)) setSelected(previous.source ? 'source-bone-0' : previous.parts[0]?.id || '');
        if (!previous.clips.some(c => c.id === clipId)) { setClipId(previous.clips[0]?.id || ''); setTime(0); setAnimate(false); }
    };
    const field = (label: string, value: number, change: (n: number) => void, min = -8192, max = 8192, step = 1) => <label className="sl-field"><span>{tUi(label)}</span><input type="number" aria-label={tUi(label)} value={Math.round(value * 1000) / 1000} min={min} max={max} step={step} disabled={!!busy || previewing} onChange={e => { if (e.target.value !== '' && Number.isFinite(e.target.valueAsNumber)) change(Math.max(min, Math.min(max, e.target.valueAsNumber))); }} /></label>;
    const choice = (label: string, value: string, options: NodeParamOption[], onSelect: (value: string) => void, disabled = false, translateLabels = true) => <NodeParamDropdown scopeId="spine-lab" dropdownType={label} ariaLabel={tUi(label)} value={value} options={options} onSelect={onSelect} disabled={!!busy || disabled} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} buttonVariant="bare" className="sl-choice" menuClassName="sl-choice-menu" menuPlacement="auto" menuAlign="end" minMenuWidth={155} maxMenuHeight={320} trackAnchorAnimation={false} translateLabels={translateLabels} />;
    const startGesture = () => { gesture.current = projectRef.current; setPlaying(false); };
    const finishGesture = (cancelled: boolean) => { const before = gesture.current; gesture.current = null; if (!before) return; if (cancelled) update(before); else { setUndo(items => [...items.slice(-29), before]); setRedo([]); } };
    const keyActions = () => clip && <div className="sl-actions"><button disabled={!!busy || previewing} onClick={() => commit(putSpineKey(project, clip.id, selected, key))}><Plus size={13} />{tUi('写入关键帧')}</button><button disabled={!!busy || previewing || !clip.tracks[selected]?.some(k => Math.abs(k.time - time) < .005)} onClick={() => patchClip({ tracks: { ...clip.tracks, [selected]: clip.tracks[selected].filter(k => Math.abs(k.time - time) >= .005) } })}>{tUi('删除当前帧')}</button></div>;
    if (!host) return null;
    return createPortal(<section className="ed-workspace sl-workspace" onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !(event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]'))) { event.preventDefault(); event.stopPropagation(); undoStep(event.shiftKey); } }} data-studio-workspace="spine-lab" data-theme={isDark ? 'dark' : 'light'}>
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={19} /></button><div><h1>{tUi('Spine 动画实验室')}</h1><p>{tUi('从分层部件到骨骼动作')}<span>·</span>Spine 4.2 · JSON / SKEL</p></div>{hasProject && <button disabled={!!busy} title={tUi('保存到历史后关闭当前工程')} onClick={closeProject}><X size={14} />{tUi('关闭当前工程')}</button>}<button disabled={!!busy} onClick={() => folderInput.current?.click()}><FolderOpen size={14} />{tUi('导入文件夹')}</button><button disabled={!!busy} onClick={() => archiveInput.current?.click()}><FolderOpen size={14} />{tUi('导入工程')}</button><button disabled={!!busy} onClick={() => { setPlaying(false); setPicker('history'); }}><History size={14} />{tUi('工程历史')}</button></header>
        <input ref={files} type="file" hidden multiple accept="image/png,image/webp,image/jpeg" onChange={e => { const list = Array.from(e.target.files || []); e.target.value = ''; if (list.length) importFiles(list); }} />
        <input ref={folderInput} type="file" hidden multiple {...{ webkitdirectory: '', directory: '' }} aria-label={tUi('导入 Spine 文件夹')} onChange={e => { const list = Array.from(e.target.files || []); e.target.value = ''; if (list.length) importFiles(list); }} />
        <input ref={archiveInput} type="file" hidden accept=".zip" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void action('正在恢复工程包…', async signal => { const next = await importSpineArchive(file, signal); if (alive.current && !signal.aborted) { replace(next); setNotice(next.source ? 'Spine 工程包已恢复，原动作和骨骼调整均可继续编辑。' : '工程包已恢复，所有部件与动作均可继续编辑。'); } }); }} />
        <div className="ed-body"><main className="ed-main sl-main">
            <div className="sl-toolbar"><div className="ed-segment"><button disabled={!!busy} aria-pressed={!animate} onClick={() => { setAnimate(false); setPlaying(false); }}>{tUi('绑定姿态')}</button><button disabled={!!busy || !clip} aria-pressed={animate} onClick={() => setAnimate(true)}>{tUi('动作编辑')}</button></div><button aria-label={tUi('撤销')} title="Ctrl+Z" disabled={!!busy || !undo.length} onClick={() => undoStep()}><Undo2 size={15} /></button><button aria-label={tUi('重做')} disabled={!!busy || !redo.length} onClick={() => undoStep(true)}><Redo2 size={15} /></button><button aria-pressed={bones} title={tUi(bones ? '隐藏骨骼与选中框' : '显示骨骼与选中框')} onClick={() => { edited.current = true; setBones(value => !value); }}>{bones ? <EyeOff size={15} /> : <Eye size={15} />}{tUi(bones ? '隐藏骨骼' : '显示骨骼')}</button><label className="sl-zoom">{tUi('缩放')}<input aria-label={tUi('画布缩放')} type="range" min={.4} max={2.5} step={.1} value={zoom} onChange={e => setZoom(Number(e.target.value))} /></label><button disabled={!hasProject || !!busy} onClick={() => void action('正在读取原图…', async signal => { const blob = await renderSpinePose(project, animate ? clip : undefined, time, signal); if (!alive.current || signal.aborted) return; releaseLightbox(); const url = URL.createObjectURL(blob); lightboxUrl.current = url; setLightbox(url); })}><Maximize2 size={14} />{tUi('查看原图')}</button></div>
            <div className="sl-stage-wrap" onDragOver={e => { e.preventDefault(); e.stopPropagation(); }} onDrop={e => { e.preventDefault(); e.stopPropagation(); const data = e.dataTransfer; importFiles(signal => collectSpineDrop(data, signal)); }}>
                {project.source ? <Suspense fallback={<p className="sl-source-status">{tUi('正在载入 Spine 动画…')}</p>}><SpineSourceStage project={project} clipId={clipId} time={time} animate={animate} selected={selected} bones={bones} zoom={zoom} disabled={!!busy || playing} onBones={setSourceBones} onSelect={setSelected} onStart={startGesture} onChange={update} onFinish={finishGesture} /></Suspense> : <SpineStage project={project} clipId={clipId} time={time} animate={animate} selected={selected} bones={bones} zoom={zoom} disabled={!!busy || playing} onSelect={setSelected}
                    onStart={startGesture} onChange={update} onFinish={finishGesture} />}
                {!hasProject && <div className="sl-empty"><Bone size={38} strokeWidth={1} /><strong>{tUi('为分层角色赋予动作')}</strong><p>{tUi('拖入 Spine 文件夹（SKEL / JSON + 图集 + PNG），或添加分层部件。')}</p><div className="sl-actions"><button disabled={!!busy} onClick={() => folderInput.current?.click()}><FolderOpen size={14} />{tUi('导入文件夹')}</button><button disabled={!!busy} onClick={() => files.current?.click()}><Upload size={14} />{tUi('导入部件')}</button></div><button disabled={!!busy} onClick={() => void action('正在打开牛马预设…', async signal => { const next = autoSpineRig(await spineDemo(signal)); next.clips = spinePresets(next.parts); if (alive.current && !signal.aborted) replace(next); })}>{tUi('打开牛马预设')}</button></div>}
                {!!busy && <div className="sl-progress"><ToolGenerationProgress label={busy} progress={progress} /><button aria-label={tUi('停止当前处理')} onClick={() => abort.current?.abort()}><Square size={12} /></button></div>}
            </div>
            <div className="sl-timeline"><div className="sl-timeline-top"><button disabled={!!busy || !clip} aria-label={tUi(playing ? '暂停动画' : '播放动画')} onClick={() => { if (!clip) return; setAnimate(true); if (time >= clip.duration) setTime(0); setActiveDropdown(null); setPlaying(value => !value); }}>{playing ? <Pause size={15} /> : <Play size={15} />}</button>{choice('预览动作', clipId, project.clips.map(c => ({ value: c.id, label: c.name })), value => { setClipId(value); setTime(0); setPlaying(false); setAnimate(true); }, !project.clips.length, false)}<output>{time.toFixed(2)} / {(clip?.duration || 0).toFixed(2)} s</output><span className="sl-spacer" />{clip && <label className="ed-check"><input type="checkbox" disabled={!!busy} checked={clip.loop} onChange={e => patchClip({ loop: e.target.checked })} />{tUi('循环预览')}</label>}</div><input type="range" aria-label={tUi('动画时间轴')} disabled={!clip || !!busy} min={0} max={clip?.duration || 1} step={.01} value={time} onPointerDown={() => { setPlaying(false); setScrubbing(true); }} onPointerUp={() => setScrubbing(false)} onPointerCancel={() => setScrubbing(false)} onBlur={() => setScrubbing(false)} onChange={e => { setTime(Number(e.target.value)); setPlaying(false); setAnimate(true); }} /><div className="sl-keys">{(part || sourceBone) && clip?.tracks[selected]?.map(k => <button key={k.time} aria-label={`${tUi('关键帧')} ${k.time.toFixed(3)}s`} aria-pressed={!previewing && Math.abs(k.time - time) < .005} style={{ left: `${k.time / clip.duration * 100}%` }} onClick={() => { setTime(k.time); setPlaying(false); setAnimate(true); }} />)}</div></div>
            <p className="ed-stage-note">{tUi(project.source ? '暂停后选择骨骼，在当前时间拖动或调整旋转；修改保存为动作关键帧。' : animate ? '拖动部件或调整数值，会在当前时间写入关键帧；原始绑定姿态保留。' : '拖动部件调整位置；拖动关节点调整枢轴，图像保持原位。预览使用缩略图。')}</p>
            <div className="sl-bottom"><small>{project.source ? `${project.source.boneCount} ${tUi('骨骼')} · ${project.clips.length} ${tUi('动作')}` : `${project.parts.length} ${tUi('部件')}`} · {project.width} × {project.height}</small><span className="sl-spacer" /><button disabled={!!busy || !hasProject} onClick={() => void action('正在导出当前姿态…', async signal => download(await renderSpinePose(project, animate ? clip : undefined, time, signal), `${project.name}.png`))}><Download size={14} />PNG</button><button disabled={!!busy || !hasProject || !onSendToCanvas} onClick={() => void action('正在发送当前姿态…', async signal => { const item = await historyMedia(signal); signal.throwIfAborted(); const sent = await onSendToCanvas?.([item]); if (sent === false) throw new Error('发送未完成，请重试。'); if (alive.current) setNotice('当前姿态已发送到画布。'); })}><ArrowUpRight size={14} />{tUi('发送到画布')}</button></div>
        </main><aside className="ed-sidebar"><div className="ed-settings">
            {project.source ? <section><div className="ed-section-heading"><strong>{tUi('原始 Spine 工程')}</strong><span>{project.source.version}</span></div><p className="ed-hint">{project.name}<br />{project.source.boneCount} {tUi('骨骼')} · {project.source.slotCount} {tUi('插槽')} · {project.source.pages.length} {tUi('图集图片')}</p><p className="ed-hint">{tUi('选择骨骼可调整原动作的位置和旋转；原网格与动作保留。修改可保存到历史与工程包。')}</p><div className="sl-parts sl-source-bones">{sourceBones.map(b => <button key={b.id} data-spine-source-bone={b.id} aria-pressed={selected === b.id} disabled={!!busy} onClick={() => { setSelected(b.id); setPlaying(false); }}><Bone size={16} /><span>{b.name}<small>{sourceBones.find(parent => parent.id === b.parent)?.name || 'root'}</small></span></button>)}</div></section> : <section><div className="ed-section-heading"><strong>{tUi('分层部件')}</strong><span>{project.parts.length}/48</span></div><div className="sl-actions"><button disabled={!!busy} onClick={() => files.current?.click()}><Plus size={13} />{tUi('导入部件')}</button><button disabled={!!busy} onClick={() => { setPlaying(false); setPicker('parts'); }}>{tUi('从素材选')}</button><button disabled={!!busy || !hasProject} onClick={() => edit(() => autoSpineRig(project))}><Bone size={13} />{tUi('自动骨骼')}</button></div><div className="sl-parts">{[...project.parts].sort((a, b) => b.order - a.order).map(p => <button key={p.id} aria-pressed={p.id === selected} disabled={!!busy} onClick={() => { setSelected(p.id); setPlaying(false); }}><img src={p.media.thumbnailUrl || undefined} alt="" loading="lazy" /><span>{p.name}<small>{tUi(SPINE_ROLES.find(([r]) => r === p.role)![1])} · {p.parent ? project.parts.find(q => q.id === p.parent)?.name : 'root'}</small></span></button>)}</div><p className="ed-hint">{tUi('同画布尺寸的分层图会自动保留相对位置。自动骨骼按部位建立父子关系，绑定姿态不变。')}</p></section>}
            {sourceBone && <section><div className="ed-section-heading"><strong>{tUi('当前骨骼')}</strong><span>{sourceBone.name}</span></div><p className="ed-hint">{tUi('位移和旋转在原动作基础上调整，未修改的骨骼保持原动作。')}</p>{animate && clip ? <><div className="sl-fields">{field('关键帧 X', key.x, n => transform('x', n))}{field('关键帧 Y', key.y, n => transform('y', n))}{field('关键帧旋转', key.angle, n => transform('angle', n), -360, 360)}</div>{keyActions()}</> : <p className="ed-hint">{tUi('切换到动作编辑后，可调整骨骼关键帧。')}</p>}</section>}
            {part && <section><div className="ed-section-heading"><strong>{tUi('当前部件')}</strong><button className="ed-icon" aria-label={tUi('删除当前部件')} disabled={!!busy} onClick={() => edit(() => { const next = removeSpinePart(project, part.id); setSelected(next.parts[0]?.id || ''); return next; })}><Trash2 size={14} /></button></div><label className="sl-field"><span>{tUi('名称')}</span><input aria-label={tUi('部件名称')} disabled={!!busy} value={part.name} maxLength={80} onChange={e => patchPart({ name: e.target.value })} /></label><label className="sl-field"><span>{tUi('部位')}</span>{choice('部件部位', part.role, SPINE_ROLES.map(([id, label]) => ({ value: id, label })), value => patchPart({ role: value as SpinePart['role'] }))}</label><label className="sl-field"><span>{tUi('父骨骼')}</span>{choice('父骨骼', part.parent || '', [{ value: '', label: 'root' }, ...project.parts.filter(p => p.id !== part.id).map(p => ({ value: p.id, label: p.name }))], value => edit(() => reparentSpinePart(project, part.id, value || null)), animate, false)}</label><div className="sl-fields">{field(animate ? '关键帧 X' : '位置 X', animate ? key.x : part.x, n => transform('x', n))}{field(animate ? '关键帧 Y' : '位置 Y', animate ? key.y : part.y, n => transform('y', n))}{field(animate ? '关键帧旋转' : '旋转角度', animate ? key.angle : part.angle, n => transform('angle', n), -360, 360)}{!animate && field('缩放 %', part.scale * 100, n => patchPart({ scale: n / 100 }), 5, 800)}</div>{!animate && <><div className="sl-fields">{field('枢轴 X', part.pivotX, n => edit(() => pivotSpinePart(project, part.id, n, part.pivotY)))}{field('枢轴 Y', part.pivotY, n => edit(() => pivotSpinePart(project, part.id, part.pivotX, n)))}</div>{field('图层顺序', part.order, n => patchPart({ order: n }), -1000, 1000)}<label className="ed-check"><input type="checkbox" disabled={!!busy} checked={part.visible} onChange={e => patchPart({ visible: e.target.checked })} />{tUi('显示部件')}</label></>}{animate && clip && keyActions()}</section>}
            <section><div className="ed-section-heading"><strong>{tUi(project.source ? '原始动作' : '动作与导出范围')}</strong>{!project.source && <button disabled={!!busy || !hasProject} onClick={() => { const presets = spinePresets(project.parts).filter(c => !project.clips.some(old => old.id === c.id)); if (!presets.length) { setNotice('五个预设均已存在，现有关键帧已保留。'); return; } commit({ ...project, clips: [...project.clips, ...presets] }); if (!clip) setClipId(presets[0].id); }}>{tUi('添加动作预设')}</button>}</div><div className="sl-clips">{project.clips.map(c => <div key={c.id}>{!project.source && <input type="checkbox" aria-label={`${tUi('导出动作')} ${c.name}`} checked={c.enabled} disabled={!!busy} onChange={e => commit({ ...project, clips: project.clips.map(old => old.id === c.id ? { ...old, enabled: e.target.checked } : old) })} />}<button aria-pressed={clipId === c.id} disabled={!!busy} onClick={() => { setClipId(c.id); setTime(0); setAnimate(true); setPlaying(false); }}>{c.name}<small>{project.source ? Math.round(c.duration * 100) / 100 : c.duration}s</small></button></div>)}</div><p className="ed-hint">{tUi(project.source ? 'ZIP 包含原始骨骼、图集与编辑记录；在本工具重新导入可继续编辑。' : '勾选的动作写入 Spine JSON；工程包与历史保留全部动作，可继续编辑。')}</p></section>
            <details><summary>{tUi('工程设置')}</summary><label className="sl-field"><span>{tUi('工程名称')}</span><input aria-label={tUi('工程名称')} value={project.name} maxLength={80} disabled={!!busy} onChange={e => commit({ ...project, name: e.target.value })} /></label><div className="sl-fields">{field('舞台宽度', project.width, n => commit({ ...project, width: Math.round(n) }), 32, 4096)}{field('舞台高度', project.height, n => commit({ ...project, height: Math.round(n) }), 32, 4096)}</div>{clip && !project.source && <p className="ed-hint">{tUi('动画采用线性关键帧；调整动作时在时间轴上选择时刻，再编辑部件。')}</p>}</details>
        </div><footer className="ed-generate-panel"><div className="sl-actions"><button disabled={!!busy || !hasProject} onClick={save}><Save size={14} />{tUi(pending ? '重试保存历史' : '保存到历史')}</button><button className="ed-primary" disabled={!!busy || !hasProject} onClick={() => void action('正在打包 Spine 工程…', async signal => download(await spineArchive(project, signal, value => { if (alive.current) setProgress(value); }), `${project.name || 'character'}-spine.zip`))}><Download size={14} />{tUi('导出 Spine')}</button></div><p className="ed-hint">{tUi(project.source ? '无需 Key。原骨骼文件保留，调整保存在工程包编辑记录中。' : '本地骨骼动画，无需 Key。ZIP 含 JSON、图集、原始部件及可编辑工程。')}</p>{notice && <p className="ed-notice" role="status">{tUi(notice)}</p>}</footer></aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(null)} onClick={e => { if (e.target === e.currentTarget) setPicker(null); }}><header><strong>{tUi(picker === 'history' ? 'Spine 工程历史' : '选择部件素材')}</strong><button className="ed-icon" aria-label={tUi('关闭素材选择')} onClick={() => setPicker(null)}><X size={18} /></button></header>{picker === 'parts' && <div className="ed-segment">{(['history', 'canvas'] as const).map(tab => <button key={tab} aria-pressed={sourceTab === tab} onClick={() => setSourceTab(tab)}>{tUi(tab === 'history' ? '图片历史' : '当前画布')}</button>)}</div>}<input className="ed-search" aria-label={tUi('搜索部件或工程')} placeholder={tUi('搜索名称')} value={query} onChange={e => { setQuery(e.target.value); setLimit(48); }} /><div className="ed-picker-grid">{picker === 'history' ? sessions.slice(0, limit).map(item => <button key={item.id} disabled={!!busy || !!pending} onClick={() => restore(item)}><StudioGenerationMedia thumbnailOnly entry={studioHistoryImageEntry(item)} /><span>{item.prompt}</span></button>) : assets.slice(0, limit).map(asset => <button key={asset.id} disabled={!!busy} onClick={() => pick(asset)}><StudioGenerationMedia thumbnailOnly entry={asset.history ? studioHistoryImageEntry(asset.history) : { id: asset.id, createdAt: 0, content: asset.node?.content || '', originalUrl: asset.node?.content || '', assetId: asset.assetId, thumbnailUrl: asset.node?.thumbnailUrl || '', generatedImages: [], mediaType: 'image' }} /><span>{asset.name}</span></button>)}</div>{loading ? <p>{tUi('正在读取历史…')}</p> : !(picker === 'history' ? sessions.length : assets.length) && <p>{tUi('暂无匹配记录')}</p>}{(picker === 'history' ? sessions.length : assets.length) > limit && <button onClick={() => setLimit(n => n + 48)}>{tUi('显示更多')}</button>}</dialog>
        {lightbox && createPortal(<LightboxHost item={{ url: lightbox, type: 'image', title: project.name }} quickOpen showPromptCopy={false} onClose={releaseLightbox} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </section>, host);
}
