import { lazy, Suspense, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Download, Grid3X3, History, ImagePlus, Loader2, Maximize2, RotateCcw, Save, Search, Send, Upload, X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { computeTileSize, TILE_FS_BASE_EDGE, TILE_FS_MIN_EDGE, TILE_FS_MIN_SCALE, TILE_FS_MAX_SCALE, nextTileWheelScale, liftTileViewToOriginalPixels, tileCssBackgroundImage, type TileScene, type TileExportView } from '../../utils/tileNodeLogic';
import { exportTilePatternSourceBlob } from '../../utils/tileNodeExport';
import { loadAllHistoryPages } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../../utils/mediaHostingOss';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { scheduleHistoryThumbnailSave } from '../../utils/scheduleHistoryThumbnailSave';
import { downloadLightboxToUserFolder } from '../../utils/lightboxDownload';
import { ImageTileFullscreen } from '../../components/nodes/ImageTileFullscreen';
import { StudioReferenceDeck } from './StudioReferenceDeck';
import { StudioGenerationMedia } from './StudioGenerationMedia';
import { goStudioCanvas } from './studioShellStore';
import { storeTileResult } from './studioImageTile';
import './studioGeneration.css';
import './studioMotionControl.css';
import './studioImageTile.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const AssetPicker = lazy(() => import('./StudioMotionAssetPicker'));
export default function StudioImageTileWorkspace({ host, history, setHistory, getCanvasNodes, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage();
    const [scenes, setScenes] = useState<TileScene[]>([]);
    const [activeId, setActiveId] = useState('');
    const [scale, setScale] = useState(1);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const [bounds, setBounds] = useState({ width: 1, height: 1 });
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(false);
    const [notice, setNotice] = useState('');
    const [picker, setPicker] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [older, setOlder] = useState<HistoryItem[]>([]);
    const [query, setQuery] = useState('');
    const [limit, setLimit] = useState(40);
    const [storageRevision, setStorageRevision] = useState(0);
    const [preview, setPreview] = useState<HistoryItem | null>(null);
    const stage = useRef<HTMLDivElement>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
    const running = useRef(false);
    const importing = useRef(false);
    const mounted = useRef(true);
    const ownedUrls = useRef(new Set<string>());
    const active = scenes.find(scene => scene.id === activeId) || scenes[0];
    const size = computeTileSize(active, TILE_FS_BASE_EDGE, TILE_FS_MIN_EDGE, TILE_FS_BASE_EDGE);
    const view: TileExportView = { ...bounds, tileW: Math.round(size.width * scale), tileH: Math.round(size.height * scale), origin: offset };
    const outputSize = liftTileViewToOriginalPixels(view, active?.width || 1, active?.height || 1);
    const locked = busy || loading;
    const reset = () => { setScale(1); setOffset({ x: 0, y: 0 }); drag.current = null; };
    const select = (id: string) => { if (locked) return; setActiveId(id); reset(); };
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; for (const url of ownedUrls.current) URL.revokeObjectURL(url); ownedUrls.current.clear(); };
    }, []);
    useEffect(() => { if (!host) { setFullscreen(false); setPicker(false); setPreview(null); drag.current = null; } }, [host]);
    useEffect(() => {
        const element = stage.current;
        if (!element) return;
        const observer = new ResizeObserver(() => setBounds({ width: element.clientWidth, height: element.clientHeight }));
        observer.observe(element);
        const wheel = (event: WheelEvent) => { event.preventDefault(); event.stopPropagation(); if (!running.current && !importing.current) setScale(value => nextTileWheelScale(value, event.deltaY)); };
        element.addEventListener('wheel', wheel, { passive: false });
        return () => { observer.disconnect(); element.removeEventListener('wheel', wheel); };
    }, [host, active?.id]);
    useEffect(() => {
        let alive = true;
        void loadAllHistoryPages({ mediaType: 'image' }).then(result => { if (alive) setOlder(result.items.filter(item => item.studioTool === 'tile')); })
            .catch(() => { if (alive) setNotice('较早的导出记录读取失败，当前工作台仍可使用。'); });
        const changed = () => setStorageRevision(value => value + 1);
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, changed);
        return () => { alive = false; window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, changed); };
    }, []);
    useEffect(() => {
        if (!preview) return;
        const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setPreview(null); };
        window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
    }, [preview]);
    const records = useMemo(() => {
        const merged = new Map(older.map(item => [item.id, item]));
        history.forEach(item => { if (item.studioTool === 'tile') merged.set(item.id, item); });
        return filterHistoryByCurrentStorageMode([...merged.values()]).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    }, [older, history, storageRevision]);
    const visible = records.filter(item => (item.prompt || '').toLowerCase().includes(query.toLowerCase()));
    const addFiles = async (files: File[]) => {
        if (running.current || importing.current || !files.length) return;
        importing.current = true; setLoading(true); setNotice('');
        const added: TileScene[] = [];
        let failed = 0;
        for (const file of files) {
            if (!file.type.startsWith('image/')) { failed++; continue; }
            const url = URL.createObjectURL(file);
            try {
                const image = new Image();
                await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('图片读取失败')); image.src = url; });
                if (!mounted.current) { URL.revokeObjectURL(url); continue; }
                ownedUrls.current.add(url);
                added.push({ id: crypto.randomUUID(), url, label: file.name, width: image.naturalWidth, height: image.naturalHeight });
            } catch { URL.revokeObjectURL(url); failed++; }
        }
        if (mounted.current) {
            setScenes(current => [...current, ...added]);
            if (added.length) { setActiveId(added[0].id); reset(); }
            setNotice(failed ? `${failed} 个文件无法作为贴图读取，其他图片已保留。` : ''); setLoading(false);
        }
        importing.current = false;
    };
    const remove = (scene: TileScene) => {
        if (locked) return;
        setScenes(current => current.filter(item => item.id !== scene.id));
        if (active?.id === scene.id) { setActiveId(''); reset(); }
        if (ownedUrls.current.delete(scene.url)) URL.revokeObjectURL(scene.url);
    };
    const download = async (item: HistoryItem) => {
        const result = await downloadLightboxToUserFolder(item.originalUrl || item.url, `${item.prompt || '图片平铺'}-${item.id}.png`, 'image', { assetId: item._assetId });
        setNotice(result.ok ? result.hint : result.error || '下载未完成');
    };
    const send = async (item: HistoryItem) => {
        if (onSendToCanvas && await onSendToCanvas([item]) !== false) goStudioCanvas();
    };
    const exportView = async (action: 'save' | 'download' | 'canvas', snapshot = view) => {
        if (!active || running.current || importing.current) return;
        if (isStorageTransactionActive()) { setNotice('存储位置正在变更，请稍后再导出。'); return; }
        running.current = true; setBusy(true); setNotice('正在按原图像素生成平铺图片…');
        try {
            const blob = await exportTilePatternSourceBlob(active.url, snapshot);
            const raster = liftTileViewToOriginalPixels(snapshot, active.width || 1, active.height || 1);
            const item = await storeTileResult(blob, active.label, raster);
            setHistory(current => [item, ...current]);
            scheduleHistoryThumbnailSave(item.id, item.url, setHistory);
            setNotice(`已保存到导出历史 · ${raster.width} × ${raster.height}`);
            if (action === 'download') await download(item);
            if (action === 'canvas') await send(item);
        } catch (error) { setNotice(error instanceof Error ? error.message : '导出失败，请重试。'); }
        finally { running.current = false; setBusy(false); }
    };
    const useHistory = async (item: HistoryItem, action: 'download' | 'canvas') => {
        if (running.current) return; running.current = true; setBusy(true);
        try { if (action === 'download') await download(item); else await send(item); }
        catch (error) { setNotice(error instanceof Error ? error.message : '操作未完成'); }
        finally { running.current = false; setBusy(false); }
    };
    const media = (item: HistoryItem) => ({ id: item.id, createdAt: item.timestamp || 0, mediaType: 'image' as const, content: item.url || '', originalUrl: item.originalUrl || item._ossRemoteUrl || item.url || '', thumbnailUrl: item.thumbnailUrl || '', assetId: item._assetId, generatedImages: [] });
    return host && createPortal(<section className={`studio-motion studio-tile${showHistory ? ' has-history' : ''}`} aria-label={tUi("图片平铺工作区")} onDragOver={e => { e.preventDefault(); e.stopPropagation(); }} onDrop={e => { e.preventDefault(); e.stopPropagation(); void addFiles(Array.from(e.dataTransfer.files)); }}>
        <header className="motion-header"><button className="motion-icon" aria-label={tUi("返回工具")} onClick={onBack}><ArrowLeft size={18} /></button><div><small>{tUi("工具箱 / 图片创作")}</small><h1>{tUi("图片平铺")}</h1><p>{tUi("让一张贴图，铺成完整的画面。")}</p></div><button className="motion-history-toggle" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}><History size={16} />{tUi("导出历史")}<span>{records.length || ''}</span></button></header>
        <main className="motion-main">
            <div className="st-stage-wrap">{!active ? <div className="motion-empty"><div className="motion-empty-mark"><Grid3X3 size={28} strokeWidth={1.3} /></div><h2>{tUi("从一块纹理，到无限延伸")}</h2><p>{tUi("放入图片，检查重复效果与拼接边缘。")}<br />{tUi("拖动画面、调整大小，再把当前构图带回画布。")}</p><button className="st-add" disabled={locked} onClick={() => setPicker(true)}><ImagePlus size={17} />{tUi("选择贴图")}</button><small>{tUi("本地上传 · 生成历史 · 当前画布")}</small></div> : <>
                <div className="st-stage-heading"><div><strong>{tUi(active.label)}</strong><span>{active.width} × {active.height}{tUi(" 原图")}</span></div><button className="motion-icon" aria-label={tUi("全屏预览")} disabled={locked} onClick={() => setFullscreen(true)}><Maximize2 size={16} /></button></div>
                <div ref={stage} className="st-stage" aria-label={tUi("平铺预览，拖拽平移，滚轮缩放")} style={{ backgroundImage: tileCssBackgroundImage(active.url), backgroundSize: `${view.tileW}px ${view.tileH}px`, backgroundPosition: `${offset.x}px ${offset.y}px` }}
                    onPointerDown={e => { if (locked || e.button !== 0) return; e.preventDefault(); drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }; e.currentTarget.setPointerCapture(e.pointerId); }}
                    onPointerMove={e => { if (drag.current) setOffset({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y }); }}
                    onPointerUp={e => { drag.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }} />
            </>}</div>
            <div className="motion-compose-wrap st-compose-wrap"><StudioReferenceDeck items={scenes.map(scene => ({ id: scene.id, title: scene.label, label: scene.id === active?.id ? '当前贴图' : scene.label, preview: <img src={scene.url} alt="" />, details: <span>{scene.width} × {scene.height}</span>, selectLabel: `切换贴图：${scene.label}`, removeLabel: `移除贴图：${scene.label}`, onSelect: () => select(scene.id), onRemove: () => remove(scene) }))} disabled={locked} onAdd={() => setPicker(true)} />
                <div className="motion-composer st-composer"><div className="st-compose-copy"><Grid3X3 size={20} /><div><strong>{active ? tUi("导出当前构图") : tUi("选择图片，开始平铺")}</strong><p>{active ? tUi("预计 {0} × {1} PNG · 保留原图细节，最长边不超过 8192 px", outputSize.width, outputSize.height) : tUi("可添加多张图片切换预览，导出结果与预览构图保持一致。")}</p></div></div><div className="motion-toolbar"><button className="motion-icon" aria-label={tUi("本地上传贴图")} title={tUi("本地上传")} disabled={locked} onClick={() => fileInput.current?.click()}><Upload size={17} /></button><button className="motion-icon" aria-label={tUi("从素材选择贴图")} title={tUi("历史与画布素材")} disabled={locked} onClick={() => setPicker(true)}><ImagePlus size={17} /></button><span className="st-local">{tUi("本地平铺")}</span><div className="st-actions"><button disabled={!active || locked} onClick={() => void exportView('save')}><Save size={14} />{tUi("保存结果")}</button><button disabled={!active || locked} onClick={() => void exportView('download')}><Download size={14} />{tUi("下载 PNG")}</button>{onSendToCanvas && <button className="st-send" disabled={!active || locked} onClick={() => void exportView('canvas')}><Send size={14} />{tUi("发送到画布")}</button>}</div></div></div>
                <div className="motion-dock st-dock"><label>{tUi("贴图大小")}<input aria-label={tUi("贴图缩放")} type="range" min={TILE_FS_MIN_SCALE} max={TILE_FS_MAX_SCALE} step={.01} value={scale} disabled={!active || locked} onChange={e => setScale(Number(e.target.value))} /><output>{Math.round(scale * 100)}%</output></label><button disabled={!active || locked} onClick={reset}><RotateCcw size={13} />{tUi("重置视图")}</button><span>{tUi("拖拽平移 · 滚轮缩放")}</span></div>
                <div className="st-notice" role="status">{(busy || loading) && <Loader2 size={12} className="motion-spin" />}{loading ? tUi("正在读取贴图…") : notice || (active ? tUi("{0} 张贴图 · 当前构图按原图像素导出", scenes.length) : tUi("也可以直接把图片拖入工作台"))}</div>
            </div>
        </main>
        {showHistory && <aside className="sg-asset-sidebar motion-history" aria-label={tUi("平铺导出历史")}><div className="sg-asset-picker-head"><strong>{tUi("导出历史")}</strong><button className="motion-icon" aria-label={tUi("关闭导出历史")} onClick={() => setShowHistory(false)}><X size={16} /></button></div><label className="sg-asset-search"><Search size={14} /><input aria-label={tUi("搜索平铺历史")} placeholder={tUi("搜索贴图名称")} value={query} onChange={e => { setQuery(e.target.value); setLimit(40); }} /></label><p className="sg-muted">{tUi("保留导出时的构图，可再次下载或发送。")}</p><div className="sg-asset-scroll"><div className="st-history-grid">{visible.slice(0, limit).map(item => <article key={item.id}><button className="st-history-thumb" aria-label={tUi("查看平铺：{0}", item.prompt)} onClick={() => setPreview(item)}><StudioGenerationMedia entry={media(item)} /></button><p>{item.prompt}</p><small>{item.width} × {item.height}</small><div><button disabled={busy} aria-label={tUi("下载平铺：{0}", item.prompt)} onClick={() => void useHistory(item, 'download')}><Download size={13} />{tUi("下载")}</button>{onSendToCanvas && <button disabled={busy} aria-label={tUi("发送平铺：{0}", item.prompt)} onClick={() => void useHistory(item, 'canvas')}><Send size={13} />{tUi("画布")}</button>}</div></article>)}</div>{!visible.length && <p className="st-history-empty">{query ? tUi("没有匹配的记录") : tUi("导出的平铺图片会保留在这里")}</p>}{visible.length > limit && <button className="sg-load-more" onClick={() => setLimit(value => value + 40)}>{tUi("显示更多")}</button>}</div></aside>}
        <input ref={fileInput} hidden multiple type="file" accept="image/*" aria-label={tUi("上传平铺图片")} onChange={e => { void addFiles(Array.from(e.target.files || [])); e.target.value = ''; }} />
        {picker && <Suspense fallback={<div className="motion-upload-backdrop">{tUi("正在打开素材…")}</div>}><AssetPicker title={tUi("选择平铺贴图")} kind="image" history={history} getCanvasNodes={getCanvasNodes} onClose={() => setPicker(false)} onUpload={() => { setPicker(false); fileInput.current?.click(); }} onPick={file => { setPicker(false); void addFiles([file]); }} /></Suspense>}
        {fullscreen && active && <ImageTileFullscreen title={tUi("图片平铺")} scenes={scenes} sceneIndex={scenes.indexOf(active)} displayUrl={active.url} onClose={() => setFullscreen(false)} onSelectScene={index => select(scenes[index].id)} onDownload={snapshot => void exportView('download', snapshot)} />}
        {preview && <div className="st-preview" role="dialog" aria-modal="true" aria-label={tUi("平铺结果预览")} onClick={e => { if (e.target === e.currentTarget) setPreview(null); }}><div><header><strong>{preview.prompt}</strong><button className="motion-icon" aria-label={tUi("关闭平铺预览")} onClick={() => setPreview(null)}><X size={18} /></button></header><StudioGenerationMedia entry={media(preview)} large /><footer><span>{preview.width} × {preview.height} PNG</span><button disabled={busy} onClick={() => void useHistory(preview, 'download')}><Download size={14} />{tUi("下载")}</button>{onSendToCanvas && <button disabled={busy} onClick={() => void useHistory(preview, 'canvas')}><Send size={14} />{tUi("发送到画布")}</button>}</footer></div></div>}
    </section>, host);
}
