import { Camera, Check, Copy, Download, LockKeyhole, Palette, Pencil, Search, Share2, Sparkles, X } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { CreatorAvatar } from './StudioProfileMenu';
import { readLocalCreatorAvatar, saveCreatorProfile, useCreatorProfile, type CreatorProfile } from './studioCreatorProfile';
import { backfillCreatorHistory, backfillCreatorTokens, CREATOR_STATS_CHANGED, CREATOR_STATS_ERROR, readCreatorActivities, readCreatorMeta } from '../../utils/creatorStatsStore';
import { creatorDate, creatorHeatLevel, creatorMetricValue, formatCreatorCount, summarizeCreatorActivity, type CreatorActivity, type CreatorMetric, type CreatorRange } from '../../utils/creatorStats';
import { CREATOR_ACTIVITY_LABELS, CREATOR_METRICS, renderCreatorShare } from './studioCreatorShare';
import { CREATOR_THEMES, CREATOR_THEME_KEY, creatorTheme, creatorThemeArtwork, creatorThemeColors, creatorThemeStyle, readCreatorTheme, type CreatorTheme, type CreatorThemeId } from './studioCreatorTheme';
import { copyImageBlobToClipboard, downloadBlob } from '../../utils/copyImageToClipboard';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { toastSuccess } from '../../utils/toastStore';
import { useStudioContentTheme } from './studioContentTheme';
import { useStudioSidebarTheme } from './studioSidebarTheme';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useCreatorSmoothScroll } from './useCreatorSmoothScroll';
import './studioCreator.css';
import './studioCreatorThemes.css';

