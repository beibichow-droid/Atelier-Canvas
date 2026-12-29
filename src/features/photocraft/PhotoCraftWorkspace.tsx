import { lazy, Suspense, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ArrowLeft, Download, History, ImagePlus, Loader2, Redo2, Save, Send, Undo2, X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { useApiConfig } from '../../hooks/useApiConfig';
import { getStudioActiveCanvasId, goStudioCanvas } from '../../app/studioShell/studioShellStore';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { useStudioSidebarTheme } from '../../app/studioShell/studioSidebarTheme';
import { filterDeletedHistoryItems, persistHistoryToStorage } from '../../utils/historyPersistence';
import { loadPhotoCraftRecords, PHOTOCRAFT_RECORDS_CHANGED } from './cloudStorage';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { isTauriApp } from '../../utils/environment';
import { scheduleHistoryThumbnailSaveFromLocalAsset } from '../../utils/scheduleHistoryThumbnailSave';
import { savePhotoCraftExport } from './exportFile';
import { getUiLanguage, tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { GitHubSourceLink } from '../../components/UI/GitHubSourceLink';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { PhotoCraftMenus } from './PhotoCraftMenus';
import { photoCraftErrorMessage } from './errorMessage';
import { clearPhotoCraftSource, openPhotoCraft, openPhotoCraftHistory, usePhotoCraftSource, type PhotoCraftSource } from './session';
import { readPhotoCraftSource, storePhotoCraftResult, type PhotoCraftBridge, type PhotoCraftSelection } from './persistence';
import { PhotoCraftFillBar, type PhotoCraftFillInput } from './PhotoCraftFillBar';
import { runPhotoCraftFill, type PhotoCraftFillPreview } from './fill';
import { PhotoCraftFillProgress } from './PhotoCraftFillProgress';
import { usePhotoCraftGeneration } from './usePhotoCraftGeneration';
import '../../app/studioShell/studioMotionControl.css';
import './photocraft.css';

const AssetPicker = lazy(() => import('../../app/studioShell/StudioMotionAssetPicker'));
export default function PhotoCraftWorkspace({ active, history, setHistory, getCanvasNodes, onSendToCanvas }: {
    active: boolean; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onSendToCanvas: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage();
    const { configs: apiConfigs, globalApiKey } = useApiConfig();
    const theme = useStudioContentTheme();
    const sidebarTheme = useStudioSidebarTheme();
    const isMacDark = sidebarTheme.mode === 'dark';
    const isMacLight = sidebarTheme.mode === 'light';
    const baseVars = theme.vars as Record<string, string>;
    const editorTokens: Record<string, string> = isMacDark
        ? {
            ...baseVars,
            '--pc-chrome': '#1c1c1e',
            '--pc-canvas': '#141416',
            '--pc-card': '#242426',
            '--pc-field': '#2f2f32',
            '--pc-border': '#ffffff14',
            '--pc-border-strong': '#ffffff24',
            '--pc-hover': '#ffffff14',
            '--pc-pressed': '#ffffff22',
            '--pc-text-1': '#f5f5f7',
            '--pc-text-2': '#a1a1a6',
            '--pc-text-3': '#7c7c82',
            '--pc-icon': '#c7c7cc',
        }
        : isMacLight
            ? {
                ...baseVars,
                '--pc-chrome': '#f5f5f7',
                '--pc-canvas': '#e8e8ed',
                '--pc-card': '#ffffff',
                '--pc-field': '#ececf0',
                '--pc-border': '#00000012',
                '--pc-border-strong': '#00000022',
                '--pc-hover': '#0000000d',
                '--pc-pressed': '#00000017',
                '--pc-text-1': '#1d1d1f',
                '--pc-text-2': '#636366',
                '--pc-text-3': '#8e8e93',
                '--pc-icon': '#48484a',
            }
            : {
                ...baseVars,
                '--pc-chrome': baseVars['--studio-content-surface'],
                '--pc-canvas': baseVars['--studio-content-bg'],
                '--pc-card': baseVars['--studio-content-surface'],
                '--pc-field': baseVars['--studio-content-raised'],
                '--pc-border': baseVars['--studio-content-border'],
                '--pc-border-strong': baseVars['--studio-content-border-strong'],
                '--pc-hover': baseVars['--studio-content-hover'],
                '--pc-pressed': baseVars['--studio-content-hover'],
                '--pc-text-1': baseVars['--studio-content-text-1'],
                '--pc-text-2': baseVars['--studio-content-text-2'],
                '--pc-text-3': baseVars['--studio-content-text-3'],
                '--pc-icon': baseVars['--studio-content-text-2'],
            };
    const editorVars = editorTokens as unknown as React.CSSProperties;
    const source = usePhotoCraftSource();
    const frame = useRef<HTMLIFrameElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const bridge = useRef<PhotoCraftBridge | null>(null);
    const running = useRef(false);
    const handled = useRef(0);
    const alive = useRef(true);
    const generation = usePhotoCraftGeneration(apiConfigs, globalApiKey, setHistory);
    const generationEpoch = useRef(0);
    const [ready, setReady] = useState(false);
    const [busy, setBusy] = useState(false);
    const [actions, setActions] = useState({ hasDocument: false, canUndo: false, canRedo: false });
    const [selection, setSelection] = useState<PhotoCraftSelection | null>(null);
    const [dragging, setDragging] = useState(false);
    const [fillProgress, setFillProgress] = useState<number | null>(null);
    const [filling, setFilling] = useState(false);
    const [fillPreview, setFillPreview] = useState<PhotoCraftFillPreview | null>(null);
    const [notice, setNotice] = useState('');
    const [failed, setFailed] = useState(false);
    const [picker, setPicker] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [older, setOlder] = useState<HistoryItem[]>([]);
    const [recordLimit, setRecordLimit] = useState(40);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
    useEffect(() => { if (!active) { setPicker(false); setShowHistory(false); } }, [active]);
    // Focus on the toolbar must not let WebView2 handle Ctrl+J (downloads), Ctrl+P etc.; hand focus back to the PS canvas instead.
    useEffect(() => {
        if (!active) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (!(event.ctrlKey || event.metaKey) || event.defaultPrevented || ['KeyC', 'KeyV', 'KeyX', 'KeyA', 'KeyZ', 'Insert'].includes(event.code)) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
            event.preventDefault();
            frame.current?.contentDocument?.querySelector('canvas')?.focus();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [active]);
    useEffect(() => {
        const element = frame.current;
        if (busy) { element?.setAttribute('inert', ''); element?.blur(); }
        else element?.removeAttribute('inert');
    }, [busy]);
    useEffect(() => {
        if (!filling || !frame.current || !bridge.current) return;
        const api = bridge.current;
        let current = true;
        const observer = new ResizeObserver(() => {
            void api.request('status').then(state => { if (current && bridge.current === api) setSelection(state.selection || null); }).catch(() => {});
        });
        observer.observe(frame.current);
        return () => { current = false; observer.disconnect(); };
    }, [filling]);
    useEffect(() => {
        const child = frame.current?.contentWindow;
        if (!ready || !child) return;
        const down = () => setDragging(true), up = () => setDragging(false);
        child.addEventListener('pointerdown', down, true); child.addEventListener('pointerup', up, true);
        child.addEventListener('pointercancel', up, true); child.addEventListener('blur', up);
        window.addEventListener('pointerup', up, true);
        return () => { child.removeEventListener('pointerdown', down, true); child.removeEventListener('pointerup', up, true); child.removeEventListener('pointercancel', up, true); child.removeEventListener('blur', up); window.removeEventListener('pointerup', up, true); };
    }, [ready]);
    useEffect(() => {
        const api = bridge.current;
        if (!active || !ready || busy || !api) return;
        let current = true;
        let timer: ReturnType<typeof setTimeout>;
        const sync = async () => {
            try {
                const state = await api.request('status');
                if (current) {
                    generation.document.commit(state.documentId || null, !state.hasDocument);
                    setSelection(previous => JSON.stringify(previous) === JSON.stringify(state.selection || null) ? previous : state.selection || null);
                }
                if (current) setActions(previous => {
                    const next = { hasDocument: state.hasDocument, canUndo: state.canUndo === true, canRedo: state.canRedo === true };
                    return previous.hasDocument === next.hasDocument && previous.canUndo === next.canUndo && previous.canRedo === next.canRedo ? previous : next;
                });
            } catch (error) {
                if (current) { setFailed(true); setNotice(photoCraftErrorMessage(error)); }
            } finally {
                if (current) timer = setTimeout(sync, 100);
            }
        };
        void sync();
        return () => { current = false; clearTimeout(timer); };
    }, [active, ready, busy]);
    useEffect(() => {
        if (!showHistory) return;
        let current = true;
        void loadPhotoCraftRecords().then(result => { if (current) { setOlder(result.items); if (result.error) setNotice(`PS 云端记录读取失败：${result.error}`); } })
            .catch(() => { if (current) setNotice('较早的编辑记录读取失败，当前记录仍可使用。'); });
        return () => { current = false; };
    }, [showHistory]);
    const run = async (work: (api: PhotoCraftBridge) => Promise<void>) => {
        if (running.current || !bridge.current || !ready) return;
        const api = bridge.current, epoch = generationEpoch.current;
        running.current = true; setBusy(true); setNotice(''); setFailed(false);
        try { await work(api); }
        catch (error) { if (alive.current && epoch === generationEpoch.current) { setFailed(true); setNotice(photoCraftErrorMessage(error)); } }
        finally { if (epoch === generationEpoch.current) { running.current = false; if (alive.current) { setBusy(false); setFilling(false); setFillPreview(null); } } }
    };
    const fill = (input: PhotoCraftFillInput) => void run(async api => {
        setFilling(true); setFillProgress(null); setFillPreview(null);
        const state = await api.request('status');
        setSelection(state.selection || null);
        generation.document.commit(state.documentId || null, !state.hasDocument);
        const lease = generation.document.lease(), epoch = generationEpoch.current;
        const valid = () => alive.current && bridge.current === api && generationEpoch.current === epoch && lease.isCurrent();
        await runPhotoCraftFill({ ...input, api, run: generation.runEditImage, valid, connected: () => alive.current && bridge.current === api,
            onPreview: preview => { if (valid()) setFillPreview(preview); },
            onProgress: value => { if (Number.isFinite(value)) setFillProgress(Math.max(0, Math.min(99, Math.round(value)))); } });
        if (valid()) setNotice('已添加结果图层，可比较或撤销');
    });
    const importSource = (value: PhotoCraftSource, id?: number) => run(async api => {
        const file = await readPhotoCraftSource(value);
        if (file.size > 256 * 1024 * 1024) throw new Error('文件超过 256 MB，请拆分后导入');
        const result = await api.request('open', { name: file.name }, new Uint8Array(await file.arrayBuffer()));
        if (id) clearPhotoCraftSource(id);
        setNotice(result.warnings?.length ? result.warnings.join('；') : '图片已打开，原素材保持不变。');
    });
    useEffect(() => {
        if (!source || !ready || busy || handled.current === source.id) return;
        handled.current = source.id;
        void importSource(source.source, source.id);
    }, [source, ready, busy]);
    const onLoad = async () => {
        generationEpoch.current++;
        generation.document.replace(null, true);
        running.current = false; setBusy(false); setFilling(false); setFillPreview(null); setSelection(null); setDragging(false);
        setReady(false);
        setActions({ hasDocument: false, canUndo: false, canRedo: false });
        const api = (frame.current?.contentWindow as (Window & { atelier?: PhotoCraftBridge }) | null)?.atelier;
        if (!api) { setFailed(true); setNotice('本地 PS 引擎未正确载入，请检查安装文件。'); return; }
        bridge.current = api;
        api.saveFile = async (bytes, filename, mime) => {
            setNotice('正在选择导出位置…'); setFailed(false);
            try {
                const hint = await savePhotoCraftExport(bytes, filename, mime);
                if (alive.current && bridge.current === api) setNotice(hint || '已取消导出');
            } catch (error) {
                if (alive.current && bridge.current === api) { setFailed(true); setNotice(photoCraftErrorMessage(error)); }
            }
        };
        try { await api.ready; if (alive.current && bridge.current === api) setReady(true); }
        catch (error) { if (alive.current) { setFailed(true); setNotice(photoCraftErrorMessage(error)); } }
    };
    const language = getUiLanguage();
    useEffect(() => {
        if (!ready || !bridge.current) return;
        const colors = theme.vars as Record<string, string>;
        void bridge.current.request('theme', { dark: theme.isDark, language: language === 'en' ? 'en' : 'zh-hans', tokens: {
            chrome: editorTokens['--pc-chrome'],
            dock: editorTokens['--pc-chrome'],
            card: editorTokens['--pc-card'],
            canvas: editorTokens['--pc-canvas'],
            field: editorTokens['--pc-field'],
            card_border: editorTokens['--pc-border'],
            text: editorTokens['--pc-text-1'],
            text_dim: editorTokens['--pc-text-2'],
            text_faint: editorTokens['--pc-text-3'],
            icon: editorTokens['--pc-icon'],
            separator: editorTokens['--pc-border'],
            hover: editorTokens['--pc-hover'],
            pressed: editorTokens['--pc-pressed'],
            accent: editorTokens['--pc-text-1'] || (theme.isDark ? '#f5f5f7' : '#1d1d1f'),
            radius: 16,
        } }).catch(error => { setFailed(true); setNotice(photoCraftErrorMessage(error)); });
    }, [ready, theme, sidebarTheme.mode, language]);
    const save = (toCanvas: boolean) => run(async api => {
        if (isStorageTransactionActive()) throw new Error('存储目录正在切换，请稍后保存');
        const canvasId = getStudioActiveCanvasId();
        const result = await api.request('snapshot');
        const item = await storePhotoCraftResult(result);
        await persistHistoryToStorage([item], { force: true, requireSql: isTauriApp() });
        window.dispatchEvent(new Event(PHOTOCRAFT_RECORDS_CHANGED));
        setHistory(current => [item, ...current]);
        if (item._assetId) scheduleHistoryThumbnailSaveFromLocalAsset(item.id, setHistory, { assetId: item._assetId });
        await api.request('saved', { documentId: result.documentId, revision: result.revision });
        if (toCanvas) {
            if (canvasId !== getStudioActiveCanvasId()) throw new Error('已保存到素材历史；当前画布已切换，请从历史发送到目标画布。');
            if (!await onSendToCanvas([item])) throw new Error('已保存到素材历史，发送到画布未完成，请从历史重试。');
            goStudioCanvas();
        }
        setNotice(item.photoCraftCloudProject ? '图片和图层工程已保存到 PS 云端目录，可跨设备继续编辑。' : '图片和图层工程已保存，可从编辑记录继续编辑。');
    });
    const exportPsd = () => run(async api => {
        const result = await api.request('psd');
        const name = (result.name || 'Atelier-PS').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\r\n]/g, '_');
        const hint = await savePhotoCraftExport(new Uint8Array(result.image), `${name}.psd`, 'image/vnd.adobe.photoshop');
        setNotice(hint ? [hint, ...(result.warnings || [])].filter(Boolean).join('；') : '已取消导出');
    });
    const records = filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...history, ...older].filter(item => item.studioTool === 'photocraft').map(item => [item.id, item])).values()]))
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    const locked = !ready || busy;
    const command = (id: string) => {
        if (id === 'file.open') { input.current?.click(); return; }
        if (id === 'file.save') { void save(false); return; }
        void run(async api => { await api.request('command', { id }); frame.current?.contentDocument?.querySelector('canvas')?.focus(); });
    };
    return <section className="pc-workspace pc-editor" style={editorVars} aria-label={tUi('PS 图片编辑器')}>
        {generation.generationRunner}
        <div className="pc-menubar">
            <button type="button" className="pc-icon pc-back-btn" title={tUi('返回画布')} aria-label={tUi('返回画布')} onClick={goStudioCanvas}><ArrowLeft size={15} strokeWidth={1.75} /></button>
            <span className="pc-toolbar-divider pc-nav-divider" aria-hidden="true" />
            <PhotoCraftMenus disabled={locked} active={active} theme={editorVars}
                readMenus={async () => (await bridge.current!.request('menus')).menus || []} onCommand={command}
                onError={error => { setFailed(true); setNotice(photoCraftErrorMessage(error)); }} />
        <div className={`pc-status${failed ? ' is-error' : ''}`} role={failed ? 'alert' : 'status'}>
            <span className="pc-status-message">{notice || (!ready ? tUi('正在载入本地编辑器…') : tUi('图层 · 选区 · 画笔 · 调色 · PSD'))}</span>
            {failed && source && <button disabled={locked} onClick={() => openPhotoCraft(source.source)}>{tUi('重新导入')}</button>}
            {failed && !ready && <button onClick={() => { setNotice(''); setFailed(false); frame.current?.contentWindow?.location.reload(); }}>{tUi('重新载入')}</button>}
            <GitHubSourceLink repository="storytold/photocraft" />
            <span className="pc-version">PhotoCraft 0.20.2</span>
        </div>
            <div className="pc-actions pc-actions-end">
                <button disabled={locked} onClick={() => setPicker(true)} title={tUi('画布 / 历史')} aria-label={tUi('画布 / 历史')}><ImagePlus size={14} strokeWidth={1.75} /><span className="pc-action-label">{tUi('画布 / 历史')}</span></button>
                <button disabled={locked} onClick={() => { setRecordLimit(40); setShowHistory(value => !value); }} title={tUi('编辑记录')} aria-label={tUi('编辑记录')} aria-expanded={showHistory}><History size={14} strokeWidth={1.75} /><span className="pc-action-label">{tUi('编辑记录')}</span></button>
                <span className="pc-toolbar-divider" aria-hidden="true" />
                <div className="pc-segmented" role="group" aria-label={tUi('历史操作')}>
                    <button className="pc-icon" disabled={locked || !actions.canUndo} title={tUi('撤销')} aria-label={tUi('撤销')} onClick={() => void run(async api => { await api.request('undo'); })}><Undo2 size={14} strokeWidth={1.75} /></button>
                    <span className="pc-segmented-sep" aria-hidden="true" />
                    <button className="pc-icon" disabled={locked || !actions.canRedo} title={tUi('重做')} aria-label={tUi('重做')} onClick={() => void run(async api => { await api.request('redo'); })}><Redo2 size={14} strokeWidth={1.75} /></button>
                </div>
                <span className="pc-toolbar-divider" aria-hidden="true" />
                <button disabled={locked || !actions.hasDocument} onClick={() => void exportPsd()} title={tUi('导出 PSD')} aria-label="PSD"><Download size={14} strokeWidth={1.75} /><span className="pc-action-label">PSD</span></button>
                <button disabled={locked || !actions.hasDocument} onClick={() => void save(false)} title={tUi('保存')} aria-label={tUi('保存')}><Save size={14} strokeWidth={1.75} /><span className="pc-action-label">{tUi('保存')}</span></button>
                <button className="pc-primary" disabled={locked || !actions.hasDocument} onClick={() => void save(true)}><Send size={13} strokeWidth={1.85} />{tUi('保存到画布')}</button>
            </div>
        </div>
        <input ref={input} type="file" hidden accept="image/*,.psd,.psb,.pcraft,.ora,.xcf,.kra,.tif,.tiff" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importSource({ file }); }} />
        <div className="pc-stage" aria-busy={!ready || busy}>
            <iframe ref={frame} tabIndex={busy ? -1 : 0} src={`${import.meta.env.BASE_URL}photocraft/index.html`} title={tUi('PhotoCraft 图层编辑区')} onLoad={() => void onLoad()} allow="clipboard-read; clipboard-write; fullscreen" />
            {busy && <div className={`pc-busy${filling ? ' is-filling' : ''}`}>
                {filling ? selection && <PhotoCraftFillProgress selection={selection} preview={fillPreview} progress={fillProgress} />
                    : <span role="status"><Loader2 size={16} className="motion-spin" />{tUi('正在处理…')}</span>}
            </div>}
            <PhotoCraftFillBar history={history} getCanvasNodes={getCanvasNodes} selection={selection} dragging={dragging} busy={busy} ready={ready} active={active} isDark={theme.isDark} models={apiConfigs}
                progress={fillProgress} notice={notice} failed={failed} onCommand={command} onGenerate={fill} />
        </div>

        {active && picker && <Suspense fallback={null}><AssetPicker title={tUi('选择要在 PS 中编辑的图片')} kind="image" history={history} getCanvasNodes={getCanvasNodes} onClose={() => setPicker(false)} onUpload={() => { setPicker(false); input.current?.click(); }} onPick={file => { setPicker(false); void importSource({ file }); }} onPickAsset={asset => { setPicker(false); void importSource({ asset }); }} /></Suspense>}
        {active && showHistory && <div className="pc-history" role="dialog" aria-label={tUi('PS 编辑记录')}><header><strong>{tUi('编辑记录')}</strong><button className="pc-icon" aria-label={tUi('关闭编辑记录')} onClick={() => setShowHistory(false)}><X size={16} /></button></header>
            <p>{tUi('点击继续编辑图层；预览图片也保存在素材管理中。')}</p>
            <div className="pc-history-grid">{records.slice(0, recordLimit).map(item => <button key={item.id} disabled={locked} title={item.prompt} aria-label={tUi('继续编辑：{0}', item.prompt)} onClick={() => { setShowHistory(false); openPhotoCraftHistory(item); }}>
                <StudioGenerationMedia entry={studioHistoryImageEntry(item)} /><span className="pc-history-title">{item.prompt}</span><small>{item.width} × {item.height}</small>
            </button>)}</div>
            {!records.length && <p>{tUi('还没有保存过的编辑记录')}</p>}
            {records.length > recordLimit && <button className="pc-history-more" onClick={() => setRecordLimit(value => value + 40)}>{tUi('显示更多')}</button>}
        </div>}
    </section>;
}
