import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Download, History, ImagePlus, Loader2, Redo2, Scan, Trash2, Undo2, Upload, X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { apiConfigManager } from '../../config';
import { getResolutionsForModel } from '../../config/api.constants';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from '../../app/studioShell/studioMotionAssets';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { withToolVisionChatModels } from '../../utils/toolVisionModels';
import { PLATFORM_GROUP_AUTO, shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { createHistoryTimeFields } from '../../utils/historySort';
import { ensureHistorySqliteMigrated, filterDeletedHistoryItems, loadAllHistoryPages, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { scheduleHistoryThumbnailSave } from '../../utils/scheduleHistoryThumbnailSave';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { generateNodeDownloadFileName } from '../../utils/downloadFileName';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { LOCAL_EDIT_DRAFT_KEY, LOCAL_EDIT_MAX_MARKS, LOCAL_EDIT_MODES, chooseLocalCandidate, localEditProblem, newLocalMark, parseLocalDraft, type LocalEditProject, type LocalMark, type LocalMedia } from './localEdit';
import { loadLocalImage, localImageBlob, localMediaUrl, recognizeLocalMarks, runLocalEdit, saveLocalMedia } from './localEditRuntime';
import { LocalEditStage, useLocalMediaUrl } from './LocalEditStage';
import { LocalMaterialEditor } from './LocalMaterialEditor';
import './localEdit.css';

type Picker = { kind: 'source' | 'replacement' | 'texture' | 'results'; markId?: string };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
function MediaThumb({ media }: { media?: LocalMedia }) {
    const { url } = useLocalMediaUrl(media);
    return url ? <img src={url} alt={media?.name || ''} /> : <ImagePlus size={20} />;
}

export default function LocalEditWorkspace({ host, runEditImage, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; runEditImage: EditImageRunner; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => unknown;
}) {
    useUiLanguage();
    const [project, setProject] = useState<LocalEditProject | null>(() => parseLocalDraft(localStorage.getItem(teachingDraftKey(LOCAL_EDIT_DRAFT_KEY))));
    const [selected, setSelected] = useState(() => project?.marks[0]?.id || '');
    const [busy, setBusy] = useState(''), [notice, setNotice] = useState(''), [progress, setProgress] = useState(0);
    const [result, setResult] = useState<HistoryItem | null>(null), [showResult, setShowResult] = useState(false);
    const [generating, setGenerating] = useState(false), [closedProject, setClosedProject] = useState<LocalEditProject | null>(null);
    const [picker, setPicker] = useState<Picker | null>(null), [pickerTab, setPickerTab] = useState<'history' | 'canvas'>('history');
    const [older, setOlder] = useState<HistoryItem[]>([]), [loadingHistory, setLoadingHistory] = useState(false), [query, setQuery] = useState('');
    const [revision, setRevision] = useState(0), [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [past, setPast] = useState<LocalMark[][]>([]), [future, setFuture] = useState<LocalMark[][]>([]);
    const fileInput = useRef<HTMLInputElement>(null), fileTarget = useRef<Picker>({ kind: 'source' }), dialog = useRef<HTMLDialogElement>(null);
    const lock = useRef(false), alive = useRef(true), abort = useRef<AbortController | null>(null), projectRef = useRef(project); projectRef.current = project;
    const owner = useRef(`local-edit-${crypto.randomUUID()}`);
    const { isDark } = useStudioContentTheme();
    useOpenRouterSendPlatform();
    useEffect(() => {
        const refresh = () => setRevision(n => n + 1), unsubscribe = apiConfigManager.subscribe(refresh);
        return () => { unsubscribe(); };
    }, []);
    useEffect(() => { alive.current = true; return () => { alive.current = false; abort.current?.abort(); setStudioBusy('canvas', owner.current, false); }; }, []);
    const saveDraft = () => {
        const current = projectRef.current;
        if (current) localStorage.setItem(teachingDraftKey(LOCAL_EDIT_DRAFT_KEY), JSON.stringify(current));
        else localStorage.removeItem(teachingDraftKey(LOCAL_EDIT_DRAFT_KEY));
    };
    useEffect(() => { try { saveDraft(); } catch { setNotice('草稿保存失败，请保留当前窗口并检查存储空间。'); } }, [project]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current) throw new Error('局部修改正在处理，请完成后再切换存储位置。'); saveDraft(); }), []);
    useEffect(() => { if (!host) { setPicker(null); setActiveDropdown(null); } }, [host]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return;
        let active = true; setLoadingHistory(true); setQuery('');
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (active) setOlder(page.items); })
            .catch(e => { if (active) setNotice(errorText(e)); }).finally(() => { if (active) setLoadingHistory(false); });
        return () => { active = false; };
    }, [picker]);
    const images = useMemo(() => buildEditImageConfigList(apiConfigManager.getConfigsByType('Image')).filter(c => c.enabled !== false), [revision]);
    const chats = useMemo(() => withToolVisionChatModels(
        apiConfigManager.getConfigsByType('Chat').filter(c => c.enabled !== false),
        [project?.chatModelId],
        { requireImages: true },
    ), [revision, project?.chatModelId]);
    const imageModel = images.find(c => c.id === project?.imageModelId), chatModel = chats.find(c => c.id === project?.chatModelId);
    const resolutions = imageModel?.resolutions?.length ? imageModel.resolutions : getResolutionsForModel(project?.imageModelId || '');
    const mark = project?.marks.find(m => m.id === selected);
    const records = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()]))
        .filter(item => item.type === 'image' && item.status === 'completed'), [older, history]);
    const assets = useMemo(() => pickerTab === 'canvas' ? motionCanvasAssets(picker ? getCanvasNodes() : [], 'image') : records.map(motionHistoryAsset), [pickerTab, picker, getCanvasNodes, records]);
    const displayedAssets = assets.filter(a => a.name.toLowerCase().includes(query.toLowerCase())).slice(0, 100);
    const sessions = records.filter(item => item.studioTool === 'local-edit' && item.localEditProject).slice(0, 60);
    const begin = (operation: string) => {
        if (lock.current) return false;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return false; }
        lock.current = true; setBusy(operation); setNotice(''); setActiveDropdown(null); setStudioBusy('canvas', owner.current, true); return true;
    };
    const end = () => { lock.current = false; abort.current = null; setStudioBusy('canvas', owner.current, false); if (alive.current) setBusy(''); };
    const patch = (value: Partial<LocalEditProject>) => { if (!lock.current) setProject(p => p ? { ...p, ...value } : p); };
    const changeMarks = (marks: LocalMark[]) => {
        if (!project || lock.current) return;
        setPast(p => [...p.slice(-29), project.marks]); setFuture([]); setProject({ ...project, marks }); setShowResult(false);
    };
    const changeMark = (id: string, value: Partial<LocalMark>) => { if (project) changeMarks(project.marks.map(m => m.id === id ? { ...m, ...value } : m)); };
    const removeMark = () => { if (project && mark) { changeMarks(project.marks.filter(m => m.id !== selected)); setSelected(project.marks.find(m => m.id !== selected)?.id || ''); } };
    const undo = () => {
        if (!project || lock.current || !past.length) return;
        setFuture(f => [project.marks, ...f].slice(0, 30)); const marks = past[past.length - 1]; setPast(p => p.slice(0, -1));
        setProject({ ...project, marks }); setSelected(marks[0]?.id || ''); setShowResult(false);
    };
    const redo = () => {
        if (!project || lock.current || !future.length) return;
        setPast(p => [...p, project.marks]); const marks = future[0]; setFuture(f => f.slice(1)); setProject({ ...project, marks }); setSelected(marks[0]?.id || ''); setShowResult(false);
    };
    const closeSource = () => {
        if (lock.current || !project) return;
        setClosedProject(project); projectRef.current = null; setProject(null); setSelected('');
        setPast([]); setFuture([]); setResult(null); setShowResult(false); setPicker(null); setActiveDropdown(null);
        setNotice('已关闭编辑底图，素材与历史仍保留。');
    };
    const importFile = async (file: File, target: Picker) => {
        if (!begin('正在保存图片…')) return;
        try {
            if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('请使用 PNG、JPG 或 WebP 图片。');
            const url = URL.createObjectURL(file); let canvas: HTMLCanvasElement;
            try { canvas = await loadLocalImage({ url }); } finally { URL.revokeObjectURL(url); }
            const id = crypto.randomUUID(), name = file.name.replace(/\.[^.]+$/, '');
            const media = await saveLocalMedia(canvas, name, id);
            if (!alive.current) return;
            if (target.kind === 'source') {
                const old = projectRef.current;
                const next: LocalEditProject = { version: 1, id, name, source: media, width: canvas.width, height: canvas.height, marks: [],
                    imageModelId: old?.imageModelId || images[0]?.id || '', chatModelId: old?.chatModelId || chats[0]?.id || '',
                    imageGroup: old?.imageGroup || PLATFORM_GROUP_AUTO, chatGroup: old?.chatGroup || PLATFORM_GROUP_AUTO, resolution: old?.resolution || '2K' };
                setProject(next); setClosedProject(null); setSelected(''); setPast([]); setFuture([]); setResult(null); setShowResult(false);
            } else {
                const current = projectRef.current;
                if (current) {
                    setPast(p => [...p.slice(-29), current.marks]); setFuture([]); setShowResult(false);
                    setProject({ ...current, marks: current.marks.map(m => m.id === target.markId ? { ...m, [target.kind]: media } : m) });
                }
            }
            setPicker(null);
        } catch (e) { if (alive.current) setNotice(errorText(e)); } finally { end(); }
    };
    const upload = (target: Picker) => { fileTarget.current = target; fileInput.current?.click(); };
    const pickAsset = async (asset: MotionAsset) => {
        if (!picker || lock.current) return;
        const target = picker;
        if (!begin('正在读取原始图片…')) return;
        let file: File;
        try { file = await readMotionAssetFile(asset); } catch (e) { if (alive.current) setNotice(errorText(e)); end(); return; }
        end(); if (alive.current) await importFile(file, target);
    };
    const recognize = async () => {
        if (!project || !chatModel || !project.marks.length || !begin('正在识别标记目标…')) return;
        const snapshot = structuredClone(project), controller = new AbortController(); abort.current = controller;
        try {
            const marks = await recognizeLocalMarks(snapshot, chatModel, controller.signal);
            if (!alive.current || controller.signal.aborted) return;
            setPast(p => [...p.slice(-29), snapshot.marks]); setFuture([]); setProject({ ...snapshot, marks });
            const failed = marks.filter(m => m.status === 'failed').length;
            setNotice(failed ? `${failed} 个标记未识别，可重试或手动填写目标。` : '识别完成，请确认目标范围和修改方式。');
        } catch (e) { if (alive.current) setNotice(controller.signal.aborted ? '已停止识别，编辑内容已保留。' : errorText(e)); } finally { end(); }
    };
    const generate = async () => {
        if (!project || !imageModel) return;
        const problem = localEditProblem(project); if (problem) { setNotice(problem); return; }
        if (!begin('正在准备局部修改…')) return;
        setGenerating(true); setShowResult(false);
        const snapshot = structuredClone(project), config = { ...imageModel }, started = Date.now(), id = crypto.randomUUID(); setProgress(0);
        const pending: HistoryItem = { id, type: 'image', url: '', prompt: `局部修改 · ${snapshot.name}`, modelName: config.modelName,
            studioTool: 'local-edit', sourceNodeId: snapshot.id, status: 'generating', progress: 0, ...teachingTag(), ...createHistoryTimeFields(started) };
        setHistory(h => [pending, ...h]);
        try {
            await ensureHistorySqliteMigrated();
            const generated = await runLocalEdit(snapshot, config, runEditImage, value => {
                if (!alive.current) return;
                const progress = Math.max(0, Math.min(99, Math.round(value))); setBusy('正在生成局部修改…'); setProgress(progress);
                setHistory(h => h.map(item => item.id === id ? { ...item, progress } : item));
            });
            if (!alive.current) return;
            setBusy('正在保存修改结果…');
            const output = await loadLocalImage({ url: generated.url });
            const media = await saveLocalMedia(output, `局部修改-${snapshot.name}`, id);
            const url = await localMediaUrl(media);
            const completed: HistoryItem = { ...pending, status: 'completed', progress: 100, url, originalUrl: media.url || undefined,
                _assetId: media.assetId, ...(media.assetId ? {} : { _ossRemoteUrl: media.url, _globalOssUrlOnly: true, ossUploaded: true }),
                width: output.width, height: output.height, prompt: generated.prompt, durationMs: Date.now() - started, localEditProject: snapshot,
                apiConfig: { modelId: config.id, baseUrl: apiConfigManager.getResolvedModelBaseUrl(config.id), apiKey: '' } };
            await persistHistoryToStorage([completed], { force: true });
            setHistory(h => h.map(item => item.id === id ? completed : item)); scheduleHistoryThumbnailSave(id, url, setHistory);
            if (alive.current) { setResult(completed); setShowResult(true); setNotice('修改完成，已保存到生成历史。'); }
        } catch (e) {
            const message = errorText(e); setHistory(h => h.map(item => item.id === id ? { ...item, status: 'failed', errorMsg: message } : item));
            if (alive.current) setNotice(message);
        } finally { if (alive.current) setGenerating(false); end(); }
    };
    const exportResult = async () => {
        if (!result || !begin('正在导出…')) return;
        try {
            const file = await readMotionAssetFile(motionHistoryAsset(result)), url = URL.createObjectURL(file);
            let blob: Blob; try { blob = await localImageBlob(await loadLocalImage({ url })); } finally { URL.revokeObjectURL(url); }
            const filename = await generateNodeDownloadFileName({ nodeName: `局部修改-${result.localEditProject?.name || '图片'}`, content: '', settings: {} }, 0, undefined, 'png');
            const saved = await downloadBlobToUserFolder(blob, filename, 'image'); setNotice(saved.ok ? '已导出到下载目录。' : '导出未完成，请重试。');
        } catch (e) { setNotice(errorText(e)); } finally { end(); }
    };
    const sendResult = async () => {
        if (!result || !onSendToCanvas || !begin('正在发送到画布…')) return;
        try { await onSendToCanvas([result]); setNotice('已发送到画布。'); } catch (e) { setNotice(errorText(e)); } finally { end(); }
    };
    const restore = (item: HistoryItem) => {
        if (lock.current) return;
        const value = parseLocalDraft(JSON.stringify(item.localEditProject));
        if (!value) { setNotice('这条记录没有可恢复的编辑草稿。'); return; }
        setProject(value); setClosedProject(null); setSelected(value.marks[0]?.id || ''); setResult(item); setShowResult(false); setPast([]); setFuture([]); setPicker(null);
    };
    const currentMedia: LocalMedia | undefined = showResult && result ? { url: result.originalUrl || result._ossRemoteUrl || result.url, assetId: result._assetId } : project?.source;
    const problem = project ? localEditProblem(project) : '请先添加原图';
    if (!host) return null;
    return createPortal(<div className="le-workspace">
        <input hidden ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importFile(file, fileTarget.current); }} />
        <header className="le-header"><button className="le-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><strong>{tUi('局部修改')}</strong><span className="le-subtitle">{project?.name || tUi('让每一次修改，都有明确的目标')}</span>
            <div className="le-spacer" /><div className="le-view-tabs"><button aria-pressed={!showResult} onClick={() => setShowResult(false)}>{tUi('原图与标记')}</button><button aria-pressed={showResult} disabled={!result || generating} onClick={() => setShowResult(true)}>{tUi('修改结果')}</button></div>
            <button className="le-icon" aria-label={tUi('撤销')} title={tUi('撤销')} disabled={!!busy || !past.length} onClick={undo}><Undo2 size={16} /></button><button className="le-icon" aria-label={tUi('重做')} title={tUi('重做')} disabled={!!busy || !future.length} onClick={redo}><Redo2 size={16} /></button>
            <button className="le-icon" aria-label={tUi('局部修改历史')} title={tUi('局部修改历史')} disabled={!!busy} onClick={() => setPicker({ kind: 'results' })}><History size={17} /></button>
            <button aria-label={tUi('导出')} title={tUi('导出')} disabled={!!busy || !result} onClick={() => void exportResult()}><Download size={15} /><span className="le-action-label">{tUi('导出')}</span></button>
            {onSendToCanvas && <button aria-label={tUi('发送到画布')} title={tUi('发送到画布')} disabled={!!busy || !result} onClick={() => void sendResult()}><ArrowUpRight size={15} /><span className="le-action-label">{tUi('发送到画布')}</span></button>}
        </header>
        <div className="le-body"><LocalEditStage media={currentMedia} marks={showResult ? [] : project?.marks || []} selected={selected} disabled={!!busy} canAdd={!showResult}
            generation={generating ? { label: busy, progress } : undefined}
            onSelect={setSelected} onAdd={point => { if (!project) return; if (project.marks.length >= LOCAL_EDIT_MAX_MARKS) { setNotice('最多添加 8 个目标。'); return; } const next = newLocalMark(point, project.marks); changeMarks([...project.marks, next]); setSelected(next.id); }}
            onChange={changeMark} onDelete={removeMark} onUndo={undo} onRedo={redo} onUpload={() => upload({ kind: 'source' })} onImport={file => void importFile(file, { kind: 'source' })} />
            <aside className="le-sidebar"><div className="le-panel-scroll">
                <div className="le-section-head"><span>{tUi('编辑底图')}</span><button className="le-icon" aria-label={tUi('上传原图')} disabled={!!busy} onClick={() => upload({ kind: 'source' })}><Upload size={15} /></button></div>
                <div className="le-source-card"><button className="le-source" aria-label={tUi('选择编辑底图')} disabled={!!busy} onClick={() => setPicker({ kind: 'source' })}><span className="le-thumb"><MediaThumb media={project?.source} /></span><span><strong>{project?.name || tUi('添加图片')}</strong><small>{project ? `${project.width} × ${project.height}` : tUi('从历史或画布选择')}</small></span><ImagePlus size={16} /></button>
                    {project && <button className="le-source-close le-icon" aria-label={tUi('关闭编辑底图')} title={tUi('关闭当前图片')} disabled={!!busy} onClick={closeSource}><X size={14} /></button>}</div>
                <div className="le-section-head"><span>{tUi('编辑标记')}<small>{project?.marks.length || 0} / {LOCAL_EDIT_MAX_MARKS}</small></span>
                    <button disabled={!!busy || !project?.marks.length || !chatModel} onClick={() => void recognize()}><Scan size={14} />{tUi('开始识别')}</button></div>
                <div className="le-model-row"><ChatModelDropdown scopeId="local-edit" dropdownType="vision" value={project?.chatModelId || ''} models={chats} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={chatModelId => patch({ chatModelId })} disabled={!!busy || !project} showChannelBar channelKind="chat" logoKind="chat" buttonVariant="transparent" buttonTitle={tUi('看图模型')} />
                    {chatModel && shouldShowGatewayKeyPicker(chatModel, apiConfigManager.getGlobalBaseUrl()) && <PlatformGroupPicker platformGroup={project!.chatGroup} modelId={chatModel.id} modelConfigId={chatModel.id} modelName={chatModel.modelName} isDark={isDark} compact buttonVariant="bare" menuPlacement="auto" disabled={!!busy} showModelKeyOption persistModelSettings={false} onGroupChange={chatGroup => patch({ chatGroup })} />}</div>
                <p className="le-hint">{tUi('点击画面添加标记，识别或填写要编辑的对象。')}</p>
                {!!project?.marks.length && <div className="le-mark-list">{project.marks.map(m => <button key={m.id} aria-pressed={selected === m.id} onClick={() => { setSelected(m.id); setShowResult(false); }}><span>{m.id}</span><strong>{m.name || tUi('待识别目标')}</strong><small>{tUi(LOCAL_EDIT_MODES.find(mode => mode.value === m.mode)!.label)}</small></button>)}</div>}
                {mark && <section className="le-target-editor" aria-label={tUi('目标修改设置')}>
                    <div className="le-section-head"><span>{tUi('编辑对象')} {mark.id}</span><button className="le-icon" aria-label={tUi('删除当前标记')} title={tUi('删除当前标记')} disabled={!!busy} onClick={removeMark}><Trash2 size={14} /></button></div>
                    {!!mark.candidates.length && <NodeParamDropdown scopeId="local-edit" dropdownType="candidate" value={mark.candidateId} options={mark.candidates.map(c => ({ value: c.id, label: `${c.objectName} · ${tUi(c.level === 'whole' ? '整体' : c.level === 'part' ? '部位' : '背景')}` }))} translateLabels={false} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={id => { const candidate = mark.candidates.find(c => c.id === id); if (candidate) changeMark(mark.id, chooseLocalCandidate(mark, candidate)); }} disabled={!!busy} ariaLabel={tUi('识别候选')} menuPlacement="auto" />}
                    {!mark.candidates.length && <input className="le-input" aria-label={tUi('对象名称')} placeholder={tUi('要编辑的对象，如人物、服装、商品或图案')} value={mark.name} disabled={!!busy} onChange={e => changeMark(mark.id, { name: e.target.value })} maxLength={80} />}
                    <details className="le-target-details"><summary>{tUi('对象说明')}</summary>
                        {!!mark.candidates.length && <input className="le-input" aria-label={tUi('对象名称')} value={mark.name} disabled={!!busy} onChange={e => changeMark(mark.id, { name: e.target.value })} maxLength={80} />}
                        <textarea className="le-input le-description" aria-label={tUi('目标位置与说明')} placeholder={tUi('补充位置、外观或范围（可选）')} value={mark.description} disabled={!!busy} onChange={e => changeMark(mark.id, { description: e.target.value })} maxLength={600} />
                    </details>
                    {mark.status === 'failed' && <p className="le-error">{tUi('此标记未识别成功，可手动填写或重新识别。')}</p>}
                    <NodeParamDropdown scopeId="local-edit" dropdownType="mode" value={mark.mode} options={LOCAL_EDIT_MODES} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={mode => changeMark(mark.id, { mode: mode as LocalMark['mode'] })} disabled={!!busy} ariaLabel={tUi('修改方式')} menuPlacement="auto" />
                    {mark.mode === 'material' && <LocalMaterialEditor key={mark.id} mark={mark} disabled={!!busy} onChange={value => changeMark(mark.id, value)} onPickTexture={() => setPicker({ kind: 'texture', markId: mark.id })} />}
                    {mark.mode === 'replaceImage' && <div className="le-replacement"><button disabled={!!busy} onClick={() => setPicker({ kind: 'replacement', markId: mark.id })}><MediaThumb media={mark.replacement} /><span>{mark.replacement?.name || tUi('添加替换图')}</span></button>{mark.replacement && <button className="le-icon" aria-label={tUi('移除替换图')} disabled={!!busy} onClick={() => changeMark(mark.id, { replacement: undefined })}><X size={14} /></button>}</div>}
                    {mark.mode === 'textEdit' && <textarea className="le-input le-edit-text" aria-label={tUi('修改描述')} placeholder={tUi('描述要修改成什么，其他区域将保持不变')} value={mark.text} disabled={!!busy} maxLength={2000} onChange={e => changeMark(mark.id, { text: e.target.value })} />}
                    {mark.mode === 'remove' && <p className="le-mode-note">{tUi('移除这个目标，并用周围环境自然补全背景。')}</p>}
                </section>}
            </div><footer className="le-generate-panel">
                <div className="le-section-head"><span>{tUi('生成设置')}</span><small>{tUi('原图比例 · 1 张')}</small></div>
                <div className="le-model-row"><ChatModelDropdown scopeId="local-edit" dropdownType="image" value={project?.imageModelId || ''} models={images} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={imageModelId => { const options = getResolutionsForModel(imageModelId); patch({ imageModelId, resolution: options.includes(project?.resolution || '') ? project!.resolution : options[0] || '2K' }); }} disabled={!!busy || !project} showChannelBar channelKind="gen" logoKind="image" buttonVariant="transparent" buttonTitle={tUi('绘图模型')} menuPlacement="above" />
                    <NodeParamDropdown scopeId="local-edit" dropdownType="resolution" value={project?.resolution || '2K'} options={(resolutions.length ? resolutions : ['2K']).map(value => ({ value, label: value }))} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={resolution => patch({ resolution })} disabled={!!busy || !project} ariaLabel={tUi('生成分辨率')} menuPlacement="above" /></div>
                {imageModel && shouldShowGatewayKeyPicker(imageModel, apiConfigManager.getGlobalBaseUrl()) && <PlatformGroupPicker platformGroup={project!.imageGroup} modelId={imageModel.id} modelConfigId={imageModel.id} modelName={imageModel.modelName} uiResolution={project!.resolution} isDark={isDark} compact buttonVariant="bare" menuPlacement="auto" disabled={!!busy} showModelKeyOption persistModelSettings={false} onGroupChange={imageGroup => patch({ imageGroup })} />}
                {!imageModel && project && <p className="le-hint">{tUi('请选择已配置的改图模型。')}</p>}
                <button className="le-primary le-generate" disabled={!!busy || !project || !imageModel || !!problem} title={problem || undefined} onClick={() => void generate()}>{busy ? <Loader2 className="animate-spin" size={16} /> : <ArrowUpRight size={16} />}{busy ? tUi(busy) : tUi('生成修改')}{busy.includes('生成') && progress > 0 ? ` ${progress}%` : ''}</button>
                {busy.includes('识别') && <button className="le-cancel" onClick={() => abort.current?.abort()}>{tUi('停止识别')}</button>}
                {notice && <p className="le-notice" role="status">{tUi(notice)}</p>}
                {!project && closedProject && <button className="le-restore" disabled={!!busy} onClick={() => { setProject(closedProject); setSelected(closedProject.marks[0]?.id || ''); setClosedProject(null); setNotice(''); }}>{tUi('恢复刚才的编辑')}</button>}
            </footer></aside>
        </div>
        <dialog ref={dialog} className="le-picker" aria-label={tUi(picker?.kind === 'results' ? '局部修改历史' : '选择图片')} onCancel={e => { if (lock.current) e.preventDefault(); else setPicker(null); }} onClick={e => { if (e.target === e.currentTarget && !busy) setPicker(null); }}>
            <header><strong>{tUi(picker?.kind === 'results' ? '局部修改历史' : picker?.kind === 'texture' ? '选择材质纹理' : picker?.kind === 'replacement' ? '选择替换图' : '选择编辑底图')}</strong><button className="le-icon" aria-label={tUi('关闭图片选择')} disabled={!!busy} onClick={() => setPicker(null)}><X size={18} /></button></header>
            {picker?.kind !== 'results' && <div className="le-picker-tools"><button aria-pressed={pickerTab === 'history'} onClick={() => setPickerTab('history')}>{tUi('生成历史')}</button><button aria-pressed={pickerTab === 'canvas'} onClick={() => setPickerTab('canvas')}>{tUi('当前画布')}</button><div className="le-spacer" /><button disabled={!!busy} onClick={() => picker && upload(picker)}><Upload size={14} />{tUi('上传图片')}</button></div>}
            {picker?.kind !== 'results' && <input className="le-input le-search" aria-label={tUi('搜索图片')} placeholder={tUi('搜索图片')} value={query} onChange={e => setQuery(e.target.value)} />}
            {loadingHistory && <p className="le-picker-hint">{tUi('正在读取历史…')}</p>}
            <div className="le-picker-grid">{picker?.kind === 'results' ? sessions.map(item => <button key={item.id} disabled={!!busy} onClick={() => restore(item)}><StudioGenerationMedia entry={studioHistoryImageEntry(item)} /><span>{item.localEditProject?.name || tUi('局部修改')}</span><small>{tUi('恢复标记与修改设置')}</small></button>) : displayedAssets.map(asset => <button key={asset.id} disabled={!!busy} onClick={() => void pickAsset(asset)}>{asset.history ? <StudioGenerationMedia entry={studioHistoryImageEntry(asset.history)} /> : asset.thumbnail ? <img src={asset.thumbnail} alt="" /> : <ImagePlus size={25} />}<span>{asset.name}</span></button>)}</div>
            {!loadingHistory && !(picker?.kind === 'results' ? sessions.length : displayedAssets.length) && <p className="le-picker-hint">{tUi('暂无可用图片')}</p>}
            {busy && <p className="le-picker-hint" role="status">{tUi(busy)}</p>}{notice && <p className="le-picker-hint" role="status">{tUi(notice)}</p>}
        </dialog>
    </div>, host);
}