const RANGES: Record<CreatorRange, string> = { '1': '今天', '30': '最近 30 天', '90': '最近 90 天', '365': '最近一年', all: '全部时间' };
const RANGE_OPTIONS = Object.entries(RANGES).map(([value, label]) => ({ value, label }));
function CreatorStatGlyph({ kind }: { kind: 'images' | 'videos' | 'tokens' | 'streak' | 'longest' }) {
    if (kind === 'images') {
        return <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="2" y="2.75" width="12" height="10.5" rx="2.2" />
            <circle cx="5.4" cy="6" r="0.9" fill="currentColor" stroke="none" />
            <path d="M2.6 11.4 6 8.3l2.2 2 2.1-1.9 3.1 2.9" />
        </svg>;
    }
    if (kind === 'videos') {
        return <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="1.8" y="3" width="12.4" height="10" rx="2.2" />
            <path d="M6.8 6.1v3.8L10 8Z" />
        </svg>;
    }
    if (kind === 'tokens') {
        return <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 1.9 13 4.8v6.4L8 14.1 3 11.2V4.8Z" />
            <circle cx="8" cy="8" r="1.25" fill="currentColor" stroke="none" />
        </svg>;
    }
    if (kind === 'streak') {
        return <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M1.8 8.6h2.7l1.8-4.4 2.8 7.6 1.8-3.2h3.3" />
        </svg>;
    }
    return <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3.2 13.4V2.9" />
        <path d="M3.2 3.4h8.6l-1.9 2.7 1.9 2.7H3.2" />
    </svg>;
}
const CreatorThemeChoice = memo(function CreatorThemeChoice({ theme, selected, compact, onChange }: { theme: CreatorTheme; selected: boolean; compact: boolean; onChange: (id: CreatorThemeId) => void }) {
    useUiLanguage();
    return <button type="button" className="creator-theme-choice" data-theme={theme.id} title={tUi(theme.name)} aria-label={tUi(theme.name)} aria-pressed={selected} onClick={() => onChange(theme.id)}>
        <span className="creator-theme-swatch" style={creatorThemeStyle(theme)} aria-hidden="true"><img className="creator-theme-artwork" src={creatorThemeArtwork(theme.id)} alt="" loading="lazy" decoding="async" /><span className="creator-theme-mini-avatar">A</span><span className="creator-theme-mini-title">Atelier</span><span className="creator-theme-mini-bars">{[36, 58, 42, 78, 52, 94, 70, 100, 60, 84, 68, 90].map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}</span>{selected && <span className="creator-theme-check"><Check size={12} /></span>}</span>
        <span className="creator-theme-name">{tUi(theme.name)}</span>{!compact && <small>{tUi(theme.description)}</small>}
    </button>;
});
const CreatorThemePicker = memo(function CreatorThemePicker({ value, onChange, compact = false }: { value: CreatorThemeId; onChange: (id: CreatorThemeId) => void; compact?: boolean }) {
    useUiLanguage();
    const grid = useRef<HTMLDivElement>(null);
    const [query, setQuery] = useState('');
    const search = query.trim().toLocaleLowerCase();
    const choices = CREATOR_THEMES.filter(theme => [theme.name, tUi(theme.name), theme.description, tUi(theme.description), theme.id, theme.sourceStyle || ''].join(' ').toLocaleLowerCase().includes(search));
    useCreatorSmoothScroll(grid, compact ? 'x' : 'y', `${value}:${query}`);
    useEffect(() => {
        const container = grid.current, selected = container?.querySelector<HTMLElement>('[aria-pressed="true"]');
        if (!container || !selected) return;
        const bounds = container.getBoundingClientRect(), item = selected.getBoundingClientRect();
        if (compact) container.scrollLeft += item.left < bounds.left ? item.left - bounds.left - 3 : Math.max(0, item.right - bounds.right + 3);
        else container.scrollTop += item.top < bounds.top ? item.top - bounds.top - 3 : Math.max(0, item.bottom - bounds.bottom + 3);
    }, [value, compact, query]);
    return <div className="creator-theme-browser"><div className="creator-theme-search"><Search size={14} aria-hidden="true" /><input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label={tUi('搜索主题')} placeholder={tUi('搜索主题，如：油画、玻璃、HD-2D')} /><span aria-live="polite">{choices.length} / {CREATOR_THEMES.length}</span></div><div ref={grid} className={`creator-theme-grid${compact ? ' is-compact' : ''}`} role="group" aria-label={tUi(compact ? '分享卡主题' : '档案主题')}>
        {choices.map(theme => <CreatorThemeChoice key={theme.id} theme={theme} selected={value === theme.id} compact={compact} onChange={onChange} />)}
        {!choices.length && <p className="creator-theme-empty" role="status">{tUi('没有找到匹配的主题')}</p>}
    </div></div>;
});
function CreatorDialog({ title, onClose, children, wide = false, tone }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; tone: string }) {
    const panel = useRef<HTMLDivElement>(null);
    useCreatorSmoothScroll(panel, 'y');
    const close = useRef(onClose); close.current = onClose;
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        panel.current?.querySelector<HTMLElement>('button, input')?.focus();
        const keydown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close.current(); }
            if (event.key === 'Tab') {
                const controls = Array.from(panel.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input:not([type="file"]), textarea'));
                const first = controls[0], last = controls[controls.length - 1];
                if (!panel.current?.contains(document.activeElement)) { event.preventDefault(); first?.focus(); }
                else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            }
        };
        window.addEventListener('keydown', keydown, true);
        return () => { window.removeEventListener('keydown', keydown, true); previous?.focus({ preventScroll: true }); };
    }, []);
    return createPortal(<div className="creator-overlay" data-tone={tone} onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
        <div ref={panel} className={`creator-dialog${wide ? ' is-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
            <div className="creator-dialog-title"><h2>{title}</h2><button className="creator-icon-button" aria-label={tUi('关闭')} onClick={onClose}><X size={19} /></button></div>
            {children}
        </div>
    </div>, document.body);
}

function EditProfile({ profile, onClose, tone }: { profile: CreatorProfile; onClose: () => void; tone: string }) {
    const [draft, setDraft] = useState(profile), [busy, setBusy] = useState(false), [error, setError] = useState('');
    const input = useRef<HTMLInputElement>(null);
    return <CreatorDialog title={tUi('编辑创作档案')} tone={tone} onClose={onClose}>
        <form onSubmit={async event => { event.preventDefault(); setBusy(true); setError(''); try { await saveCreatorProfile(draft); toastSuccess(tUi('资料已保存在本地')); onClose(); } catch (e) { setError(String((e as Error).message)); } finally { setBusy(false); } }}>
            <div className="creator-avatar-editor"><CreatorAvatar profile={draft} /><div><button className="creator-button" type="button" disabled={busy} onClick={() => input.current?.click()}><Camera size={15} />{tUi('选择本地头像')}</button>{draft.avatar && <button type="button" className="creator-text-button" disabled={busy} onClick={() => setDraft({ ...draft, avatar: '' })}>{tUi('移除头像')}</button>}<p>{tUi('仅保存在此设备，不会上传')}</p></div></div>
            <input ref={input} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={async event => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; setBusy(true); setError(''); try { const avatar = await readLocalCreatorAvatar(file); setDraft(value => ({ ...value, avatar })); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }} />
            <label className="creator-field">{tUi('昵称')}<input autoComplete="off" maxLength={32} required value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
            <label className="creator-field">{tUi('创作签名')}<textarea rows={2} maxLength={100} value={draft.bio} onChange={event => setDraft({ ...draft, bio: event.target.value })} /><small>{draft.bio.length}/100</small></label>
            {error && <p className="creator-error" role="alert">{error}</p>}
            <div className="creator-dialog-actions"><button className="creator-button" type="button" onClick={onClose}>{tUi('取消')}</button><button className="creator-button is-primary" type="submit" disabled={busy || !draft.name.trim()}>{busy ? tUi('保存中…') : tUi('保存资料')}</button></div>
        </form>
    </CreatorDialog>;
}

export default function StudioCreatorPage() {
    const language = useUiLanguage();
    const page = useRef<HTMLElement>(null), heatmap = useRef<HTMLDivElement>(null);
    useCreatorSmoothScroll(page, 'y');
    useCreatorSmoothScroll(heatmap, 'x');
    const profile = useCreatorProfile(), { isDark, vars } = useStudioContentTheme(), sidebarTheme = useStudioSidebarTheme();
    const tone = isDark ? 'dark' : 'light';
    const [themeId, setThemeId] = useState<CreatorThemeId>(readCreatorTheme), [choosingTheme, setChoosingTheme] = useState(false), [themeError, setThemeError] = useState('');
    const useCustomInlineBg = themeId === 'original' && sidebarTheme.mode === 'custom';
    const [shareThemeId, setShareThemeId] = useState<CreatorThemeId>(themeId);
    const theme = creatorTheme(themeId), pageTone = themeId === 'original' ? tone : theme.tone;
    const [records, setRecords] = useState<CreatorActivity[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState('');
    const [range, setRange] = useState<CreatorRange>('1'), [metric, setMetric] = useState<CreatorMetric>('works');
    const [today, setToday] = useState(() => creatorDate(new Date()));
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [day, setDay] = useState(''), [editing, setEditing] = useState(false), [sharing, setSharing] = useState(false);
    const [share, setShare] = useState<{ blob: Blob; url: string; themeId: CreatorThemeId; context: object } | null>(null), [shareError, setShareError] = useState(''), [busy, setBusy] = useState(''), [tracking, setTracking] = useState(0);
    const heatColors = creatorThemeColors(theme, metric);
    const selectTheme = useCallback((id: CreatorThemeId) => {
        setThemeId(id); setThemeError('');
        try { localStorage.setItem(CREATOR_THEME_KEY, id); } catch { setThemeError(tUi('主题已应用，但未能保存到本地')); }
    }, []);
    const summary = useMemo(() => summarizeCreatorActivity(records, range, new Date(`${today}T12:00:00`)), [records, range, today]);
    // Cache only this data/language snapshot and the six most recently requested cards.
    const shareCache = useMemo(() => new Map<CreatorThemeId, Promise<Blob>>(), [profile, summary, metric, range, language]);
    const shareReady = share?.themeId === shareThemeId && share.context === shareCache;
    const getShare = useCallback((id: CreatorThemeId) => {
        const cached = shareCache.get(id);
        if (cached) { shareCache.delete(id); shareCache.set(id, cached); return cached; }
        const pending = renderCreatorShare(profile, summary, metric, RANGES[range], id).catch(error => {
            if (shareCache.get(id) === pending) shareCache.delete(id);
            throw error;
        });
        shareCache.set(id, pending);
        if (shareCache.size > 6) shareCache.delete(shareCache.keys().next().value!);
        return pending;
    }, [shareCache, profile, summary, metric, range]);
    const selectedDate = day || summary.today;
    const selected = summary.days.get(selectedDate);
    const max = Math.max(1, ...summary.heatmap.map(item => creatorMetricValue(item, metric)));
    const works = summary.total.images + summary.total.videos;
    const peak = [...summary.days.values()].sort((a, b) => (b.input + b.output) - (a.input + a.output))[0];

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        const updateDay = () => {
            clearTimeout(timer);
            const now = new Date(), midnight = new Date(now);
            setToday(creatorDate(now));
            midnight.setHours(24, 0, 0, 0);
            timer = setTimeout(updateDay, midnight.getTime() - now.getTime() + 100);
        };
        updateDay();
        window.addEventListener('focus', updateDay);
        document.addEventListener('visibilitychange', updateDay);
        return () => { clearTimeout(timer); window.removeEventListener('focus', updateDay); document.removeEventListener('visibilitychange', updateDay); };
    }, []);
    useEffect(() => {
        const abort = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
        const read = async () => { const rows = await readCreatorActivities(); if (!abort.signal.aborted) setRecords(rows); };
        const changed = () => { clearTimeout(timer); timer = setTimeout(() => { void read().catch(() => setError(tUi('统计读取失败，请重新打开创作档案'))); }, 150); };
        const failed = () => setError(tUi('部分统计未能保存，请检查本地存储空间'));
        window.addEventListener(CREATOR_STATS_CHANGED, changed); window.addEventListener(CREATOR_STATS_ERROR, failed);
        void (async () => {
            try {
                await read();
                const meta = await readCreatorMeta<{ at: number }>('tracking'); if (!abort.signal.aborted) setTracking(meta?.at || 0);
                await backfillCreatorHistory(abort.signal); await backfillCreatorTokens(abort.signal); await read();
            } catch { if (!abort.signal.aborted) setError(tUi('历史统计未读取完整，请重新打开此页重试')); }
            finally { if (!abort.signal.aborted) setLoading(false); }
        })();
        return () => { abort.abort(); clearTimeout(timer); window.removeEventListener(CREATOR_STATS_CHANGED, changed); window.removeEventListener(CREATOR_STATS_ERROR, failed); };
    }, []);
    useEffect(() => {
        if (loading || error || sharing || choosingTheme || editing) return;
        let idle: number | undefined;
        const warm = () => { void getShare(themeId).catch(() => {}); };
        const timer = setTimeout(() => {
            if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(warm);
            else warm();
        }, 180);
        return () => { clearTimeout(timer); if (idle !== undefined) cancelIdleCallback(idle); };
    }, [loading, error, sharing, choosingTheme, editing, getShare, themeId]);
    useEffect(() => {
        if (!sharing) { setShare(null); return; }
        let cancelled = false, url = ''; setShare(null); setShareError('');
        void getShare(shareThemeId).then(blob => { if (cancelled) return; url = URL.createObjectURL(blob); setShare({ blob, url, themeId: shareThemeId, context: shareCache }); }).catch(() => { if (!cancelled) setShareError(tUi('分享图生成失败，请关闭后重试')); });
        return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
    }, [sharing, getShare, shareCache, shareThemeId]);
    const exportShare = async (action: 'save' | 'copy') => {
        if (!share || !shareReady || busy) return; setBusy(action); setShareError('');
        try {
            if (action === 'copy') { await copyImageBlobToClipboard(share.blob, 'image/png'); toastSuccess(tUi('分享图已复制')); }
            else {
                const filename = `Atelier-${tUi('创作档案')}-${summary.today}-${Date.now()}.png`;
                if (isTauriEnvironment()) { const { saveToDisk } = await import('../../utils/nativeStore'); const path = await saveToDisk(share.blob, filename); toastSuccess(`${tUi('已保存到')} ${path}`); }
                else { downloadBlob(share.blob, filename); toastSuccess(tUi('分享图已开始下载')); }
            }
        } catch { setShareError(action === 'copy' ? tUi('复制失败，请允许剪贴板权限，或使用“保存图片”') : tUi('保存失败，请检查下载目录权限后重试')); }
        finally { setBusy(''); }
    };
    return <section ref={page} className="studio-page creator-page" data-tone={pageTone} data-creator-theme={themeId} data-creator-frame={theme.frame} style={themeId === 'original' ? (useCustomInlineBg ? { '--creator-bg': vars['--studio-content-bg'] } as React.CSSProperties : undefined) : creatorThemeStyle(theme)}>
        <header className="creator-page-toolbar"><span>{tUi('创作档案')}</span><div><button className="creator-button creator-theme-trigger" aria-label={tUi('更换档案主题')} onClick={() => setChoosingTheme(true)}><Palette size={14} /><span>{tUi('主题')} · {tUi(theme.name)}</span></button><button className="creator-button" onClick={() => setEditing(true)}><Pencil size={14} />{tUi('编辑资料')}</button><button className="creator-button is-primary" disabled={loading || !!error} onClick={() => { setShareThemeId(themeId); setSharing(true); }}><Share2 size={14} />{tUi('分享档案')}</button></div></header>
        <div className="creator-content">
            <div className="creator-hero">{themeId !== 'original' && <span className="creator-edition">{theme.edition}</span>}<button className="creator-hero-avatar" title={tUi('修改本地头像')} aria-label={tUi('修改本地头像')} onClick={() => setEditing(true)}><CreatorAvatar profile={profile} /><span><Camera size={16} /></span></button><h1>{profile.name}</h1><p>{profile.bio || tUi('把灵感，变成看得见的作品。')}</p><span className="creator-eyebrow"><Sparkles size={12} />{works ? tUi('每一次创作，都算数') : tUi('灵感，从第一件作品开始')}</span></div>
            <div className="creator-section-heading"><h2>{tUi('我的创作里程')}</h2><NodeParamDropdown scopeId="creator-profile" dropdownType="range" ariaLabel="统计时间范围" value={range} options={RANGE_OPTIONS} isDark={pageTone === 'dark'} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={value => { setRange(value as CreatorRange); setDay(''); }} className="creator-range" menuClassName="creator-range-menu" minMenuWidth={136} menuPlacement="auto" /></div>
            <div className="creator-stats" aria-busy={loading}>
                {([
                    { value: formatCreatorCount(summary.total.images), label: '生成图片', unit: '张', kind: 'images' },
                    { value: formatCreatorCount(summary.total.videos), label: '生成视频', unit: '支', kind: 'videos' },
                    { value: summary.total.reported ? formatCreatorCount(summary.total.input + summary.total.output) : '—', label: '已记录 Token', unit: '', kind: 'tokens' },
                    { value: String(summary.current), label: '当前连续创作', unit: '天', kind: 'streak' },
                    { value: String(summary.longest), label: '最长连续创作', unit: '天', kind: 'longest' },
                ] as const).map(stat => <div className="creator-stat" key={stat.label} data-kind={stat.kind}><span>{tUi(stat.label)}<i className="creator-stat-icon" aria-hidden="true"><CreatorStatGlyph kind={stat.kind} /></i></span><strong>{loading && !records.length ? '…' : stat.value}<small>{tUi(stat.unit)}</small></strong></div>)}
            </div>
            {error && <p className="creator-error" role="alert">{error}</p>}
            <section className="creator-activity"><div className="creator-section-heading"><div><h2>{tUi('灵感足迹')}<span>{summary.activeDays} {tUi('天留下了灵感')}</span></h2><p>{tUi('每一格，都是灵感留下的回声。')}</p></div><div className="creator-metric-tabs" aria-label={tUi('活动类型')}>{(Object.keys(CREATOR_METRICS) as CreatorMetric[]).map(key => <button key={key} aria-pressed={metric === key} onClick={() => setMetric(key)}>{tUi(CREATOR_METRICS[key])}</button>)}</div></div>
                <div ref={heatmap} className="creator-heatmap-scroll"><div className="creator-heatmap" role="group" aria-label={tUi('过去一年的创作活动')} data-metric={metric} style={{ '--creator-cell': heatColors[4] } as React.CSSProperties}>
                    {summary.heatmap.map(item => {
                        const value = creatorMetricValue(item, metric), future = item.date > summary.today;
                        return <button key={item.date} disabled={future} className={`creator-day${selectedDate === item.date ? ' is-selected' : ''}`} data-level={creatorHeatLevel(value, max)} style={themeId === 'original' ? undefined : { background: heatColors[creatorHeatLevel(value, max)] }} data-date={item.date} aria-pressed={selectedDate === item.date} aria-label={`${item.date} · ${value} ${tUi(CREATOR_METRICS[metric])}`} title={`${item.date} · ${value.toLocaleString()} ${tUi(CREATOR_METRICS[metric])}`} onClick={() => setDay(item.date)} />;
                    })}
                </div><div className="creator-months">{(() => {
                    const weeks = summary.heatmap.filter((_, i) => i % 7 === 0);
                    const totalCols = weeks.length;
                    const starts = weeks.map((item, week) => ({ item, week })).filter(({ item, week }) => week === 0 || item.date.slice(0, 7) !== weeks[week - 1].date.slice(0, 7));
                    return starts.filter((entry, idx) => !(entry.week === 0 && starts[idx + 1] && starts[idx + 1].week < 3)).map((entry, idx, arr) => {
                        const nextWeek = arr[idx + 1]?.week ?? totalCols;
                        return <span key={entry.item.date} style={{ gridColumn: `${entry.week + 1} / ${Math.min(totalCols + 1, Math.max(entry.week + 2, nextWeek + 1))}`, gridRow: 1 }}>{Number(entry.item.date.slice(5, 7))}{tUi('月')}</span>;
                    });
                })()}</div></div>
                <div className="creator-activity-bottom"><span>{loading ? tUi('正在整理本地创作记录…') : works || summary.total.reported ? `${tUi(RANGES[range])} · ${tUi('点击方格查看当天用量')}` : tUi('第一束灵感，等你点亮')}</span><div className="creator-legend" data-metric={metric}>{tUi('少')}{heatColors.map((color, i) => <i key={color} data-level={i} style={themeId === 'original' ? undefined : { background: color }} />)}{tUi('多')}</div></div>
                <div className="creator-day-detail" aria-live="polite"><strong>{selectedDate}</strong><span><i className="is-images" />{tUi('图片')} <b>{selected?.images || 0}</b></span><span><i className="is-videos" />{tUi('视频')} <b>{selected?.videos || 0}</b></span><span>{tUi('输入')} <b>{selected?.reported ? selected.input.toLocaleString() : '—'}</b></span><span>{tUi('输出')} <b>{selected?.reported ? selected.output.toLocaleString() : '—'}</b> Token</span></div>
            </section>
            <div className="creator-insights"><section className="creator-insight"><div className="creator-section-heading"><h2>{tUi('创作配方')}</h2><span>{tUi('灵感的两种形状')}</span></div><strong className="creator-insight-title">{!works ? tUi('下一件作品，由你定义') : summary.total.images >= summary.total.videos ? tUi('让想象，定格成画面') : tUi('让灵感，流动成故事')}</strong><div className="creator-recipe-bar" style={{ gap: works && summary.total.images > 0 && summary.total.videos > 0 ? undefined : 0 }}><span style={{ width: `${works ? summary.total.images / works * 100 : 50}%` }} /><span style={{ flex: 1 }} /></div><div className="creator-recipe-labels"><span><i className="is-images" />{tUi('图片')} {works ? Math.round(summary.total.images / works * 100) : 0}%</span><span><i className="is-videos" />{tUi('视频')} {works ? 100 - Math.round(summary.total.images / works * 100) : 0}%</span></div></section>
                <section className="creator-insight"><div className="creator-section-heading"><h2>{tUi('灵感消耗')}</h2><span>Token</span></div><div className="creator-token-split"><div><small>{tUi('输入 · 含缓存')}</small><strong>{summary.total.reported ? formatCreatorCount(summary.total.input) : '—'}</strong></div><div><small>{tUi('输出 · 含推理')}</small><strong>{summary.total.reported ? formatCreatorCount(summary.total.output) : '—'}</strong></div></div><p>{peak && peak.input + peak.output ? `${tUi('用量最高的一天')} · ${peak.date} · ${formatCreatorCount(peak.input + peak.output)} Token` : tUi('模型回报用量后，会在这里留下记录')}</p></section></div>
            <details className="creator-data-note"><summary>{tUi('统计说明')}</summary><p>{tUi('图片与视频按成功生成的结果计数，批量结果按实际数量统计；同一任务刷新不重复计数。已记录的累计产出不会随素材删除减少。历史补录以此设备仍保留的记录为准。')}</p><p>{tUi('Token 仅统计模型实际回报的输入和输出，缓存与推理不会重复相加；未回报用量不作估算。')}{tracking ? ` ${tUi('记录开始于')} ${new Date(tracking).toLocaleDateString()}` : ''}。{tUi('时间范围同时作用于数字、足迹与分享图；足迹展示最近 53 周，连续天数按所选范围内有产出或 Token 用量的本地日期计算。')}</p>{summary.undated > 0 && <p>{summary.undated} {tUi('件旧作品缺少日期，仅计入全部时间的总量。')}</p>}</details>
        </div>
        {editing && <EditProfile profile={profile} tone={tone} onClose={() => setEditing(false)} />}
        {choosingTheme && <CreatorDialog title={tUi('选择档案主题')} tone={tone} wide onClose={() => setChoosingTheme(false)}><p className="creator-theme-intro">{tUi('换一种风格，记录你的灵感。')}<span>{tUi('{0} 套主题', CREATOR_THEMES.length)}</span></p><CreatorThemePicker value={themeId} onChange={selectTheme} /><div className="creator-theme-footer"><p role="status">{themeError || tUi('选择即保存，分享卡默认沿用此主题。')}</p><button className="creator-button is-primary" onClick={() => setChoosingTheme(false)}>{tUi('完成')}</button></div></CreatorDialog>}
        {sharing && <CreatorDialog title={tUi('分享我的创作档案')} tone={tone} wide onClose={() => setSharing(false)}><div className="creator-share-theme-label"><span><Palette size={14} />{tUi('分享卡主题')}</span><small>{tUi('本次分享可单独选择')}</small></div><CreatorThemePicker compact value={shareThemeId} onChange={setShareThemeId} /><p className="creator-share-caption">{tUi(RANGES[range])} · {tUi(CREATOR_ACTIVITY_LABELS[metric])}<span><LockKeyhole size={12} />{tUi('在本机生成图片')}</span></p><div className="creator-share-preview" aria-busy={!shareReady} data-share-theme={shareThemeId}>{share && shareReady ? <img src={share.url} alt={tUi('Atelier 创作档案分享图')} /> : <span role="status">{shareError || tUi('正在生成分享图…')}</span>}</div><p className="creator-share-note">{tUi('分享头像、昵称、签名与统计数字。提示词、作品文件和本地路径不会包含在图片中。')}</p>{shareError && <p className="creator-error" role="alert">{shareError}</p>}<div className="creator-dialog-actions"><button className="creator-button" disabled={!shareReady || !!busy} onClick={() => void exportShare('copy')}><Copy size={15} />{busy === 'copy' ? tUi('复制中…') : tUi('复制图片')}</button><button className="creator-button is-primary" disabled={!shareReady || !!busy} onClick={() => void exportShare('save')}><Download size={15} />{busy === 'save' ? tUi('保存中…') : tUi('保存图片')}</button></div></CreatorDialog>}
    </section>;
}
