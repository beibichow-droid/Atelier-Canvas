import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Download, Loader2, PanelLeftClose, PanelLeftOpen, RotateCcw, Save, Send } from 'lucide-react';
import type { HistoryItem } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { toastCanvasNotice } from '../../utils/toastStore';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { isStorageTransactionActive, STORAGE_TRANSACTION_EVENT } from '../../utils/cacheStorageGuard';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { scheduleHistoryThumbnailSave } from '../../utils/scheduleHistoryThumbnailSave';
import { goStudioCanvas } from '../../app/studioShell/studioShellStore';
import { generators, type PatternField, type PatternState } from './engine';
import { patternTools, type PatternToolId } from './patternCatalog';
import { changePatternField, patternAction, patternExportScales, patternSize, renderPattern, restorePattern, serializePattern } from './patternRuntime';
import { openPatternDraftStore, type PatternDraftStore } from './patternDraftStore';
import { imageDataUrl, readPatternImage, savePatternImage } from './patternImages';
import { storePatternResult } from './patternResult';
import PatternControls from './PatternControls';
import PatternPreview from './PatternPreview';
import PatternSelect from './PatternSelect';
import PatternSizePicker from './PatternSizePicker';
import './patternStudio.css';

type WorkspaceProps = {
    host: HTMLElement | null; toolId: PatternToolId | null; onSelect: (id: PatternToolId) => void; onBack: () => void;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
};

export default function PatternWorkspace(props: WorkspaceProps) {
    const [store, setStore] = useState<PatternDraftStore | null>(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let generation = 0, alive = true;
        const load = () => {
            const token = ++generation;
            setStore(null); setError('');
            if (isStorageTransactionActive()) return;
            void openPatternDraftStore().then(result => { if (alive && token === generation) setStore(result); })
                .catch(cause => { if (alive && token === generation) setError(cause instanceof Error ? cause.message : '图案记录读取失败，请重试。'); });
        };
        load();
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, load);
        window.addEventListener(STORAGE_TRANSACTION_EVENT, load);
        return () => { alive = false; window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, load); window.removeEventListener(STORAGE_TRANSACTION_EVENT, load); };
    }, [attempt]);
    if (store) return <PatternEditor key={store.sessionId} {...props} store={store} />;
    if (!props.host) return null;
    return createPortal(<section className="pattern-workspace pt-loading" aria-label={tUi('图案工具')}><p role="status">{error || tUi('正在读取上次编辑…')}</p>{error && <button type="button" className="pt-button" onClick={() => setAttempt(value => value + 1)}>{tUi('重试读取')}</button>}<button type="button" className="pt-button" onClick={props.onBack}>{tUi('返回工具')}</button></section>, props.host);
}

