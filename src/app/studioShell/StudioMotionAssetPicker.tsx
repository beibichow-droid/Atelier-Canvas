import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Loader2, Search, Upload, Video, X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { loadAllHistoryPages } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { StudioGenerationMedia } from './StudioGenerationMedia';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile, type MotionAsset } from './studioMotionAssets';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export default function StudioMotionAssetPicker({ title, kind, history, getCanvasNodes, onClose, onUpload, onPick, onPickAsset }: {
    title?: string; kind: 'image' | 'video' | 'all'; history: HistoryItem[]; getCanvasNodes: () => CanvasNode[];
    onClose: () => void; onUpload: () => void; onPick: (file: File) => void;
    onPickAsset?: (asset: MotionAsset) => void;
}) {
    useUiLanguage();
    const [tab, setTab] = useState<'history' | 'canvas'>('history');
    const [saved, setSaved] = useState<HistoryItem[]>([]);
    const [canvas] = useState(() => kind === 'all' ? [...motionCanvasAssets(getCanvasNodes(), 'image'), ...motionCanvasAssets(getCanvasNodes(), 'video')] : motionCanvasAssets(getCanvasNodes(), kind));
    const [query, setQuery] = useState('');
    const [limit, setLimit] = useState(40);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const alive = useRef(true);
    const picking = useRef(false);
    useEffect(() => {
        alive.current = true;
        void loadAllHistoryPages(kind === 'all' ? {} : { mediaType: kind }).then(result => { if (alive.current) setSaved(result.items); })
            .catch(() => { if (alive.current) setError('较早的历史读取失败，可以选择当前历史或画布素材。'); })
            .finally(() => { if (alive.current) setLoading(false); });
        return () => { alive.current = false; };
    }, [kind]);
    const records = useMemo(() => {
        const merged = new Map(saved.map(item => [item.id, item]));
        history.forEach(item => merged.set(item.id, item));
        return filterHistoryByCurrentStorageMode([...merged.values()]).filter(item => (kind === 'all' ? item.type === 'image' || item.type === 'video' : item.type === kind) && item.status !== 'failed' && item.status !== 'generating')
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).map(motionHistoryAsset);
    }, [saved, history, kind]);
    const items = (tab === 'canvas' ? canvas : records).filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()));
    const pick = async (item: MotionAsset) => {
        if (picking.current) return;
        if (onPickAsset) { onPickAsset(item); return; }
        picking.current = true; setBusy(item.id); setError('');
        try { const file = await readMotionAssetFile(item); if (alive.current) onPick(file); }
        catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : '素材读取失败。'); }
        finally { picking.current = false; if (alive.current) setBusy(''); }
    };
    return <div className="motion-upload-backdrop" onClick={event => { if (event.target === event.currentTarget) onClose(); }} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
        <section className="motion-asset-picker" role="dialog" aria-modal="true" aria-label={title || (kind === 'all' ? tUi("选择参考素材") : kind === 'image' ? tUi("选择角色图") : tUi("选择动作视频"))}>
            <header><strong>{title || (kind === 'all' ? tUi("选择参考素材") : kind === 'image' ? tUi("选择角色图") : tUi("选择动作视频"))}</strong><button className="motion-icon" onClick={onClose} aria-label={tUi("关闭素材选择")}><X size={17} /></button></header>
            <div className="motion-asset-sources"><button onClick={onUpload}><Upload size={15} />{tUi("本地上传")}</button><div role="tablist" aria-label={tUi("素材来源")}><button role="tab" aria-selected={tab === 'history'} onClick={() => { setTab('history'); setLimit(40); }}>{tUi("生成历史")}</button><button role="tab" aria-selected={tab === 'canvas'} onClick={() => { setTab('canvas'); setLimit(40); }}>{tUi("当前画布")}</button></div></div>
            <label className="motion-asset-search"><Search size={15} /><input autoFocus aria-label={tUi("搜索素材")} value={query} placeholder={tUi("搜索素材名称或提示词")} onChange={event => { setQuery(event.target.value); setLimit(40); }} /></label>
            <p className="motion-asset-hint">{tab === 'canvas' ? tUi("读取当前画布素材，选中后仅用于本工具。") : tUi("与素材管理共用生成历史，点击选择参考素材。")}</p>
            {error && <p role="alert" className="motion-notice">{error}</p>}
            <div className="motion-asset-scroll"><div className="motion-asset-grid">{items.slice(0, limit).map(item => <button key={item.id} disabled={Boolean(busy)} onClick={() => void pick(item)} title={item.name} aria-label={tUi("选择素材：{0}", item.name)}>
                <div className="motion-asset-thumb">{item.kind === 'image' ? <StudioGenerationMedia entry={{ id: item.id, createdAt: 0, mediaType: 'image', content: item.thumbnail || '', originalUrl: item.thumbnail || '', thumbnailUrl: item.thumbnail || '', assetId: item.assetId, generatedImages: [] }} /> : item.thumbnail ? <img src={item.thumbnail} alt="" loading="lazy" /> : <Video size={28} />}{busy === item.id && <Loader2 className="motion-spin" size={22} />}</div><span>{item.name}</span>
            </button>)}</div>{!items.length && <div className="motion-asset-empty">{loading && tab === 'history' ? tUi("正在读取历史…") : query ? tUi("没有匹配的素材") : kind === 'image' ? <><ImagePlus size={24} />{tUi("暂无可用图片")}</> : <><Video size={24} />{tUi("暂无可用视频")}</>}</div>}{items.length > limit && <button className="motion-asset-more" onClick={() => setLimit(value => value + 40)}>{tUi("显示更多")}</button>}</div>
        </section>
    </div>;
}
