import { lazy, Suspense, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowDown, ArrowUp, Check, Download, FileInput, FileOutput, FolderOpen, Loader2, Plus, RefreshCw, Send, Square, X } from 'lucide-react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { join } from '@tauri-apps/api/path';
import { readFile } from '@tauri-apps/plugin-fs';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { GitHubSourceLink } from '../../components/UI/GitHubSourceLink';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { goStudioCanvas } from '../../app/studioShell/studioShellStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { HistoryItem } from '../../types';
import { CONVERT_CATEGORIES, CONVERT_DEFAULTS, CONVERT_OPERATIONS, cancelConvert, convertBytes, convertPreview, convertRequest, convertRequired, convertTargetLabel, convertTargets, saveConvertedMedia, stageConvertFiles, type ConvertFile, type ConvertHealth, type ConvertInput, type ConvertOptions, type ConvertProgress, type ConvertResult } from './fileConvert';
import './fileConvert.css';
import '../../app/studioShell/studioDocumentPreview.css';

const PdfPreview = lazy(() => import('../../app/studioShell/StudioPdfDocument').then(m => ({ default: m.StudioPdfDocument })));
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
export default function FileConvertWorkspace({ host, onBack, setHistory, onSendToCanvas }: {
    host: HTMLElement | null; onBack: () => void; setHistory: Dispatch<SetStateAction<HistoryItem[]>>; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); const { isDark } = useStudioContentTheme();
    const [category, setCategory] = useState('image');
    const [files, setFiles] = useState<ConvertInput[]>([]);
    const [options, setOptions] = useState<ConvertOptions>({ ...CONVERT_DEFAULTS });
    const [health, setHealth] = useState<ConvertHealth | null>(null);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [progress, setProgress] = useState<ConvertProgress | null>(null);
    const [result, setResult] = useState<ConvertResult | null>(null);
    const [recent, setRecent] = useState<ConvertResult[]>([]);
    const [selected, setSelected] = useState<ConvertFile | null>(null);
    const [preview, setPreview] = useState('');
    const [pdf, setPdf] = useState<Blob | null>(null);
    const [notice, setNotice] = useState('');
    const [dropdown, setDropdown] = useState<NodeDropdownActive>(null);
    const [dragging, setDragging] = useState(false);
    const active = useRef(''); const alive = useRef(true); const lock = useRef(false);
    const saved = useRef(new Map<string, HistoryItem>());
    const section = CONVERT_CATEGORIES.find(c => c.id === category)!;
    const targets = convertTargets(files, section.targets);
    const rows = busy === 'convert' ? progress?.rows || [] : result?.rows || [];
    const outputs = rows.flatMap(r => r.outputs);
    const needed = convertRequired(files, options);
    const missing = health?.engines.filter(e => needed.includes(e.id) && !e.ready) || [];
    const unsupported = options.operation === 'pack-zip' ? 0 : files.filter(f => !f.targets.includes(options.operation.endsWith('-pdf') ? 'pdf' : options.target)).length;
    const update = <K extends keyof ConvertOptions>(key: K, value: ConvertOptions[K]) => setOptions(old => ({ ...old, [key]: value }));
    const refresh = async () => { const h = await convertRequest<ConvertHealth>({ action: 'health' }); if (alive.current) setHealth(h); };
    useEffect(() => {
        alive.current = true;
        if (isTauri()) { void refresh().catch(e => setError(message(e))); void convertRequest<ConvertResult[]>({ action: 'history' }).then(items => { if (alive.current) { setRecent(items); setResult(items[0] || null); setSelected(items[0]?.rows.flatMap(r => r.outputs)[0] || null); } }).catch(e => setError(message(e))); }
        return () => { alive.current = false; if (active.current) void cancelConvert(active.current).catch(() => {}); };
    }, []);
    useEffect(() => {
        setPreview(''); setPdf(null); if (!selected) return;
        if (selected.mimeType === 'application/pdf') {
            let current = true;
            void readFile(selected.path).then(bytes => { if (current) setPdf(new Blob([Uint8Array.from(bytes).buffer], { type: 'application/pdf' })); }).catch(e => { if (current) setError(message(e)); });
            return () => { current = false; };
        }
        if (selected.mediaType === 'file') return;
        let current = true; void convertPreview(selected).then(url => { if (current) setPreview(url); }).catch(e => { if (current) setError(message(e)); });
        return () => { current = false; };
    }, [selected]);
    async function action(kind: string, work: (id: string) => Promise<void>) {
        if (lock.current) return; lock.current = true;
        const id = crypto.randomUUID(); active.current = id; setBusy(kind); setError(''); setNotice(''); setProgress(null);
        try { await work(id); } catch (e) {
            if (alive.current) { setProgress(null); setError(message(e)); }
        }
        finally { active.current = ''; lock.current = false; if (alive.current) setBusy(''); }
    }
    const add = async (paths: string[]) => {
        const inputs = await convertRequest<ConvertInput[]>({ action: 'inspect', paths });
        if (!alive.current) return;
        const combined = [...files, ...inputs.filter(f => !files.some(old => old.path === f.path))]; setFiles(combined);
        if (!files.length && inputs.length) { const next = CONVERT_CATEGORIES.find(c => c.extensions.includes(inputs[0].extension)); if (next) { setCategory(next.id); const available = convertTargets(inputs, next.targets); setOptions(old => ({ ...old, operation: 'convert', target: available.includes(next.target) ? next.target : available[0] || next.target })); } }
    };
    const choose = () => action('import', async () => { const paths = await open({ multiple: true, directory: false, title: tUi('选择要转换的文件') }); if (paths) await add(Array.isArray(paths) ? paths : [paths]); });
    const run = (retry = false) => action('convert', async id => {
        const paths = retry ? result?.rows.filter(r => r.state !== 'completed').flatMap(r => r.sources) || [] : files.map(f => f.path);
        const response = await convertRequest<ConvertResult>({ action: 'convert', paths, options: retry ? result!.options : options }, id, p => { if (alive.current) setProgress(p); });
        if (!alive.current) return;
        setResult(response); setRecent(old => [response, ...old.filter(r => r.id !== response.id)].slice(0,20)); setSelected(response.rows.flatMap(r => r.outputs)[0] || null);
    });
    const reorder = (index: number, delta: number) => setFiles(old => { const next = [...old]; [next[index], next[index + delta]] = [next[index + delta], next[index]]; return next; });
    const exportFile = () => action('export', async () => {
        if (!selected) return;
        const location = selected.directory ? await open({ directory: true, title: tUi('选择导出文件夹') }) : await save({ defaultPath: selected.name, title: tUi('另存转换结果') });
        if (!location || Array.isArray(location)) return;
        const destination = selected.directory ? await join(location, selected.name) : location;
        const output = await convertRequest<ConvertFile>({ action: 'export', source: selected.path, destination });
        if (alive.current) setNotice(`已保存：${output.path}`);
    });
    const send = () => action('send', async () => {
        if (!selected || !onSendToCanvas) return;
        let item = saved.current.get(selected.path);
        if (!item) { item = await saveConvertedMedia(selected); saved.current.set(selected.path, item); setHistory(old => [item!, ...old.filter(h => h.id !== item!.id)]); }
        await onSendToCanvas([item]); goStudioCanvas();
    });
    const picker = (key: keyof ConvertOptions, label: string, choices: { value: string; label: string }[]) => <label className="fc-field"><span>{tUi(label)}</span><NodeParamDropdown scopeId="file-convert" dropdownType={key} value={String(options[key])} options={choices} isDark={isDark} activeDropdown={dropdown} setActiveDropdown={setDropdown} onSelect={v => update(key, typeof options[key] === 'number' ? Number(v) : v)} disabled={!!busy} ariaLabel={tUi(label)} trackAnchorAnimation={false} /></label>;
    const number = (key: 'quality' | 'width' | 'dpi' | 'maxHeight' | 'audioBitrate', label: string, min: number, max: number) => <label className="fc-field"><span>{tUi(label)}</span><input type="number" aria-label={tUi(label)} value={options[key]} min={min} max={max} disabled={!!busy} onChange={e => update(key, Number(e.target.value))} /></label>;
    if (!host) return null;
    return createPortal(<section className={`fc-workspace${dragging ? ' is-dragging' : ''}`} aria-label={tUi('文件转换工作区')} data-studio-workspace="file-convert" data-chat-file-drop-zone="file-convert"
        onDragOver={e => { e.preventDefault(); e.stopPropagation(); if (!busy) setDragging(true); }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
        onDrop={e => { e.preventDefault(); e.stopPropagation(); setDragging(false); const dropped = Array.from(e.dataTransfer.files); if (dropped.length) void action('import', async () => add(await stageConvertFiles(dropped))); }}>
        <header className="fc-header"><button className="fc-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('文件转换')}</h1><p>{tUi('在本机转换文件，整理好再送到画布。')}</p></div><span className="fc-local">{tUi('本地处理')}</span></header>
        <nav className="fc-tabs" aria-label={tUi('文件类型')}>{CONVERT_CATEGORIES.map(c => <button key={c.id} aria-pressed={category === c.id} disabled={!!busy} onClick={() => { setCategory(c.id); setOptions(old => ({ ...old, operation: 'convert', target: c.target })); }}>{tUi(c.label)}</button>)}<GitHubSourceLink className="fc-source" repository="KnifeLemon/Filee" /></nav>
        <div className="fc-body">
            <div className="fc-inputs"><div className="fc-panel-head"><h2>{tUi('待处理文件')} <small>{files.length}</small></h2><button className="fc-icon" aria-label={tUi('添加文件')} disabled={!!busy} onClick={() => void choose()}><Plus size={18} /></button></div>
                <div className="fc-file-list">{!files.length ? <button className="fc-drop" disabled={!!busy} onClick={() => void choose()}><FileInput size={30} strokeWidth={1.2} /><strong>{tUi('拖入文件，或点击选择')}</strong><span>{tUi('支持多选；用上下箭头调整合并顺序')}</span></button> : files.map((f, i) => <div className="fc-file" key={f.path}><span className="fc-extension">{f.extension.toUpperCase()}</span><div><strong title={f.path}>{f.name}</strong><small>{convertBytes(f.bytes)}</small></div><div className="fc-order"><button aria-label={`${tUi('上移')} ${f.name}`} disabled={!!busy || i === 0} onClick={() => reorder(i,-1)}><ArrowUp size={13} /></button><button aria-label={`${tUi('下移')} ${f.name}`} disabled={!!busy || i === files.length - 1} onClick={() => reorder(i,1)}><ArrowDown size={13} /></button><button aria-label={`${tUi('移除')} ${f.name}`} disabled={!!busy} onClick={() => setFiles(old => old.filter(v => v !== f))}><X size={13} /></button></div></div>)}</div>
                {files.length > 0 && <button className="fc-subtle" disabled={!!busy} onClick={() => setFiles([])}>{tUi('清空列表')}</button>}
                <details className="fc-engines" open={missing.length > 0}><summary>{tUi('本地组件')}<span>{health ? `${health.engines.filter(e => e.ready).length}/3 ${tUi('已就绪')}` : tUi('检查中…')}</span></summary>{health?.engines.map(engine => <div className="fc-engine" key={engine.id}><div><strong>{tUi(engine.name)}</strong><small>{engine.ready ? `${engine.version} · ${engine.source === 'system' ? tUi('使用本机组件') : tUi('已安装')}` : `${tUi('按需下载')} ${convertBytes(engine.bytes)}`}</small></div>{engine.ready ? <Check size={15} /> : <button className="fc-icon" title={tUi('下载后离线使用，不增加画布安装包')} aria-label={`${tUi('安装')}${engine.name}`} disabled={!!busy} onClick={() => void action('install', async id => { const h = await convertRequest<ConvertHealth>({ action: 'install', engine: engine.id }, id, setProgress); if (alive.current) setHealth(h); })}><Download size={16} /></button>}</div>)}<button className="fc-subtle" disabled={!!busy} onClick={() => void action('health', refresh)}><RefreshCw size={12} />{tUi('重新检查')}</button><p>{tUi('组件单独存放，安装后离线使用。')}</p><a href="https://github.com/KnifeLemon/Filee/tree/v2.2.0" target="_blank" rel="noreferrer">Filee 2.2.0 · MIT</a></details>
            </div>
            <div className="fc-settings"><div className="fc-panel-head"><h2>{tUi('转换设置')}</h2></div>
                {(category === 'pdf' || category === 'archive' || category === 'image') && picker('operation', '处理方式', (category === 'pdf' ? ['convert','merge-pdf','split-pdf','extract-pdf','compress-pdf'] : category === 'archive' ? ['convert','pack-zip'] : ['convert','merge-pdf']).map(value => ({ value, label: CONVERT_OPERATIONS[value as keyof typeof CONVERT_OPERATIONS] })))}
                {options.operation === 'convert' && picker('target', '输出格式', targets.map(value => ({ value, label: convertTargetLabel(value) })))}
                {category === 'image' && <>{number('quality', '图片质量', 1,100)}{number('width','目标宽度（0 保留原尺寸）',0,16384)}<p className="fc-hint">{tUi('等比例缩放，保留原图；JPG 不支持透明背景，ICO 输出为方形图标。')}</p></>}
                {(category === 'pdf' || category === 'document') && <>{['png','jpg'].includes(options.target) && number('dpi','图片导出 DPI',36,600)}{category === 'pdf' && !['txt','docx'].includes(options.target) && <label className="fc-field"><span>{tUi('页码范围')}</span><input aria-label={tUi('页码范围')} value={options.pages} disabled={!!busy} placeholder={tUi('全部页面，例如 1-3,5')} onChange={e => update('pages',e.target.value)} /></label>}{options.operation === 'compress-pdf' && picker('compression','压缩质量',[{value:'Screen',label:'较小 · 72 DPI'},{value:'Ebook',label:'均衡 · 150 DPI'},{value:'Print',label:'清晰 · 300 DPI'}])}{category === 'pdf' && options.target === 'docx' && <p className="fc-hint">{tUi('PDF 转 Word 会重建内容与版式，可能与原稿不同；暂不包含扫描件 OCR。')}</p>}</>}
                {category === 'pdf' && ['txt','docx'].includes(options.target) && <p className="fc-hint">{tUi('提取正文时会略去重复页眉、页脚和页码；扫描件不含可编辑文字。')}</p>}
                {category === 'video' && <>{picker('mediaQuality','清晰度',[{value:'High',label:'高质量'},{value:'Balanced',label:'均衡'},{value:'Small',label:'较小文件'}])}{picker('maxHeight','输出高度',[0,480,720,1080,2160].map(v=>({value:String(v),label:v ? `${v}p` : '保持原尺寸'})))}</>}
                {((category === 'audio' && ['mp3','m4a','ogg'].includes(options.target)) || (category === 'video' && options.target === 'mp3')) && number('audioBitrate','音频码率（kbps）',32,320)}
                <p className="fc-hint">{tUi('原文件保留。同名结果自动编号，转换完成后可另存为。')}</p>
                {unsupported > 0 && <p className="fc-warning">{unsupported} {tUi('个文件不支持当前格式，会逐项提示失败。')}</p>}
                <div className="fc-submit"><button className="fc-button fc-primary" disabled={!!busy || !files.length || !health || missing.length > 0 || !isTauri()} onClick={() => void run()}><FileOutput size={16} />{tUi('开始转换')}</button>{busy && <button className="fc-button" disabled={!['convert','install'].includes(busy)} onClick={() => void cancelConvert(active.current).catch(e=>setError(message(e)))}><Square size={13} />{tUi('取消')}</button>}</div>
                {missing.length > 0 && files.length > 0 && <p className="fc-hint">{tUi('请先安装：')}{missing.map(e=>tUi(e.name)).join('、')}</p>}
                {progress && <div className="fc-progress" role="status"><span>{busy && <Loader2 size={14} className="fc-spin" />}{progress.message}</span>{progress.bytesTotal && progress.bytesDone !== undefined ? <progress max={progress.bytesTotal} value={progress.bytesDone} /> : progress.total ? <progress max={progress.total} value={progress.completed || 0} /> : null}</div>}
                {error && <p className="fc-error" role="alert">{error}</p>}{notice && <p className="fc-hint" role="status">{notice}</p>}
                <p className="fc-lifecycle">{tUi('切回画布会继续处理；关闭工具将取消未完成任务，已完成结果保留。')}</p>
            </div>
            <div className="fc-results"><div className="fc-panel-head"><h2>{tUi('转换结果')} <small>{outputs.length}</small></h2>{result?.rows.some(r=>r.state !== 'completed') && !busy && <button className="fc-subtle" onClick={() => void run(true)}><RefreshCw size={13} />{tUi('重试失败项')}</button>}</div>
                <div className="fc-preview">{pdf ? <Suspense fallback={<span>{tUi('正在加载文档页面…')}</span>}><PdfPreview blob={pdf} name={selected?.name || 'PDF'} zoom="fit" /></Suspense> : preview && selected?.mediaType === 'image' ? <img src={preview} alt={selected.name} /> : preview && selected?.mediaType === 'video' ? <video src={preview} controls preload="metadata" /> : preview && selected?.mediaType === 'audio' ? <audio src={preview} controls /> : <div className="fc-empty"><FileOutput size={36} strokeWidth={1} /><strong>{selected?.name || tUi('结果会显示在这里')}</strong><span>{selected ? `${convertBytes(selected.bytes)} · ${tUi('可另存为或打开所在位置')}` : tUi('选择文件和目标格式，开始本地转换。')}</span></div>}</div>
                <div className="fc-output-list">{rows.map((row,i)=><div key={i}>{row.outputs.map(file=><button key={file.path} className={`fc-output${selected?.path === file.path ? ' is-selected' : ''}`} onClick={()=>setSelected(file)}><Check size={14}/><span title={file.path}>{file.name}</span><small>{convertBytes(file.bytes)}</small></button>)}{row.error && <p className="fc-error">{row.sources.map(p=>p.split(/[/\\]/).pop()).join('、')}：{row.error}</p>}{row.notice && <p className="fc-hint">{row.notice}</p>}</div>)}</div>
                <footer className="fc-result-actions"><button className="fc-button" disabled={!selected || !!busy} onClick={()=>void exportFile()}><Download size={14}/>{tUi('另存为')}</button><button className="fc-button" disabled={!selected} onClick={()=>void invoke('open_folder_in_explorer',{path:selected!.path}).catch(e=>setError(message(e)))}><FolderOpen size={14}/>{tUi('所在位置')}</button><button className="fc-button fc-primary" disabled={!selected || selected.mediaType === 'file' || !!busy || !onSendToCanvas} onClick={()=>void send()}><Send size={14}/>{tUi('发送到画布')}</button></footer>
                {recent.length > 1 && <details className="fc-recent"><summary>{tUi('最近任务')}</summary>{recent.map(r=><button disabled={!!busy} key={r.id} onClick={()=>{setResult(r);setSelected(r.rows.flatMap(row=>row.outputs)[0] || null);setProgress(null);}}>{new Date(r.createdAt).toLocaleString()} · {r.rows.flatMap(row=>row.outputs).length} {tUi('个结果')}</button>)}</details>}
            </div>
        </div>
    </section>, host);
}
