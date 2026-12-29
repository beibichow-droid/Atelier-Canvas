import { useEffect, useMemo, useRef, useState, type Dispatch, type DragEvent, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowLeftRight, Blend, Download, History, Loader2, Send, Square, Upload, X } from 'lucide-react';
import type { HistoryItem } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { motionHistoryAsset, readMotionAssetFile } from '../../app/studioShell/studioMotionAssets';
import { StudioGenerationMedia } from '../../app/studioShell/StudioGenerationMedia';
import { goStudioCanvas } from '../../app/studioShell/studioShellStore';
import { filterDeletedHistoryItems, loadAllHistoryPages, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { scheduleHistoryThumbnailSave } from '../../utils/scheduleHistoryThumbnailSave';
import { generateNodeDownloadFileName } from '../../utils/downloadFileName';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { toastCanvasNotice } from '../../utils/toastStore';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { DEFAULT_DUAL_ALPHA_OPTIONS, MAX_DUAL_ALPHA_PIXELS, type DualAlphaOptions } from './dualAlphaCore';
import { storeDualAlphaResult } from './dualAlphaAssets';
import DualAlphaPreview from './DualAlphaPreview';
import './dualAlpha.css';

type Side = 'white' | 'black';
type Input = { file: File; url: string; width: number; height: number };
type WorkerResult = { blob: Blob; mask: Blob; width: number; height: number; inconsistentRatio: number; hazeCount: number };
type Result = WorkerResult & { id: string; url: string; maskUrl: string; name: string; options: DualAlphaOptions; saved?: HistoryItem };
const errorText = (error: unknown) => error instanceof Error ? error.message : '处理失败，请重试。';
const sides: Side[] = ['white', 'black'];

export default function DualAlphaWorkspace({ host, history, setHistory, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage();
    const [inputs, setInputs] = useState<Record<Side, Input | null>>({ white: null, black: null });
    const [options, setOptions] = useState<DualAlphaOptions>(DEFAULT_DUAL_ALPHA_OPTIONS);
    const [result, setResult] = useState<Result | null>(null);
    const [busy, setBusy] = useState<'' | 'read' | 'run' | 'save' | 'send'>('');
    const [downloading, setDownloading] = useState(false);
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [view, setView] = useState<'result' | 'white' | 'black' | 'mask'>('result');
    const [backdrop, setBackdrop] = useState('checker');
    const [historySide, setHistorySide] = useState<Side | null>(null);
    const [older, setOlder] = useState<HistoryItem[]>([]);
    const [historyError, setHistoryError] = useState('');
    const [historyLoading, setHistoryLoading] = useState(false);
    const [query, setQuery] = useState('');
    const [limit, setLimit] = useState(40);
    const worker = useRef<Worker | null>(null);
    const locked = useRef(false);
    const downloadLocked = useRef(false);
    const alive = useRef(true);
    const revision = useRef(0);
    const urls = useRef(new Set<string>());
    const fileInputs = useRef<Partial<Record<Side, HTMLInputElement | null>>>({});
    const own = (blob: Blob) => { const url = URL.createObjectURL(blob); urls.current.add(url); return url; };
    const release = (url?: string) => { if (url) { URL.revokeObjectURL(url); urls.current.delete(url); } };
    const end = () => { locked.current = false; if (alive.current) setBusy(''); };

    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; revision.current++; worker.current?.terminate(); urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current.clear(); };
    }, []);
    useEffect(() => {
        if (!host) { setHistorySide(null); return; }
        const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setHistorySide(null); };
        window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
    }, [host]);
    useEffect(() => {
        if (!historySide) return;
        let current = true;
        setHistoryLoading(true); setHistoryError('');
        void loadAllHistoryPages({ pageSize: 200, maxPages: 3, mediaType: 'image' }).then(value => { if (current) setOlder(value.items); })
            .catch(() => { if (current) setHistoryError('较早的历史读取失败，当前图片仍可选择。'); })
            .finally(() => { if (current) setHistoryLoading(false); });
        return () => { current = false; };
    }, [historySide]);
    const records = useMemo(() => {
        const merged = new Map(older.map(item => [item.id, item])); history.forEach(item => merged.set(item.id, item));
        return filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...merged.values()]))
            .filter(item => item.type === 'image' && item.status !== 'failed' && item.status !== 'generating')
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    }, [older, history]);
    const visibleRecords = records.filter(item => (item.prompt || '').toLowerCase().includes(query.toLowerCase()));
    const mismatch = inputs.white && inputs.black && (inputs.white.width !== inputs.black.width || inputs.white.height !== inputs.black.height);
    const inputError = mismatch ? `双图尺寸不一致：白底 ${inputs.white!.width} × ${inputs.white!.height}，黑底 ${inputs.black!.width} × ${inputs.black!.height}。请换用同尺寸图片。` : '';

    const invalidate = () => {
        revision.current++; release(result?.url); release(result?.maskUrl); setResult(null); setView('result'); setError(''); setNotice('');
    };
    const loadFile = async (side: Side, source: File | HistoryItem) => {
        if (locked.current) return;
        locked.current = true; setBusy('read'); setError('');
        try {
            const file = source instanceof File ? source : await readMotionAssetFile(motionHistoryAsset(source));
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) && !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('请选择 PNG、JPEG 或 WebP 图片。');
            if (!file.size || file.size > 36 * 1024 * 1024) throw new Error('单张图片需大于 0 且不超过 36 MiB。');
            const image = await createImageBitmap(file);
            const size = { width: image.width, height: image.height }; image.close();
            if (size.width * size.height > MAX_DUAL_ALPHA_PIXELS) throw new Error('图片超过 1677 万像素，请使用较小的双图。');
            if (!alive.current) return;
            invalidate(); release(inputs[side]?.url);
            setInputs(previous => ({ ...previous, [side]: { file, url: own(file), ...size } })); setHistorySide(null);
        } catch (cause) { if (alive.current) setError(errorText(cause)); }
        finally { end(); }
    };
    const drop = (event: DragEvent, side: Side) => {
        event.preventDefault(); event.stopPropagation();
        if (locked.current) return;
        const file = event.dataTransfer.files[0];
        if (file) { void loadFile(side, file); return; }
        try {
            const data = JSON.parse(event.dataTransfer.getData('application/json'));
            const item = records.find(record => data.type === 'history-item' && record.id === data.item?.id);
            if (item) void loadFile(side, item);
        } catch { /* Non-image drags do not replace an input. */ }
    };
    const save = async (output: Result) => {
        if (output.saved) return output.saved;
        const item = await storeDualAlphaResult(output.blob, output.name, { width: output.width, height: output.height }, output.options, output.id);
        await persistHistoryToStorage([item], { force: true });
        output.saved = item;
        if (alive.current) {
            setHistory(previous => [item, ...previous.filter(existing => existing.id !== item.id)]);
            setResult(current => current?.id === output.id ? { ...output } : current);
            scheduleHistoryThumbnailSave(item.id, item.url, setHistory);
        }
        return item;
    };
    const run = () => {
        if (locked.current || !inputs.white || !inputs.black || inputError) return;
        if (isStorageTransactionActive()) { setError('存储位置正在变更，请稍后再处理。'); return; }
        invalidate(); const token = revision.current;
        locked.current = true; setBusy('run');
        try {
            const job = new Worker(new URL('./dualAlpha.worker.ts', import.meta.url), { type: 'module' }); worker.current = job;
            job.onerror = () => { if (token !== revision.current) return; job.terminate(); worker.current = null; setError('本地图片处理未能完成，请重试。'); end(); };
            job.onmessage = async (event: MessageEvent<WorkerResult & { error?: string }>) => {
                if (!alive.current || token !== revision.current) return;
                job.terminate(); worker.current = null;
                if (event.data.error) { setError(event.data.error); end(); return; }
                const output: Result = { ...event.data, id: crypto.randomUUID(), url: own(event.data.blob), maskUrl: own(event.data.mask), name: inputs.white!.file.name.replace(/\.[^.]+$/, ''), options: { ...options } };
                setResult(output); setBusy('save');
                try { await save(output); if (alive.current) setNotice('处理完成，透明结果已保存到图片历史。'); }
                catch (cause) { if (alive.current) setError(errorText(cause)); }
                finally { end(); }
            };
            job.postMessage({ white: inputs.white.file, black: inputs.black.file, options });
        } catch (cause) { setError(errorText(cause)); end(); }
    };
    const cancel = () => { revision.current++; worker.current?.terminate(); worker.current = null; setNotice('已停止处理，可以调整双图后重试。'); end(); };
    const downloadResult = async () => {
        if (locked.current || downloadLocked.current || !result) return;
        downloadLocked.current = true; setDownloading(true);
        try {
            const name = await generateNodeDownloadFileName({ nodeName: `${result.name}-黑白抠图`, previewType: 'image' }, 0, undefined, 'png');
            const response = await downloadBlobToUserFolder(result.blob, name, 'image');
            if (!response.ok) throw new Error(response.error || '导出未完成，请重试。');
            toastCanvasNotice(response.hint, { duration: 6000, noticeKey: 'download' });
        } catch (cause) {
            toastCanvasNotice(errorText(cause), { type: 'error', duration: 6000, noticeKey: 'download' });
        } finally {
            downloadLocked.current = false; if (alive.current) setDownloading(false);
        }
    };
    const resultAction = async (kind: 'save' | 'send') => {
        if (locked.current || !result) return;
        locked.current = true; setBusy(kind); setError(''); setNotice('');
        try {
            const item = await save(result);
            if (kind === 'send' && onSendToCanvas) { await onSendToCanvas([item]); goStudioCanvas(); }
            if (alive.current) setNotice(kind === 'send' ? '已发送到画布。' : '透明结果已保存到图片历史。');
        } catch (cause) { if (alive.current) setError(errorText(cause)); }
        finally { end(); }
    };
    const setOption = (patch: Partial<DualAlphaOptions>) => { if (locked.current) return; invalidate(); setOptions(previous => ({ ...previous, ...patch })); };
    const preview = view === 'white' || view === 'black' ? inputs[view]?.url : view === 'mask' ? result?.maskUrl : result?.url;
    const previewWidth = view === 'white' || view === 'black' ? inputs[view]?.width : view === 'mask' && result ? Math.round(result.width * Math.min(1, 1280 / Math.max(result.width, result.height))) : result?.width;
    const previewHeight = view === 'white' || view === 'black' ? inputs[view]?.height : view === 'mask' && result ? Math.round(result.height * Math.min(1, 1280 / Math.max(result.width, result.height))) : result?.height;

    return host && createPortal(<section className="da-workspace" aria-label={tUi('黑白图抠图工作区')}>
        <header className="da-header"><button className="da-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('黑白图抠图')}</h1><p>{tUi('同一素材，白底一张、黑底一张。')}</p></div><button className="da-button" onClick={() => setHistorySide(historySide ? null : 'white')} aria-expanded={!!historySide}><History size={15} />{tUi('图片历史')}</button></header>
        <div className="da-body"><div className="da-main"><div className="da-layout"><aside className="da-inputs" aria-label={tUi('双图输入')}>
            {sides.map(side => <div key={side} className="da-slot" onDragOver={event => { event.preventDefault(); event.stopPropagation(); }} onDrop={event => drop(event, side)}>
                <div className="da-row"><strong>{tUi(side === 'white' ? '白底图' : '黑底图')}</strong><div className="da-small-actions"><button disabled={!!busy} onClick={() => setHistorySide(side)} aria-label={tUi(side === 'white' ? '从历史选择白底图' : '从历史选择黑底图')}><History size={14} /></button>{inputs[side] && <button disabled={!!busy} aria-label={tUi(side === 'white' ? '移除白底图' : '移除黑底图')} onClick={() => { invalidate(); release(inputs[side]?.url); setInputs(previous => ({ ...previous, [side]: null })); }}><X size={14} /></button>}</div></div>
                <button className={`da-upload ${inputs[side] ? 'has-image' : ''}`} disabled={!!busy} onClick={() => fileInputs.current[side]?.click()} aria-label={tUi(side === 'white' ? '上传或替换白底图' : '上传或替换黑底图')}>
                    {inputs[side] ? <img src={inputs[side]!.url} alt={tUi(side === 'white' ? '白底图' : '黑底图')} /> : <><Upload size={21} /><span>{tUi('点击或拖入图片')}</span></>}
                </button><div className="da-file-name">{inputs[side]?.file.name || tUi('PNG / JPEG / WebP')}<small>{inputs[side] ? `${inputs[side]!.width} × ${inputs[side]!.height}` : tUi('单张不超过 36 MiB')}</small></div>
                <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={element => { fileInputs.current[side] = element; }} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void loadFile(side, file); }} />
            </div>)}
            <div className="da-row da-pair"><span>{tUi(inputs.white && inputs.black && !mismatch ? '双图尺寸一致' : '需要同尺寸、同构图')}</span><button className="da-button" disabled={!!busy || (!inputs.white && !inputs.black)} onClick={() => { invalidate(); setInputs(previous => ({ white: previous.black, black: previous.white })); }}><ArrowLeftRight size={14} />{tUi('交换')}</button></div>
            {busy === 'run' ? <button className="da-button da-run" onClick={cancel}><Square size={14} />{tUi('停止处理')}</button> : <button className="da-button da-primary da-run" disabled={!!busy || !inputs.white || !inputs.black || !!inputError} onClick={run}>{busy ? <Loader2 size={16} className="da-spin" /> : <Blend size={16} />}{tUi(busy === 'save' ? '正在保存…' : busy === 'read' ? '正在读取…' : result ? '重新抠图' : '开始抠图')}</button>}
            <details className="da-options"><summary>{tUi('边缘调节')}</summary><label><input type="checkbox" checked={options.removeHaze} disabled={!!busy} onChange={event => setOption({ removeHaze: event.target.checked })} />{tUi('清除淡雾')}</label><p>{tUi('会同时移除很弱的光晕。')}</p>{options.removeHaze && <><label className="da-range-label" htmlFor="da-haze-threshold">{tUi('清理阈值')}<output>{(options.hazeThreshold / 255 * 100).toFixed(1)}%</output></label><input id="da-haze-threshold" type="range" min={1} max={25} step={1} value={options.hazeThreshold} disabled={!!busy} onChange={event => setOption({ hazeThreshold: Number(event.target.value) })} /></>}
                <label><input type="checkbox" checked={options.correctBackground} disabled={!!busy} onChange={event => setOption({ correctBackground: event.target.checked })} />{tUi('偏灰底色校正')}</label><p>{tUi('适合背景偏灰的双图；主体贴边时建议关闭。')}</p><p>{tUi('调整参数后，点击开始抠图更新结果。')}</p></details>
        </aside><DualAlphaPreview src={preview} width={previewWidth} height={previewHeight} view={view} onView={setView} processing={busy === 'run'} backdrop={backdrop} onBackdrop={setBackdrop} /></div><footer className="da-footer"><span>{result ? `${result.width} × ${result.height} · ` : ''}{tUi('原尺寸透明 PNG · 本地计算')}</span><div className="da-actions">{result && !result.saved && <button className="da-button" disabled={!!busy} onClick={() => void resultAction('save')}>{tUi('重试保存')}</button>}<button className="da-button" disabled={!!busy || !result || !onSendToCanvas} onClick={() => void resultAction('send')}><Send size={15} />{tUi('发送到画布')}</button><button className="da-button" disabled={!!busy || !result || downloading} aria-busy={downloading} onClick={() => void downloadResult()}>{downloading ? <Loader2 size={15} className="da-spin" /> : <Download size={15} />}{tUi('导出透明 PNG')}</button></div></footer>
        {result && result.inconsistentRatio > .01 && <p className="da-notice">{tUi('部分像素不符合双底合成关系，请检查主体是否变色、错位或被重绘。')}</p>}{(inputError || error) && <p className="da-error" role="alert">{tUi(inputError || error)}</p>}{notice && <p className="da-notice" role="status">{tUi(notice)}</p>}
        </div>{historySide && <aside className="da-history" aria-label={tUi('选择历史图片')}><div className="da-row"><strong>{tUi(historySide === 'white' ? '选择白底图' : '选择黑底图')}</strong><button className="da-icon" aria-label={tUi('关闭图片历史')} onClick={() => setHistorySide(null)}><X size={17} /></button></div><div className="da-segment" role="group" aria-label={tUi('图片放入位置')}>{sides.map(side => <button key={side} aria-pressed={historySide === side} onClick={() => setHistorySide(side)}>{tUi(side === 'white' ? '白底图' : '黑底图')}</button>)}</div><input className="da-search" aria-label={tUi('搜索图片历史')} placeholder={tUi('搜索名称或提示词')} value={query} onChange={event => { setQuery(event.target.value); setLimit(40); }} /><div className="da-history-list">{visibleRecords.slice(0, limit).map(item => <button key={item.id} className="da-history-item" disabled={!!busy} onClick={() => void loadFile(historySide, item)}><span><StudioGenerationMedia entry={{ id: item.id, createdAt: item.timestamp || 0, mediaType: 'image', content: item.url, originalUrl: item.originalUrl || item.url, thumbnailUrl: item.thumbnailUrl || '', assetId: item._assetId, generatedImages: [] }} /></span><span>{item.prompt || tUi('未命名图片')}</span></button>)}{!visibleRecords.length && <p>{tUi(historyLoading ? '正在读取历史…' : '暂无可选图片')}</p>}{historyError && <p role="alert">{tUi(historyError)}</p>}{visibleRecords.length > limit && <button className="da-button" onClick={() => setLimit(value => value + 40)}>{tUi('显示更多')}</button>}</div></aside>}</div>
    </section>, host);
}
