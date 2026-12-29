import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, History, RefreshCw, Trash2, X } from 'lucide-react';
import { StudioGenerationMedia, studioHistoryImageEntry } from '../../app/studioShell/StudioGenerationMedia';
import { subscribeHistorySqliteWrites } from '../../utils/historySqlite';
import { clearSketchHistory, readSketchHistory, SKETCH_PAGE_SIZE, type SketchHistoryPage, type SketchImage } from './sketchHistory';

const imageTime = (item: SketchImage) => {
    const at = item.timestamp || item.startTime;
    return at ? new Date(at).toLocaleString('zh-CN', { hour12: false }) : item.time;
};

export default function SketchHistoryDialog({ remembered, onCleared, onClose }: {
    remembered: boolean; onCleared: (ids: string[]) => void; onClose: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [offset, setOffset] = useState(0), [revision, refresh] = useState(0);
    const [page, setPage] = useState<SketchHistoryPage | null>(null), [image, setImage] = useState<SketchImage | null>(null);
    const [confirm, setConfirm] = useState(false), [clearing, setClearing] = useState(false), [loading, setLoading] = useState(true);
    const [error, setError] = useState(''), [notice, setNotice] = useState('');
    useEffect(() => {
        const el = dialog.current!;
        el.showModal();
        // A paint may finish on a background canvas while this dialog is open.
        let timer = 0;
        const stop = subscribeHistorySqliteWrites(items => {
            if (!timer && items.some(i => i.type === 'image' && i.status === 'completed' && i.sourceNodeId?.startsWith('sketch-ui-'))) {
                timer = window.setTimeout(() => { timer = 0; refresh(n => n + 1); }, 350);
            }
        });
        return () => { el.close(); stop(); window.clearTimeout(timer); };
    }, []);
    useEffect(() => {
        let live = true;
        setLoading(true); setError('');
        readSketchHistory(offset).then(p => {
            if (!live) return;
            if (offset > 0 && !p.items.length) { setOffset(0); return; }
            setPage(p);
        }).catch(e => { if (live) { setError(String(e)); setPage(null); } })
            .finally(() => { if (live) setLoading(false); });
        return () => { live = false; };
    }, [offset, revision]);
    async function clear() {
        if (clearing) return;
        setClearing(true); setError('');
        try {
            const ids = await clearSketchHistory();
            onCleared(ids); setOffset(0); setImage(null); setConfirm(false);
            setPage({ items: [], total: 0, hasMore: false }); refresh(n => n + 1);
            setNotice(`已清除 ${ids.length} 条图片记录。任务文件和 PSD 已保留。`);
        } catch (e) { setError(String(e)); }
        finally { setClearing(false); }
    }
    return <dialog ref={dialog} className="sku-history" aria-labelledby="sku-history-title"
        onCancel={e => { e.preventDefault(); if (!clearing) { if (confirm) setConfirm(false); else if (image) setImage(null); else onClose(); } }}>
        <header><History size={19}/><div><h2 id="sku-history-title">生成历史</h2><small>UI 草图精绘 · Atelier SQL 图片历史</small></div>
            <button aria-label="刷新生成历史" disabled={clearing} onClick={() => refresh(n => n + 1)}><RefreshCw size={14}/></button>
            <button aria-label="关闭生成历史" disabled={clearing} onClick={onClose}><X size={14}/></button></header>
        <div className="sku-history-body">
            {error && <p role="alert" className="sku-history-error">{error}</p>}
            {image ? <><button onClick={() => setImage(null)}><ChevronLeft size={14}/>返回图片列表</button>
                <div className="sku-history-preview"><StudioGenerationMedia entry={studioHistoryImageEntry(image)} large/></div>
                <strong>{image.sketchLayer}</strong><p>{image.sketchTitle} · {image.modelName} · {imageTime(image)}</p></> :
            page?.items.length ? <div className="sku-gallery">{page.items.map(item => <button key={item.id} onClick={() => setImage(item)}>
                <div><StudioGenerationMedia entry={studioHistoryImageEntry(item)} thumbnailOnly/></div>
                <strong>{item.sketchLayer}</strong><small>{item.sketchTitle} · {item.modelName}</small><small>{imageTime(item)}</small>
            </button>)}</div> : !error && <div className="sku-history-empty"><History size={26}/><strong>{loading ? '正在读取 SQL 历史…' : '还没有精绘图片'}</strong>
                <p>完成绘画后，图层原图和重画版本会出现在这里。草图、参考图和试拼预览不会计入。</p></div>}
        </div>
        {confirm ? <div className="sku-clear-confirm" role="alert">
            <strong>清除本工具所有任务的生成历史？</strong>
            <p>将从全局 SQL 历史移除已完成的精绘图片记录，并忘记上次打开的任务。当前任务、画布节点、图片文件和导出的 PSD 都会保留。</p>
            <div><button autoFocus disabled={clearing} onClick={() => setConfirm(false)}>取消</button><button disabled={clearing} className="sku-danger" onClick={clear}>{clearing ? '正在清除…' : '确认清除'}</button></div>
        </div> : <footer><span role="status">{notice || (page ? `共 ${page.total} 张图片` : '')}</span>
            {!image && page && (offset > 0 || page.hasMore) && <><button aria-label="上一页" disabled={!offset || loading} onClick={() => setOffset(n => Math.max(0, n - SKETCH_PAGE_SIZE))}><ChevronLeft size={14}/></button>
                <span>{Math.floor(offset / SKETCH_PAGE_SIZE) + 1} / {Math.ceil(page.total / SKETCH_PAGE_SIZE)}</span>
                <button aria-label="下一页" disabled={!page.hasMore || loading} onClick={() => setOffset(n => n + SKETCH_PAGE_SIZE)}><ChevronRight size={14}/></button></>}
            <button className="sku-clear" disabled={!page || (!page.total && !remembered)} onClick={() => setConfirm(true)}><Trash2 size={14}/>清除历史</button>
        </footer>}
    </dialog>;
}
