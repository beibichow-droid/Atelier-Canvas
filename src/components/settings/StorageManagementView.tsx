import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Image as ImageIcon, LayoutGrid, List, Loader2, Music2, RefreshCw, Search, ShieldCheck, Trash2, Video, X } from 'lucide-react';
import type { HistoryItem } from '../../types';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, getMediaHostingProvider, getMediaHostingProviderDisplayName, loadMediaHostingOssConfig } from '../../utils/mediaHostingOss';
import { STORAGE_CATEGORIES, deleteStorageSelection, isStorageScanCurrent, scanStorage, type StorageArea, type StorageCategory, type StorageEntry, type StorageScan } from '../../utils/storageManagement';
import { clearStorageMediaPreviews, storageMediaKind, storagePreviewEntry, storagePreviewIndex } from '../../utils/storageCloudPreview';
import { CustomModelSelect } from '../panels/settings/CustomModelSelect';
import type { NodeDropdownActive } from '../UI/NodeParamDropdown';
import { formatBytesForStorage } from './useStorageSettings';
import { storageManagementError } from './storageManagementError';
import { StorageMediaPreview } from './StorageMediaPreview';
import { StorageDownloadButton } from './StorageDownloadButton';
import './storageManagement.css';

const PAGE_SIZE = 100;
const fileName = (path: string) => path.replace(/\\/g, '/').split('/').pop() || path;
// 只缓存本次运行的两份盘点，切换设置页也能复用；删除时仍由底层重新扫描。
const savedScans: Partial<Record<StorageArea, StorageScan>> = {};
let lastArea: StorageArea = 'local';
const MEDIA_FILTERS = [{ id: 'all', label: '全部', icon: LayoutGrid }, { id: 'image', label: '图片', icon: ImageIcon }, { id: 'video', label: '视频', icon: Video }, { id: 'audio', label: '音频', icon: Music2 }] as const;

