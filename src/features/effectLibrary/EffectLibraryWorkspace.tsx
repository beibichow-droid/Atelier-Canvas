import { useEffect, useMemo, useRef, useState, type Dispatch, type PointerEvent, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, Download, History, Pause, Play, Sparkles, X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import type { ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { setStudioBusy } from '../../app/studioShell/studioActivity';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { registerCacheDirectorySaver } from '../../utils/cacheDirectorySwitch';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { teachingDraftKey, teachingTag } from '../../utils/teachingMode';
import { createHistoryTimeFields } from '../../utils/historySort';
import { filterDeletedHistoryItems, loadAllHistoryPages, persistHistoryToStorage } from '../../utils/historyPersistence';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { downloadBlobToUserFolder } from '../../utils/lightboxDownload';
import { sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import {
    ELEMENT_LABELS, ELEMENTS, USAGE_LABELS, USAGES, acceptsHue, browseEffects, countByElement, effectAssetUrl, effectCard, effectCatalog,
    locateEffect, longEdges, parseEffectDraft, parseEffectRecipe, sizedTake, type EffectDraft, type EffectFormat,
} from './effectLibrary';
import { materializeEffect } from './effectLibraryRuntime';
import '../eightDirections/eightDirections.css';
import '../imageMatte/imageMatte.css';
import './effectLibrary.css';

const draftKey = () => teachingDraftKey('qiaodoumayi_effect_library_v1');
const loadDraft = () => { try { return parseEffectDraft(localStorage.getItem(draftKey())); } catch { return parseEffectDraft(null); } };
const errorText = (error: unknown) => sanitizeGenerationApiErrorMessage(error instanceof Error ? error.message : String(error));
const counts = countByElement(effectCatalog.effects);
const cards = effectCatalog.effects.map(effectCard);

export default function EffectLibraryWorkspace({ host, history, setHistory, onBack, onSendToCanvas }: {
    host: HTMLElement | null; history: HistoryItem[]; setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    getCanvasNodes: () => CanvasNode[]; onBack: () => void; onSendToCanvas?: (items: HistoryItem[]) => Promise<unknown>;
}) {
    useUiLanguage(); const { isDark } = useStudioContentTheme();
    const [draft, setDraft] = useState(loadDraft), draftRef = useRef(draft); draftRef.current = draft;
    const [playing, setPlaying] = useState(false), [busy, setBusy] = useState(''), [notice, setNotice] = useState('');
    const [picker, setPicker] = useState(false), [older, setOlder] = useState<HistoryItem[]>([]), [query, setQuery] = useState(''), [loading, setLoading] = useState(false);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const dialog = useRef<HTMLDialogElement>(null), alive = useRef(true), lock = useRef(false), owner = useRef(`effect-library-${crypto.randomUUID()}`);
    const update = (patch: Partial<EffectDraft>) => { if (!lock.current) setDraft(previous => ({ ...previous, ...patch })); };
    const filtered = browseEffects(effectCatalog, draft).map(effect => cards.find(card => card.id === effect.id)!);
    const effect = effectCatalog.effects.find(item => item.id === draft.selectedId) || null;
    const sizes = effect ? longEdges(effect) : [];
    const styleIndex = effect ? Math.min(draft.styleIndex, Math.max(0, effect.styles.length - 1)) : 0;
    const resolved = effect ? sizedTake(effect, styleIndex, sizes.includes(draft.size) ? draft.size : null) : null;
    const asset = resolved?.asset;
    const disabled = !!busy;
    useEffect(() => { try { localStorage.setItem(draftKey(), JSON.stringify(draft)); } catch { setNotice('草稿保存失败，请检查存储空间。'); } }, [draft]);
    useEffect(() => registerCacheDirectorySaver(async () => { if (lock.current) throw new Error('特效仍在下载，请完成后再切换存储位置。'); localStorage.setItem(draftKey(), JSON.stringify(draftRef.current)); }), []);
    useEffect(() => {
        alive.current = true;
        const reset = () => { setDraft(loadDraft()); setPlaying(false); setPicker(false); setOlder([]); };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reset);
        return () => { alive.current = false; setStudioBusy('canvas', owner.current, false); window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reset); };
    }, []);
    useEffect(() => { if (!host) { setPicker(false); setPlaying(false); setActiveDropdown(null); } }, [host]);
    useEffect(() => { if (picker && host) dialog.current?.showModal(); else dialog.current?.close(); }, [picker, host]);
    useEffect(() => {
        if (!picker) return; let current = true; setLoading(true); setQuery('');
        void loadAllHistoryPages({ mediaType: 'image' }).then(page => { if (current) setOlder(page.items); }).catch(error => { if (current) setNotice(errorText(error)); }).finally(() => { if (current) setLoading(false); });
        return () => { current = false; };
    }, [picker]);
    const sessions = useMemo(() => filterHistoryByCurrentStorageMode(filterDeletedHistoryItems([...new Map([...older, ...history].map(item => [item.id, item])).values()])).filter(item => item.studioTool === 'effect-library' && item.effectLibrary && (item.prompt || '').toLowerCase().includes(query.toLowerCase())).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [older, history, query]);
    const run = async (message: string, task: () => Promise<void>) => {
        if (lock.current) return;
        if (isStorageTransactionActive()) { setNotice('存储位置正在切换，请稍后再试。'); return; }
        lock.current = true; setBusy(message); setNotice(''); setActiveDropdown(null); setStudioBusy('canvas', owner.current, true);
        try { await task(); } catch (error) { if (alive.current) setNotice(errorText(error)); }
        finally { lock.current = false; setStudioBusy('canvas', owner.current, false); if (alive.current) setBusy(''); }
    };
    const select = (id: string) => {
        const next = effectCatalog.effects.find(item => item.id === id);
        const nextSizes = next ? longEdges(next) : [];
        setPlaying(false);
        update({ selectedId: id, styleIndex: 0, size: nextSizes.includes(draft.size) ? draft.size : (nextSizes.includes(128) ? 128 : nextSizes.at(-1) || 128) });
    };
    const swapCard = (event: PointerEvent<HTMLButtonElement>, poster: string | null, gif: string | null, play: boolean) => {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const img = event.currentTarget.querySelector('img'), path = play ? gif : poster;
        if (img && path) img.src = effectAssetUrl(path);
    };
    const download = (format: EffectFormat) => void run('正在下载特效…', async () => {
        if (!effect || !asset) throw new Error('先选择一个特效。');
        const tint = acceptsHue(format) ? draft.hue : 0;
        const file = await materializeEffect(effect.title, asset, format, tint);
        const saved = await downloadBlobToUserFolder(file.blob, file.name, 'image');
        if (!saved.ok) throw new Error(saved.error || '下载未完成。');
        if (alive.current) setNotice(draft.hue && !tint ? 'GIF 和 Godot 保持原色。封面和序列图才会带上色相。' : saved.hint);
    });
    const send = (format: 'poster' | 'sequence') => void run('正在发送到画布…', async () => {
        if (!effect || !asset || !onSendToCanvas) throw new Error('先选择一个特效。');
        const file = await materializeEffect(effect.title, asset, format, draft.hue);
        const bitmap = await createImageBitmap(file.blob), width = bitmap.width, height = bitmap.height; bitmap.close();
        const id = crypto.randomUUID();
        const media = await storeMatteMedia(file.blob, file.name, id, width, height);
        const item: HistoryItem = {
            id, type: 'image', status: 'completed', progress: 100, url: media.url, originalUrl: media.url || undefined, thumbnailUrl: media.thumbnailUrl,
            _assetId: media.assetId, _ossRemoteUrl: media.assetId ? undefined : media.url, _globalOssUrlOnly: !media.assetId, width, height,
            prompt: `${effect.title} · ${format === 'sequence' ? '序列图' : '封面'} · ${width}×${height}`, modelName: '特效序列', studioTool: 'effect-library',
            effectLibrary: { effectId: effect.id, title: effect.title, assetId: asset.id, format, hue: draft.hue, width: asset.width, height: asset.height },
            ...teachingTag(), ...createHistoryTimeFields(),
        };
        if (!alive.current) return;
        setHistory(items => [item, ...items.filter(old => old.id !== item.id)]);
        await persistHistoryToStorage([item], { force: true });
        if (await onSendToCanvas([item]) === false) throw new Error('发送未完成，请重试。');
        if (alive.current) setNotice(format === 'sequence' ? '序列图已发送到画布。' : '封面已发送到画布。');
    });
    const restore = (item: HistoryItem) => {
        const recipe = parseEffectRecipe(item.effectLibrary), found = recipe && locateEffect(recipe.effectId, recipe.assetId);
        if (!found) { setNotice('这条记录对应的特效已不在目录里。'); return; }
        setPlaying(false); setPicker(false);
        update({ selectedId: found.effect.id, styleIndex: found.styleIndex, size: found.size, hue: recipe!.hue, element: '', usage: '', keyword: '' });
        setNotice(`已打开 ${found.effect.title}。`);
    };
    if (!host) return null;
    const previewPath = asset ? (playing ? asset.gif : asset.poster) : '';
    return createPortal(<section className={`ed-workspace im-workspace fx-workspace ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi('特效序列')}>
        <header className="ed-header"><button className="ed-icon" aria-label={tUi('返回工具')} onClick={onBack}><ArrowLeft size={18} /></button><div><h1>{tUi('特效序列')}</h1><p>{tUi('游戏 / 按元素挑选，导出序列图')}</p></div><button disabled={disabled} onClick={() => setPicker(true)}><History size={15} />{tUi('使用记录')}</button></header>
        <div className="ed-body"><main className="ed-main">
            <div className="ed-stage-head"><strong>{tUi('全部特效')}</strong><small>{filtered.length} / {effectCatalog.effects.length}</small></div>
            <div className="fx-filters">
                <div className="fx-elements" role="group" aria-label={tUi('元素')}>
                    <button type="button" aria-pressed={!draft.element} disabled={disabled} onClick={() => update({ element: '' })}>{tUi('全部')}<b>{effectCatalog.effects.length}</b></button>
                    {ELEMENTS.map(element => <button type="button" key={element} aria-pressed={draft.element === element} disabled={disabled} onClick={() => update({ element })}>{tUi(ELEMENT_LABELS[element])}<b>{counts[element]}</b></button>)}
                </div>
                <input className="ed-search" aria-label={tUi('搜索特效')} placeholder={tUi('搜索名称、元素或用途')} value={draft.keyword} onChange={event => update({ keyword: event.target.value.slice(0, 80) })} />
                <NodeParamDropdown scopeId="effect-library" dropdownType="usage" ariaLabel={tUi('用途')} value={draft.usage} options={[{ value: '', label: '全部用途' }, ...USAGES.map(usage => ({ value: usage, label: USAGE_LABELS[usage] }))]} onSelect={value => update({ usage: value as EffectDraft['usage'] })} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={disabled} menuPlacement="auto" menuAlign="start" trackAnchorAnimation={false} />
            </div>
            <div className="fx-stage">{filtered.length ? <div className="fx-grid">{filtered.map(card => <button type="button" key={card.id} className="fx-card" aria-pressed={card.id === draft.selectedId} disabled={disabled} onClick={() => select(card.id)} onPointerEnter={event => swapCard(event, card.poster, card.gif, true)} onPointerLeave={event => swapCard(event, card.poster, card.gif, false)}>
                <span className={`fx-visual ${draft.blackBg ? 'is-black' : 'im-bg-checker'}`}>{card.poster && <img src={effectAssetUrl(card.poster)} alt="" loading="lazy" />}{!card.poster && <Sparkles size={22} />}<em>{tUi(ELEMENT_LABELS[card.element])}</em></span>
                <span className="fx-meta"><strong>{card.title}</strong><small>{card.sizes.join(' / ')} · {card.usages.length ? card.usages.map(usage => tUi(USAGE_LABELS[usage])).join(' · ') : tUi('未标用途')}</small></span>
            </button>)}</div> : <div className="im-empty"><Sparkles size={42} strokeWidth={1} /><strong>{tUi('没有匹配的特效')}</strong><p>{tUi('换一个元素、用途，或清空搜索。')}</p><button type="button" onClick={() => update({ element: '', usage: '', keyword: '' })}>{tUi('查看全部')}</button></div>}</div>
        </main><aside className="ed-sidebar"><div className="ed-settings">
            {effect && asset ? <>
                <section><div className="ed-row"><strong>{effect.title}</strong><button type="button" className="ed-icon" aria-label={playing ? tUi('看封面') : tUi('播放')} onClick={() => setPlaying(value => !value)}>{playing ? <Pause size={14} /> : <Play size={14} />}</button></div>
                    <div className={`fx-preview ${draft.blackBg ? 'is-black' : 'im-bg-checker'}`}><img src={effectAssetUrl(previewPath)} alt={effect.title} style={draft.hue ? { filter: `hue-rotate(${draft.hue}deg)` } : undefined} /></div>
                    <p className="ed-hint">{effect.description || tUi('预渲染帧序列。')} {asset.frames} {tUi('帧')} · {asset.width}×{asset.height}</p>
                </section>
                <section><strong>{tUi('尺寸')}</strong><div className="fx-sizes" role="group" aria-label={tUi('尺寸')}>{sizes.map(size => <button type="button" key={size} aria-pressed={Math.max(asset.width, asset.height) === size} disabled={disabled} onClick={() => { setPlaying(false); update({ size }); }}>{size}</button>)}</div>{!resolved?.exact && <p className="ed-hint">{tUi('这一档没有对应素材，已用当前风格里最大的一份。')}</p>}</section>
                {effect.styles.length > 1 && <section><strong>{tUi('风格')}</strong><NodeParamDropdown scopeId="effect-library" dropdownType="style" ariaLabel={tUi('风格')} value={effect.styles[styleIndex].id} options={effect.styles.map(style => ({ value: style.id, label: style.label || style.id }))} onSelect={value => { setPlaying(false); update({ styleIndex: Math.max(0, effect.styles.findIndex(style => style.id === value)) }); }} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={disabled} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></section>}
                <section><label className="im-slider"><span>{tUi('色相')}<output>{draft.hue}°</output></span><input aria-label={tUi('色相')} type="range" min={-180} max={180} disabled={disabled} value={draft.hue} onChange={event => update({ hue: Number(event.target.value) })} /></label><div className="ed-targets"><button type="button" aria-pressed={!draft.blackBg} disabled={disabled} onClick={() => update({ blackBg: false })}>{tUi('透明格')}</button><button type="button" aria-pressed={draft.blackBg} disabled={disabled} onClick={() => update({ blackBg: true })}>{tUi('黑底')}</button></div><p className="ed-hint">{tUi('预览用画面色相。下载和发送的封面、序列图会按同一角度重新着色。GIF 与 Godot 保持原色。')}</p></section>
                <section><strong>{tUi('下载')}</strong><div className="fx-actions"><button type="button" disabled={disabled} onClick={() => download('poster')}><Download size={13} />{tUi('封面')}</button><button type="button" disabled={disabled} onClick={() => download('sequence')}>{tUi('序列图')}</button><button type="button" disabled={disabled} onClick={() => download('gif')}>{tUi('GIF')}</button>{asset.blackGif && <button type="button" disabled={disabled} onClick={() => download('blackGif')}>{tUi('黑底 GIF')}</button>}{asset.blackSequence && <button type="button" disabled={disabled} onClick={() => download('blackSequence')}>{tUi('黑底序列')}</button>}<button type="button" disabled={disabled || !asset.godot} onClick={() => download('godot')}>{tUi('Godot')}</button></div></section>
            </> : <section><div className="im-empty"><Sparkles size={36} strokeWidth={1} /><strong>{tUi('从左侧选一个特效')}</strong><p>{tUi('悬停卡片可看 GIF。选中后在这里换尺寸、色相，并下载或发送。')}</p></div></section>}
        </div>{effect && asset && <footer className="ed-generate-panel"><button className="ed-primary" disabled={disabled || !onSendToCanvas} onClick={() => send('sequence')}><ArrowUpRight size={15} />{tUi('发送序列图')}</button><button type="button" disabled={disabled || !onSendToCanvas} onClick={() => send('poster')}>{tUi('发送封面')}</button>{busy && <p role="status" className="ed-notice">{tUi(busy)}</p>}{notice && <p role="status" className="ed-notice">{tUi(notice)}</p>}</footer>}{(!effect || !asset) && notice && <footer className="ed-generate-panel"><p role="status" className="ed-notice">{tUi(notice)}</p></footer>}
        </aside></div>
        <dialog className="ed-picker" ref={dialog} onCancel={() => setPicker(false)} onClick={event => { if (event.target === event.currentTarget) setPicker(false); }}><header><strong>{tUi('特效序列记录')}</strong><button type="button" className="ed-icon" aria-label={tUi('关闭')} onClick={() => setPicker(false)}><X size={18} /></button></header><input className="ed-search" aria-label={tUi('搜索使用记录')} placeholder={tUi('搜索特效名称')} value={query} onChange={event => setQuery(event.target.value)} /><div className="ed-picker-grid">{sessions.map(item => <button type="button" key={item.id} disabled={disabled} onClick={() => restore(item)}><span>{item.prompt?.split('\n')[0] || item.effectLibrary?.title}</span></button>)}</div>{loading ? <p className="ed-hint">{tUi('正在读取历史…')}</p> : !sessions.length && <p className="ed-hint">{tUi('还没有发送到画布的特效。')}</p>}</dialog>
    </section>, host);
}