function PatternEditor({ host, toolId, onSelect, onBack, setHistory, onSendToCanvas, store }: WorkspaceProps & { store: PatternDraftStore }) {
    useUiLanguage();
    const lastId = useRef<PatternToolId>('concentric-circle');
    if (toolId) lastId.current = toolId;
    const generator = generators.find(item => item.meta.id === lastId.current)!;
    const tool = patternTools.find(item => item.id === lastId.current)!;
    const drafts = useRef(new Map<string, PatternState>());
    if (!drafts.current.has(tool.id)) drafts.current.set(tool.id, restorePattern(generator, store.get(tool.id)));
    const state = drafts.current.get(tool.id)!;
    const [revision, setRevision] = useState(0);
    const panel = state.__panel !== false;
    const exportScale = state.__exportScale;
    const size = patternSize(generator, state);
    const [busy, setBusy] = useState<'upload' | 'png' | 'svg' | 'save' | 'canvas' | null>(null);
    const [loadingImage, setLoadingImage] = useState(false);
    const [notice, setNotice] = useState('');
    const [renderError, setRenderError] = useState('');
    const [saves, setSaves] = useState<Record<string, { version: number; status: 'saving' | 'saved' | 'error'; error: string }>>({});
    const saveStatus = saves[tool.id]?.status || (store.get(tool.id) ? 'saved' : 'idle');
    const saveError = saves[tool.id]?.error || '';
    const saveVersion = useRef(0);
    const running = useRef(false);
    const reportError = useCallback((message: string) => setRenderError(message), []);
    const locked = !!busy || loadingImage;

    useEffect(() => { setNotice(''); setRenderError(''); }, [tool.id]);
    const persist = useCallback((snapshot = state) => {
        const version = ++saveVersion.current;
        const id = generator.meta.id;
        setSaves(current => ({ ...current, [id]: { version, status: 'saving', error: '' } }));
        return store.save(generator.meta.id, serializePattern(snapshot)).then(() => {
            setSaves(current => current[id]?.version === version ? { ...current, [id]: { version, status: 'saved', error: '' } } : current);
        }).catch(error => {
            setSaves(current => current[id]?.version === version ? { ...current, [id]: { version, status: 'error', error: error instanceof Error ? error.message : '图案记录保存失败，请重试。' } } : current);
        });
    }, [generator, state, store]);
    const changed = useCallback(() => { setRenderError(''); setNotice(''); setRevision(value => value + 1); void persist(); }, [persist]);
    useEffect(() => {
        const flush = () => { void store.flush().catch(() => {}); };
        const beforeUnload = (event: BeforeUnloadEvent) => { if (store.hasPendingChanges()) { flush(); event.preventDefault(); event.returnValue = ''; } };
        let alive = true, unlisten: (() => void) | undefined;
        if (isTauriEnvironment()) void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
            const window = getCurrentWindow();
            const stop = await window.onCloseRequested(async event => {
                if (!store.hasPendingChanges()) return;
                event.preventDefault();
                try { await store.flush(); await window.close(); }
                catch { setNotice(tUi('上次编辑尚未保存，请重试保存后再关闭。')); }
            });
            if (alive) unlisten = stop; else stop();
        }).catch(() => {});
        else window.addEventListener('beforeunload', beforeUnload);
        window.addEventListener('pagehide', flush);
        return () => { alive = false; unlisten?.(); window.removeEventListener('beforeunload', beforeUnload); window.removeEventListener('pagehide', flush); flush(); };
    }, [store]);
    useEffect(() => {
        let alive = true;
        const images = generator.groups.flatMap(group => group.fields).filter(field => field.type === 'image' && field.key && state.__imageRefs?.[field.key] && !state[`__${field.key}Img`]);
        if (!images.length) return;
        setLoadingImage(true);
        void Promise.all(images.map(async field => {
            const key = field.key!;
            const { source, reference } = await readPatternImage(state.__imageRefs[key]);
            const image = new Image(); image.src = source; await image.decode();
            if (alive) { state[key] = source; state[`__${key}Img`] = image; state.__imageRefs[key] = reference; }
        })).then(() => { if (alive) changed(); }).catch(error => { if (alive) setNotice(error instanceof Error ? error.message : '参考图片恢复失败'); })
            .finally(() => { if (alive) setLoadingImage(false); });
        return () => { alive = false; setLoadingImage(false); };
    }, [generator, state, changed]);

    const change = (field: PatternField, value: unknown) => {
        try { changePatternField(generator, state, field, value); changed(); }
        catch (error) { reportError(error instanceof Error ? error.message : '参数更新失败'); }
    };
    const action = (field: PatternField) => {
        try { patternAction(generator, state, field.action || field.key || ''); changed(); }
        catch (error) { reportError(error instanceof Error ? error.message : '操作失败'); }
    };
    const reset = () => {
        const fresh = restorePattern(generator);
        drafts.current.set(tool.id, fresh);
        void persist(fresh); setRevision(value => value + 1); setRenderError(''); setNotice(tUi('已恢复 Atelier 默认样式'));
    };
    const upload = async (field: PatternField, file: File | null) => {
        const key = field.key!;
        if (running.current) return;
        running.current = true; setBusy('upload');
        try {
            if (file) {
                if (!file.type.startsWith('image/')) throw new Error('请选择图片文件。');
                const source = await imageDataUrl(file);
                const image = new Image(); image.src = source; await image.decode();
                const id = await savePatternImage(file);
                state.__imageRefs = { ...state.__imageRefs, [key]: id };
                state[key] = source; state[`__${key}Img`] = image;
            } else {
                state[key] = ''; delete state[`__${key}Img`]; delete state[`__${key}_img`];
                if (state.__imageRefs) delete state.__imageRefs[key];
            }
            state.__sample = null;
            changed(); setNotice(tUi(file ? '图片已载入' : '图片已移除'));
        } catch (error) { setNotice(error instanceof Error ? error.message : tUi('图片载入失败，请重试。')); }
        finally { running.current = false; setBusy(null); }
    };
    const exportPattern = async (kind: 'png' | 'svg' | 'save' | 'canvas') => {
        if (running.current || loadingImage) return;
        if ((kind === 'save' || kind === 'canvas') && isStorageTransactionActive()) { setNotice(tUi('存储位置正在变更，请稍后再保存。')); return; }
        running.current = true; setBusy(kind); setNotice('');
        try {
            const surface = renderPattern(generator, state);
            const blob = kind === 'svg' ? new Blob([surface.toSvg()], { type: 'image/svg+xml;charset=utf-8' }) : await new Promise<Blob>((resolve, reject) => {
                const canvas = surface.toCanvas(exportScale);
                canvas.toBlob(result => { canvas.width = canvas.height = 0; if (result) resolve(result); else reject(new Error('PNG 编码失败，请重试。')); }, 'image/png');
            });
            if (kind === 'save' || kind === 'canvas') {
                const item = await storePatternResult(blob, tool.label, { width: surface.width * exportScale, height: surface.height * exportScale });
                setHistory(current => [item, ...current]);
                scheduleHistoryThumbnailSave(item.id, item.url, setHistory);
                setNotice(tUi('已保存到图片历史'));
                if (kind === 'canvas' && onSendToCanvas) {
                    if (await onSendToCanvas([item]) !== false) goStudioCanvas();
                    else setNotice(tUi('已保存到图片历史，发送到画布未完成。'));
                }
            } else {
                const result = await downloadBlobToUserFolder(blob, `${tool.label}-${Date.now()}.${kind}`, 'image');
                if (!result.ok) throw new Error(result.error);
                setNotice(result.hint);
                toastCanvasNotice(tUi('{0} 导出完成 · {1}', kind === 'png' ? tUi('透明 PNG') : 'SVG', result.hint), { duration: 6000, noticeKey: 'download' });
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : tUi('导出失败，请重试。');
            setNotice(message); toastCanvasNotice(message, { type: 'error', duration: 6000, noticeKey: 'download' });
        }
        finally { running.current = false; setBusy(null); }
    };
    if (!host) return null;
    const Icon = tool.icon;
    return createPortal(<section className={`pattern-workspace${panel ? '' : ' is-panel-hidden'}${busy ? ' is-processing' : ''}`} aria-label={tUi('{0}工作区', tool.label)}>
        <header className="pt-header">
            <button type="button" className="pt-icon" aria-label={tUi('返回工具')} title={tUi('返回工具')} onClick={onBack}><ArrowLeft size={17} /></button>
            <span className="pt-heading-icon"><Icon size={17} /></span>
            <PatternSelect className="pt-tool-picker" label={tUi('切换图案工具')} value={tool.id} disabled={locked} onSelect={value => onSelect(value as PatternToolId)} options={patternTools.map(item => ({ value: item.id, label: item.label }))} />
            <span className="pt-local">{tUi('本地图案')}</span>
            <div className="pt-header-actions">
                <button type="button" className="pt-button" aria-label={tUi('恢复默认')} title={tUi('恢复默认')} disabled={locked} onClick={reset}><RotateCcw size={15} /><span>{tUi('恢复默认')}</span></button>
                <button type="button" className="pt-icon" aria-label={tUi(panel ? '收起参数' : '展开参数')} aria-expanded={panel} onClick={() => { state.__panel = !panel; changed(); }}>{panel ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}</button>
            </div>
        </header>
        <div className="pt-body">
            {panel && <aside className="pt-panel" aria-label={tUi('图案参数')}><div className="pt-panel-intro"><strong>{tUi('参数')}</strong><p>{tUi(tool.description)}</p></div><PatternControls generator={generator} state={state} disabled={locked} onChange={change} onAction={action} onImage={(field, file) => void upload(field, file)} /></aside>}
            <PatternPreview key={tool.id} generator={generator} state={state} revision={revision} disabled={locked} onEdit={changed} onError={reportError} />
        </div>
        <footer className="pt-footer">
            <div className="pt-status"><PatternSizePicker key={tool.id} generator={generator} state={state} disabled={locked} onChange={next => {
                state.__size = next; state.__view = { x: 0, y: 0, zoom: 1 };
                if (!patternExportScales(next).includes(exportScale)) state.__exportScale = 1;
                changed();
            }} /><p role="status">{(busy || loadingImage || saveStatus === 'saving') && <Loader2 className="pt-spin" size={12} />}<span title={renderError || saveError || notice}>{renderError || saveError || notice || tUi(loadingImage ? '正在恢复参考图片…' : busy ? '正在处理…' : saveStatus === 'saving' ? '正在保存编辑…' : saveStatus === 'saved' ? '已保存上次编辑' : 'Atelier 默认样式 · 操作后自动保存')}</span>{saveStatus === 'error' && <button type="button" className="pt-retry" onClick={() => void persist()}>{tUi('重试保存')}</button>}</p></div>
            <div className="pt-export-actions"><PatternSelect className="pt-scale" label={tUi('PNG 导出倍率')} value={String(exportScale)} disabled={locked} onSelect={value => { state.__exportScale = Number(value); changed(); }} options={patternExportScales(size).map(scale => ({ value: String(scale), label: `${scale}× PNG · ${size.width * scale} × ${size.height * scale}` }))} />
                <button type="button" className="pt-icon" aria-label={tUi('保存到图片历史')} title={tUi('保存到图片历史')} disabled={locked || !!renderError} onClick={() => void exportPattern('save')}><Save size={16} /></button>
                <button type="button" className="pt-button" disabled={locked || !!renderError} aria-busy={busy === 'svg'} onClick={() => void exportPattern('svg')}>{tUi('导出 SVG')}</button>
                <button type="button" className="pt-button" title={tUi('下载透明底 PNG')} disabled={locked || !!renderError} aria-busy={busy === 'png'} onClick={() => void exportPattern('png')}>{busy === 'png' ? <Loader2 className="pt-spin" size={14} /> : <Download size={14} />}{tUi('下载 PNG')}</button>
                {onSendToCanvas && <button type="button" className="pt-button pt-primary" disabled={locked || !!renderError} onClick={() => void exportPattern('canvas')}><Send size={14} />{tUi('发送到画布')}</button>}
            </div>
        </footer>
    </section>, host);
}