export function StorageManagementView({ history = [], active = true, isDark = true, gallery = false }: { history?: HistoryItem[]; active?: boolean; isDark?: boolean; gallery?: boolean }) {
    const [area, setArea] = useState<StorageArea>(lastArea);
    const [result, setResult] = useState<StorageScan | null>(null);
    const [category, setCategory] = useState<StorageCategory | null>(gallery ? 'media' : null);
    const [busy, setBusy] = useState<'scan' | 'delete' | null>(null);
    const [progress, setProgress] = useState('');
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [query, setQuery] = useState('');
    const [age, setAge] = useState('0');
    const [status, setStatus] = useState('all');
    const [sort, setSort] = useState('size');
    const [mediaType, setMediaType] = useState('all');
    const [viewMode, setViewMode] = useState<'list' | 'grid'>(gallery ? 'grid' : 'list');
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [page, setPage] = useState(0);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [confirming, setConfirming] = useState(false);
    const [providerName, setProviderName] = useState(() => getMediaHostingProviderDisplayName(getMediaHostingProvider()));
    const controller = useRef<AbortController | null>(null);
    const operation = useRef(0);
    const deleting = useRef(false);
    const mounted = useRef(true);
    const dialog = useRef<HTMLDialogElement>(null);
    const section = useRef<HTMLElement>(null);
    const historyRef = useRef(history);
    historyRef.current = history;

    useEffect(() => {
        mounted.current = true;
        const reset = (event: Event) => {
            const cloudOnly = event.type === MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT;
            delete savedScans.cloud;
            if (!cloudOnly) delete savedScans.local;
            clearStorageMediaPreviews();
            setProviderName(getMediaHostingProviderDisplayName(getMediaHostingProvider()));
            if (cloudOnly && lastArea !== 'cloud') return;
            controller.current?.abort(); operation.current++;
            setResult(null); setSelected(new Set()); setConfirming(false);
            if (!deleting.current) setBusy(null);
        };
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, reset);
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        return () => {
            mounted.current = false;
            controller.current?.abort(); operation.current++;
            window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, reset);
            window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        };
    }, []);

    useEffect(() => {
        if (!active) return;
        const cached = savedScans[area];
        if (!cached) return;
        const id = operation.current;
        let disposed = false;
        void isStorageScanCurrent(cached).then(current => {
            if (disposed || id !== operation.current) return;
            if (current) setResult(cached);
            else { delete savedScans[area]; setResult(null); }
        }).catch(() => { if (!disposed && id === operation.current) { delete savedScans[area]; setResult(null); } });
        return () => { disposed = true; };
    }, [area, active]);

    useEffect(() => { if (!active) { setActiveDropdown(null); if (!deleting.current) { controller.current?.abort(); operation.current++; setBusy(null); } } }, [active]);
    useEffect(() => { if (confirming) dialog.current?.showModal(); else dialog.current?.close(); }, [confirming]);
    useEffect(() => { setPage(0); setSelected(new Set()); }, [query, age, status, sort, category, mediaType]);
    useEffect(() => {
        if (gallery) section.current?.closest('.studio-storage-body')?.scrollTo({ top: 0 });
    }, [gallery, page, area, category, mediaType, query, age, status, sort]);

    const stats = useMemo(() => STORAGE_CATEGORIES.map(item => {
        const entries = result?.entries.filter(entry => entry.category === item.id) || [];
        return { ...item, count: entries.length, size: entries.reduce((sum, entry) => sum + entry.size, 0) };
    }), [result]);
    const total = stats.reduce((sum, item) => sum + item.size, 0);
    const matching = useMemo(() => {
        const threshold = Number(age) ? Date.now() - Number(age) * 86400000 : Infinity;
        const needle = query.trim().toLocaleLowerCase();
        return (result?.entries || []).filter(entry => entry.category === category && entry.modified < threshold &&
            (!needle || entry.path.toLocaleLowerCase().includes(needle)) && (status === 'all' || (status === 'cleanable' ? !entry.reason : !!entry.reason)))
            .sort((a, b) => sort === 'size' ? b.size - a.size : a.modified - b.modified);
    }, [result, category, query, age, status, sort]);
    const filtered = useMemo(() => mediaType === 'all' ? matching : matching.filter(entry => storageMediaKind(entry.path) === mediaType), [matching, mediaType]);
    useEffect(() => { setPage(value => Math.min(value, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1))); }, [filtered.length]);
    const mediaCounts = useMemo(() => MEDIA_FILTERS.map(item => ({ ...item, count: item.id === 'all' ? matching.length : matching.filter(entry => storageMediaKind(entry.path) === item.id).length })), [matching]);
    const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    const selectable = visible.filter(entry => !entry.reason);
    const selectedEntries = useMemo(() => (result?.entries || []).filter(entry => selected.has(entry.path)), [result, selected]);
    const selectedSize = selectedEntries.reduce((sum, entry) => sum + entry.size, 0);
    const previewIndex = useMemo(() => storagePreviewIndex(result?.entries || []), [result]);

    const runScan = async (target = area) => {
        if (deleting.current || !mounted.current) return;
        controller.current?.abort();
        const abort = new AbortController(); controller.current = abort;
        const id = ++operation.current;
        setBusy('scan'); setError(''); setMessage('');
        setSelected(new Set()); setConfirming(false);
        try {
            const scan = await scanStorage(target, { history: historyRef.current, signal: abort.signal, onProgress: text => { if (id === operation.current) setProgress(text); } });
            if (id === operation.current) { savedScans[target] = scan; setResult(scan); setPage(0); }
        } catch (failure) {
            if (id === operation.current) {
                if (abort.signal.aborted) setMessage('扫描已取消，未删除任何文件。');
                else setError(storageManagementError(failure));
            }
        } finally { if (id === operation.current) { setBusy(null); setProgress(''); } }
    };

    const switchArea = (next: StorageArea) => {
        if (deleting.current || next === area) return;
        controller.current?.abort(); operation.current++;
        lastArea = next;
        setArea(next); setBusy(null); setResult(null); setCategory(gallery ? 'media' : null); setSelected(new Set()); setError(''); setMessage(''); setProgress('');
    };

    const cancelScan = () => {
        controller.current?.abort(); operation.current++;
        setBusy(null); setProgress(''); setMessage('扫描已取消，未删除任何文件。');
    };

    const remove = async () => {
        if (!result || !selectedEntries.length || deleting.current) return;
        delete savedScans[area];
        deleting.current = true; setConfirming(false); setBusy('delete'); setError(''); setMessage('');
        const abort = new AbortController(); controller.current = abort;
        try {
            const outcome = await deleteStorageSelection(result, selectedEntries, { history: historyRef.current, signal: abort.signal, onProgress: setProgress });
            if (await isStorageScanCurrent(outcome.snapshot)) {
                savedScans[area] = outcome.snapshot;
                if (mounted.current) setResult(outcome.snapshot);
            }
            if (mounted.current) {
                setMessage(`已删除 ${outcome.deleted.length} 项${outcome.failed.length ? `，${outcome.failed.length} 项未删除` : ''}，列表已更新。`);
                if (outcome.warning) setError(outcome.warning);
            }
        } catch (failure) { if (mounted.current) setError(storageManagementError(failure)); }
        finally { deleting.current = false; if (mounted.current) { setBusy(null); setProgress(''); setSelected(new Set()); } }
    };

    const toggle = (entry: StorageEntry) => {
        if (busy || entry.reason) return;
        setSelected(before => {
            const next = new Set(before);
            if (next.has(entry.path)) next.delete(entry.path);
            else if (next.size < 500) next.add(entry.path);
            return next;
        });
    };

    const feedback = <>
        {busy && <div className="storage-progress" role="status"><Loader2 size={14} className="animate-spin" />{progress || '正在处理…'}</div>}
        {message && <p className="storage-message" role="status">{message}</p>}
        {error && <p className="storage-warning" role="alert">{error}</p>}
    </>;

    return (
        <section ref={section} className={`storage-manager${gallery ? ' storage-manager-gallery' : ''}`} aria-label="存储空间管理" aria-busy={!!busy}>
            <div className="storage-tabs" role="tablist" aria-label="存储位置">
                <button id="storage-tab-local" type="button" role="tab" aria-selected={area === 'local'} aria-controls="storage-panel" disabled={busy === 'delete'} onClick={() => switchArea('local')}>此设备</button>
                <button id="storage-tab-cloud" type="button" role="tab" aria-selected={area === 'cloud'} aria-controls="storage-panel" disabled={busy === 'delete'} onClick={() => switchArea('cloud')}>{providerName}存档</button>
            </div>
            <div id="storage-panel" role="tabpanel" aria-labelledby={`storage-tab-${area}`}>
                <div className="storage-heading-row">
                    <div>
                        <h3>{category ? STORAGE_CATEGORIES.find(item => item.id === category)?.label : area === 'local' ? '本地资源与存档' : `${providerName}存储空间`}</h3>
                        {!category && <div className="storage-total">{result ? formatBytesForStorage(total) : '尚未扫描'}{result && <small>已扫描文件占用</small>}</div>}
                    </div>
                    <div className="storage-actions">
                        {category && <button type="button" className="storage-button" onClick={() => { setCategory(null); setSelected(new Set()); }} disabled={!!busy}><ArrowLeft size={14} />返回</button>}
                        {busy === 'scan' ? <button type="button" className="storage-button" onClick={cancelScan}><X size={14} />取消扫描</button> : <button type="button" className="storage-button" disabled={!!busy} onClick={() => void runScan()}><RefreshCw size={14} />{result ? '重新扫描' : '扫描存储'}</button>}
                    </div>
                </div>
                <p className="storage-description">{area === 'local' ? '按实际文件分类。项目、原始导入和正在使用的素材保留。' : '核对当前缓存目录内全部本地项目与当前存储空间的云端项目记录。七牛云旧目录中未被引用的旧媒体也可勾选清理，项目文件保留。'}</p>
                {!category ? <>
                    {result && total > 0 && <div className="storage-meter" role="img" aria-label={stats.filter(item => item.count).map(item => `${item.label} ${formatBytesForStorage(item.size)}`).join('，')}>
                        {stats.filter(item => item.size > 0).map(item => <button key={item.id} type="button" className={`storage-segment storage-color-${item.id}`} style={{ flexGrow: item.size }} aria-label={`管理${item.label}`} disabled={!!busy} onClick={() => setCategory(item.id)} />)}
                    </div>}
                    {result && <div className="storage-legend">{stats.filter(item => item.count).map(item => <span key={item.id}><i className={`storage-color-${item.id}`} />{item.label}</span>)}</div>}
                    <div className="storage-category-list">{stats.filter(item => area === 'local' || item.id !== 'browser').map(item => <div key={item.id} className="storage-category-row">
                        <div><strong>{item.label}</strong><p>{result ? `${item.count.toLocaleString('zh-CN')} 个文件` : item.description}</p></div>
                        <div className="storage-category-end"><span>{result ? formatBytesForStorage(item.size) : '—'}</span><button type="button" className="storage-button" disabled={!result || !!busy || !item.count} onClick={() => setCategory(item.id)} aria-label={`查看${item.label}明细`}>管理</button></div>
                    </div>)}</div>
                </> : <>
                    <div className="storage-filters">
                        <label className="storage-search"><Search size={14} /><input aria-label="按文件名或路径筛选" placeholder="按文件名或路径筛选" value={query} onChange={event => setQuery(event.target.value)} disabled={!!busy} /></label>
                        <div className="storage-filter-field"><span>上次更新</span><CustomModelSelect label="上次更新" value={age} onSelect={setAge} disabled={!!busy} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} options={[{ value: '0', label: '全部时间' }, { value: '30', label: '早于 30 天' }, { value: '90', label: '早于 90 天' }]} /></div>
                        <div className="storage-filter-field"><span>包含</span><CustomModelSelect label="包含" value={status} onSelect={setStatus} disabled={!!busy} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} options={[{ value: 'all', label: '全部文件' }, { value: 'cleanable', label: '可清理文件' }, { value: 'protected', label: '保留文件' }]} /></div>
                        <div className="storage-filter-field"><span>排序</span><CustomModelSelect label="排序" value={sort} onSelect={setSort} disabled={!!busy} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} options={[{ value: 'size', label: '占用从大到小' }, { value: 'time', label: '最早更新优先' }]} /></div>
                    </div>
                    <div className="storage-browse-toolbar">
                        <div className="storage-media-types" role="tablist" aria-label="媒体类型">{mediaCounts.map(({ id, label, count, icon: Icon }) => <button key={id} type="button" role="tab" aria-label={label} aria-selected={mediaType === id} disabled={!!busy} onClick={() => setMediaType(id)}><Icon size={14} />{label}<small>{count.toLocaleString('zh-CN')}</small></button>)}</div>
                        <div className="storage-selection-actions" role="group" aria-label="清理操作">
                            <span className="storage-selection-summary">已选 {selected.size} 项 · 预计释放 {formatBytesForStorage(selectedSize)}</span>
                            <button type="button" className="storage-button storage-delete" disabled={!!busy || !selected.size || !result?.complete} onClick={() => setConfirming(true)}><Trash2 size={14} />{area === 'cloud' ? '删除云端所选' : '清理本地所选'}</button>
                            <div className="storage-view-modes" role="group" aria-label="显示方式"><button type="button" aria-label="网格显示" title="网格显示" aria-pressed={viewMode === 'grid'} onClick={() => setViewMode('grid')}><LayoutGrid size={16} /></button><button type="button" aria-label="列表显示" title="列表显示" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}><List size={16} /></button></div>
                        </div>
                        {(busy || message || error) && <div className="storage-toolbar-feedback">{feedback}</div>}
                    </div>
                    <div className="storage-selection-row"><label><input type="checkbox" aria-label="全选本页可清理项" disabled={!!busy || !selectable.length} checked={!!selectable.length && selectable.every(entry => selected.has(entry.path))} ref={element => { if (element) element.indeterminate = selectable.some(entry => selected.has(entry.path)) && !selectable.every(entry => selected.has(entry.path)); }} onChange={event => {
                        const checked = event.target.checked;
                        setSelected(before => { const next = new Set(before); for (const entry of selectable) { if (checked && next.size < 500) next.add(entry.path); else if (!checked) next.delete(entry.path); } return next; });
                    }} />全选本页可清理项</label><span>{filtered.length.toLocaleString('zh-CN')} 项</span></div>
                    <div className={`storage-file-list${viewMode === 'grid' ? ' is-grid' : ''}`} data-view-mode={viewMode}>{visible.map((entry, index) => <div className={`storage-file-row${entry.reason ? ' is-protected' : ''}`} key={entry.path}>
                        <input id={`storage-item-${area}-${index}`} type="checkbox" checked={selected.has(entry.path)} disabled={!!busy || !!entry.reason || (!selected.has(entry.path) && selected.size >= 500)} onChange={() => toggle(entry)} aria-label={`选择${fileName(entry.path)}`} />
                        {result && <StorageMediaPreview entry={entry} cover={storagePreviewEntry(entry, previewIndex)} scan={result} active={active} />}
                        <label className="storage-file-copy" htmlFor={`storage-item-${area}-${index}`} title={entry.path}>
                            <strong title={fileName(entry.path)}>{fileName(entry.path)}</strong>
                            <span className="storage-file-meta">{entry.modified > 0 ? <>更新于 {new Date(entry.modified).toLocaleDateString('zh-CN')}</> : '更新时间未知'}<span className="storage-meta-size"> · {formatBytesForStorage(entry.size)}</span></span>
                            <small>{entry.path}</small>
                            <span className="storage-file-status" title={entry.reason || '已核对全部项目及画布记录，未发现引用。删除前将再次复查。'}>{entry.reason ? <ShieldCheck size={12} /> : <Check size={12} />}{entry.legacy && '旧目录媒体 · '}{entry.reason || '未发现引用，可清理'}</span>
                        </label>
                        <span className="storage-file-size">{formatBytesForStorage(entry.size)}</span>
                        {result && <StorageDownloadButton scan={result} entry={entry} compact onMessage={setMessage} />}
                    </div>)}{!visible.length && <p className="storage-empty">{busy ? '正在扫描并核对文件…' : result ? '没有符合条件的文件。' : '请先扫描当前存储位置。'}</p>}</div>
                    {filtered.length > PAGE_SIZE && <div className="storage-pagination"><button type="button" className="storage-button" disabled={page === 0 || !!busy} onClick={() => setPage(value => value - 1)}>上一页</button><span>{page + 1} / {Math.ceil(filtered.length / PAGE_SIZE)}</span><button type="button" className="storage-button" disabled={(page + 1) * PAGE_SIZE >= filtered.length || !!busy} onClick={() => setPage(value => value + 1)}>下一页</button></div>}
                </>}
                {!category && feedback}
                {result && <div className="storage-scan-context"><span>{area === 'local' ? `位置：${result.root}` : `范围：${result.providerName} · ${loadMediaHostingOssConfig().bucket}`}</span><span>{new Date(result.scannedAt).toLocaleTimeString('zh-CN')} 扫描{result.complete ? '完成' : '未完成'}</span></div>}
                {result?.warnings.map(warning => <p className="storage-warning" key={warning}>{warning}</p>)}
                {result?.cloudReview && <p className="storage-description">{result.complete ? '引用核对完成' : '引用核对未完成，暂停清理'}：当前缓存目录内全部项目及画布记录、云端 {result.cloudReview.recordCount.toLocaleString('zh-CN')} 份记录。删除前将再次复查。</p>}
                {area === 'cloud' && result && <p className="storage-description">文件占用统计包含当前存储空间的已完成对象。未完成上传分片和历史版本不计入本次清理。</p>}
                {area === 'local' && result && <p className="storage-description">浏览器缓存容量为估算值；仅允许清理已核对的预览缓存，原始内容保留。</p>}
            </div>
            <dialog ref={dialog} className="storage-confirm" onClose={() => setConfirming(false)} onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }} onClick={event => event.stopPropagation()} aria-labelledby="storage-confirm-title">
                <h3 id="storage-confirm-title">{area === 'cloud' ? '删除云端文件' : '清理本地文件'}</h3>
                <p>已选 {selectedEntries.length} 项，预计释放 {formatBytesForStorage(selectedSize)}。</p>
                {selectedEntries.some(entry => entry.legacy) && <p>其中旧目录媒体 {selectedEntries.filter(entry => entry.legacy).length} 项。仅删除已勾选的文件，不删除所在目录或项目存档。</p>}
                <p>{area === 'cloud' ? `操作范围：${providerName}当前存储空间。` : '操作范围：当前资源缓存目录及浏览器预览缓存。'}删除前将再次核对引用与文件状态，删除后无法从此处恢复。</p>
                <div className="storage-actions"><button type="button" className="storage-button" onClick={() => setConfirming(false)}>取消</button><button type="button" className="storage-button storage-delete" disabled={!!busy} onClick={() => void remove()}>确认删除所选</button></div>
            </dialog>
        </section>
    );
}
