import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, CircleAlert, Columns3, Image, Images, LayoutGrid, List, LoaderCircle, RefreshCw, Trash2, Video } from 'lucide-react';
import { materialAspectRatio } from '../../components/panels/batchManageLayout';
import { ModelBrandLogo } from '../../components/UI/ModelBrandLogo';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { loadDeletedHistoryIds } from '../../utils/historyPersistence';
import { getChatAgentQualityControls, type ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import type { HistoryItem } from '../../types';
import type { CompactGenResultEntry } from '../../utils/compactGenVersions';
import { pickHistoryOssOriginalUrl } from '../../utils/globalOssMaterial';
import { formatPlatformGroupDisplayLabel, isPlatformGroupModelKey, PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { useStudioContentTheme } from './studioContentTheme';
import { StudioGenerationMedia, studioHistoryVideoEntry, studioMediaPreview } from './StudioGenerationMedia';
import { LightboxHost, preloadLightbox } from '../LightboxHost';
import { removeToast, toastError, toastLoading, toastSuccess } from '../../utils/toastStore';
import { canRetrieveFlowResult, needsFlowImageOriginal, harnessImagePhase, hydrateHarnessImages, openHarnessImages, refreshHarnessImage, useHarnessImages, type HarnessImageReference, type HarnessImageRecord } from './studioHarnessImages';
import { StudioHarnessImageRetry } from './StudioHarnessImageRetry';
import { StudioHarnessImageGallery, type HarnessGalleryImage, type HarnessGalleryLayout } from './StudioHarnessImageGallery';
import './studioGeneration.css';
import './studioHarnessImages.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { requestHarnessWorkspaceSave } from '../../utils/harnessWorkspaceArtifacts';


export function harnessImageEntries(item: HistoryItem): CompactGenResultEntry[] {
    if (item.status !== 'completed' || needsFlowImageOriginal(item)) return [];
    if (item.type === 'video') return [studioHistoryVideoEntry(item)];
    const cloud = item._globalOssUrlOnly || item.ossUploaded;
    const mainThumbnail = (cloud && item._ossThumbnailUrl) || item.thumbnailUrl;
    const urls = item.mjImages?.length ? item.mjImages : [(cloud && pickHistoryOssOriginalUrl(item)) || item.originalUrl || item._ossRemoteUrl || item.url];
    return Array.from({ length: Math.max(urls.length, item._mjAssetIds?.length || 0) }, (_, index) => urls[index] || '').flatMap((url, index) => {
        const assetId = item._mjAssetIds?.[index] || (index === 0 ? item._assetId : undefined);
        if (!url && !assetId) return [];
        return [{ id: `${item.id}:${index}`, createdAt: item.timestamp || item.startTime || 0, mediaType: 'image' as const,
            content: url, originalUrl: url, thumbnailUrl: item.mjThumbnails?.[index] || (index === 0 && mainThumbnail) || url,
            assetId: item._globalOssUrlOnly ? undefined : assetId, ossRemoteUrl: cloud ? url : index === 0 ? item._ossRemoteUrl : undefined,
            ossThumbnailUrl: item.mjThumbnails?.[index] || (index === 0 ? item._ossThumbnailUrl : undefined), globalOssUrlOnly: item._globalOssUrlOnly, generatedImages: [] }];
    });
}

export function harnessConversationImages(scope: string, references: HarnessImageReference[], records: readonly HarnessImageRecord[], includeVideos = false): HarnessGalleryImage[] {
    const deleted = loadDeletedHistoryIds();
    return records.filter(({ item }) => !deleted.has(item.id) && (item.type === 'image' || includeVideos && item.type === 'video')
        && references.some(reference => matchesHarnessReceipt(item, scope, reference)))
        .flatMap(({ item }) => harnessImageEntries(item).map(entry => ({ entry, title: item.modelName, prompt: item.prompt,
            aspectRatio: materialAspectRatio({ type: 'image', width: item.width, height: item.height, ratio: item.ratio || item.harnessImage?.ratio, mjRatio: item.mjRatio }),
        })))
        .sort((a, b) => b.entry.createdAt - a.entry.createdAt);
}

function matchesHarnessReceipt(item: HistoryItem, scope: string, reference: HarnessImageReference, messageId = reference.messageId): boolean {
    const meta = item.harnessImage;
    return !!meta && meta.scope === scope && meta.requestId === reference.requestId
        && (!messageId || meta.messageId === messageId) && reference.historyIds.includes(item.id);
}

export function HarnessImagePlaceholder({ record }: { record: HarnessImageRecord }) {
    useUiLanguage();
    const active = record.item.status === 'generating' && !record.error && (!record.recovered || record.querying);
    return <div className={`harness-image-placeholder harness-image-creation${active ? ' is-creating' : ' needs-attention'}`} aria-busy={active}>
        {active ? <div className="harness-image-creation-light" aria-hidden="true" /> : <CircleAlert size={22} strokeWidth={1.2} />}
        <span>{harnessImagePhase(record)}</span>
        {((record.item.status === 'failed' && canRetrieveFlowResult(record.item)) || needsFlowImageOriginal(record.item)) && <button type="button" disabled={record.querying} onClick={() => void refreshHarnessImage(record.item.id, record.item.harnessImage!.scope)}>{tUi('取回原作品')}</button>}
        {active && <div className="harness-image-creation-track" aria-hidden="true"><i /></div>}
    </div>;
}

export function StudioHarnessImages({ scope, references, compact = false, requestId, onRetry, onDelete, hideDetail = false, ownerMessageId, visualOnly = false }: {
    scope: string; references: HarnessImageReference[]; compact?: boolean; requestId?: string; ownerMessageId?: string;
    /** Bot 回执：音频另有播放器，这里只显示图片 / 视频。 */
    visualOnly?: boolean;
    /** 创作台：不显示「查看生成详情」入口，生成中也不另起一行状态（占位卡片已显示进度）。 */
    hideDetail?: boolean;
    onRetry?: (historyId: string, prefs: ChatAgentGenPrefs) => Promise<void>;
    onDelete?: (historyId: string) => Promise<void>;
}) {
    useUiLanguage();
    const records = useHarnessImages();
    const { isDark } = useStudioContentTheme();
    const [view, setView] = useState<'current' | 'history' | 'images'>('current');
    const [savedLayout, setLayout] = useLocalStorage<HarnessGalleryLayout>('qiaodoumayi_harness_image_layout', 'waterfall');
    const layout = savedLayout === 'grid' || savedLayout === 'list' ? savedLayout : 'waterfall';
    const [savedThumbSize, setThumbSize] = useLocalStorage('qiaodoumayi_harness_image_thumb_size', 160);
    const thumbSize = Number.isFinite(savedThumbSize) ? Math.min(320, Math.max(80, savedThumbSize)) : 160;
    const [loaded, setLoaded] = useState(false);
    const [deleting, setDeleting] = useState<string | null>(null);
    const [preview, setPreview] = useState<ReturnType<typeof studioMediaPreview> | null>(null);
    const refKey = references.flatMap(ref => ref.historyIds).join('|');
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const strip = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!copiedId) return;
        const timer = window.setTimeout(() => setCopiedId(null), 1600);
        return () => window.clearTimeout(timer);
    }, [copiedId]);
    useEffect(() => {
        const el = strip.current;
        if (!compact || !el) return;
        const onWheel = (event: WheelEvent) => {
            const origin = event.target instanceof Element ? event.target : null;
            const grid = origin?.closest('.harness-image-grid');
            const scroller = [grid, el].find((node): node is HTMLElement => node instanceof HTMLElement && el.contains(node) && node.scrollWidth > node.clientWidth + 1);
            if (!scroller) return;
            const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
            if (!delta) return;
            event.preventDefault();
            event.stopPropagation();
            scroller.scrollLeft += delta;
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [compact, refKey]);
    useEffect(() => {
        let active = true; setLoaded(false);
        void hydrateHarnessImages(scope, references).catch(error => toastError(String(error))).finally(() => { if (active) setLoaded(true); });
        return () => { active = false; };
    }, [scope, refKey]);
    useEffect(() => { setView('current'); }, [requestId, scope]);
    const groups = useMemo(() => {
        const deleted = loadDeletedHistoryIds();
        return references.map(reference => ({ ...reference, historyIds: reference.historyIds.filter(id => !deleted.has(id)) })).filter(ref => ref.historyIds.length).map(reference => {
            const items = records.filter(({ item }) => matchesHarnessReceipt(item, scope, reference, ownerMessageId) && (!visualOnly || item.type !== 'audio'));
            return { reference, items, messageId: reference.messageId || items[0]?.item.harnessImage?.messageId };
        });
    }, [references, records, scope, ownerMessageId, visualOnly]);
    const current = groups.find(group => group.reference.requestId === requestId) || groups[groups.length - 1];
    const displayed = compact || view === 'history' ? groups : current?.messageId ? groups.filter(group => group.messageId === current.messageId) : current ? [current] : [];
    const gallery = useMemo(() => compact ? [] : harnessConversationImages(scope, references, records), [compact, scope, references, records]);
    const inPlainChat = scope.startsWith('studio-chat:');
    const stripSaves = compact && hideDetail && !inPlainChat ? displayed.flatMap(({ items }) => items).filter(record => record.item.type === 'image' && record.item.status === 'completed' && record.item.harnessImage?.workspaceSaveState !== 'saved') : [];
    const stripWaiting = stripSaves.length > 0 && stripSaves.every(record => record.item.harnessImage?.workspaceSaveState === 'pending');
    const stripRetry = stripSaves.filter(record => record.item.harnessImage?.workspaceSaveState !== 'pending');
    const stripNotice = stripSaves.find(record => record.item.harnessImage?.workspaceSaveError)?.item.harnessImage?.workspaceSaveError;
    return <div className={compact ? 'harness-image-receipts' : 'harness-image-panel'}>
        {!compact && <nav className="harness-image-tabs" aria-label={tUi("图片生成记录")}>
            <div className="harness-image-segmented">
                <button type="button" aria-pressed={view === 'current'} onClick={() => setView('current')}>{tUi("本次生成")}</button>
                <button type="button" aria-pressed={view === 'history'} onClick={() => setView('history')}>{tUi("本会话历史")}</button>
                <button type="button" className="harness-image-gallery-tab" aria-pressed={view === 'images'} onClick={() => setView('images')} title={tUi("查看本会话生成的图片")}><Images size={12} />{tUi("图片")}{gallery.length > 0 && <span>{gallery.length}</span>}</button>
            </div>
            {view === 'images' && <div className="harness-image-view-controls">
                <div className="harness-image-layout-toggle" role="group" aria-label={tUi("图片排列方式")}>
                    {([['waterfall', Columns3, '瀑布流视图'], ['grid', LayoutGrid, '网格视图'], ['list', List, '列表视图']] as const).map(([value, Icon, label]) =>
                        <button type="button" key={value} title={tUi(label)} aria-label={tUi(label)} aria-pressed={layout === value} onClick={() => setLayout(value)}><Icon size={14} /></button>)}
                </div>
                <label className="harness-image-thumb-size" title={tUi("缩略图大小")}>
                    <Image size={14} aria-hidden="true" /><input aria-label={tUi("缩略图大小")} type="range" min={80} max={320} step={8} value={thumbSize} onChange={event => setThumbSize(Number(event.target.value))} /><span>{thumbSize}</span>
                </label>
            </div>}
        </nav>}
        {!compact && view === 'images' ? <StudioHarnessImageGallery key={scope} images={gallery} loaded={loaded} layout={layout} thumbSize={thumbSize} /> : <>
        {!displayed.length && !compact && <div className="harness-image-empty"><Image size={26} strokeWidth={1.4} /><p>{tUi("图片会在这里生成")}</p><span>{tUi("在对话中描述画面，结果自动保存到生成历史。")}</span></div>}
        {compact && hideDetail ? <>
            <div className="harness-image-feed" ref={strip}><div className="harness-image-grid">{displayed.flatMap(({ items }) => items.flatMap(record => {
                const entries = harnessImageEntries(record.item);
                return entries.length ? entries.map(entry => <button type="button" className="harness-image-thumbnail" data-media-type={entry.mediaType} key={entry.id} aria-label={entry.mediaType === 'video' ? tUi("查看生成视频") : tUi("查看生成图片")} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => setPreview(studioMediaPreview(entry, event.currentTarget, { prompt: record.item.prompt, title: record.item.modelName }))}><StudioGenerationMedia entry={entry} suspended={!!preview} /></button>)
                    : [<HarnessImagePlaceholder key={record.item.id} record={record} />];
            }))}</div></div>
            {stripSaves.length > 0 && <div className="harness-workspace-result">{stripWaiting ? <span role="status" className="is-background">{tUi('后台保存到工作区中，可继续对话')}</span> : <>
                {stripNotice && <span role="alert">{stripNotice}</span>}
                <button type="button" onClick={() => { for (const record of stripRetry) requestHarnessWorkspaceSave(record.item.id, scope); }}>{tUi(stripNotice ? '重试保存到工作区' : '保存到工作区')}</button>
            </>}</div>}
        </> : null}
        {!(compact && hideDetail) && <div className="harness-image-feed" ref={compact ? strip : undefined}>{(compact ? displayed : [...displayed].reverse()).map(({ reference, items }) => {
            const first = items[0]?.item;
            const qualityLabel = getChatAgentQualityControls(first?.harnessImage?.modelId).options?.find(option => option.value === first?.harnessImage?.quality)?.label;
            const group = first?.harnessImage?.platformGroup;
            const complete = items.length === reference.historyIds.length && items.every(record => record.item.status === 'completed' && record.saved);
            const failed = items.length > 0 && items.every(record => record.item.status === 'failed');
            const settled = items.length === reference.historyIds.length && items.every(record => record.item.status === 'failed' || (record.item.status === 'completed' && record.saved));
            const status = <div className="harness-image-status" role="status" title={complete ? tUi("已完成 · 已保存到生成历史") : undefined}>{complete ? <Check size={13} /> : settled || items.some(record => record.error) || (!items.length && loaded) ? <CircleAlert size={13} /> : <LoaderCircle size={13} className="harness-image-spinner" />}<span>{complete ? compact ? tUi("已完成") : tUi("已完成 · 已保存到生成历史") : failed ? tUi("生成失败") : settled ? compact ? tUi("部分完成") : tUi("部分完成 · 已保存成功图片") : items.length ? items.map(harnessImagePhase).filter((label, index, all) => all.indexOf(label) === index).join(' · ') : loaded ? tUi("生成记录暂不可用，请检查生成历史") : tUi("正在读取生成记录")}</span>{!compact && first?.harnessImage?.retryOf && <small>{tUi("重试任务")}</small>}</div>;
            return <section className="harness-image-request" key={reference.requestId} data-image-request={reference.requestId}>
                {compact && !complete && (!hideDetail || settled || failed) && status}
                <div className={`harness-image-grid${!compact && items.length === 1 ? ' is-single' : ''}`}>{items.flatMap(record => {
                    const entries = harnessImageEntries(record.item);
                    return entries.length ? entries.map(entry => <button type="button" className="harness-image-thumbnail" data-media-type={entry.mediaType} key={entry.id} aria-label={entry.mediaType === 'video' ? tUi("查看生成视频") : tUi("查看生成图片")} onPointerEnter={preloadLightbox} onFocus={preloadLightbox} onClick={event => setPreview(studioMediaPreview(entry, event.currentTarget, { prompt: record.item.prompt, title: record.item.modelName }))}><StudioGenerationMedia entry={entry} suspended={!!preview} /></button>)
                        : [<HarnessImagePlaceholder key={record.item.id} record={record} />];
                })}</div>
                {!compact && <div className="harness-image-caption">
                    {first && <div className="sg-round-meta harness-image-meta">
                        <span className="sg-model-name" title={first.modelName}>
                            <ModelBrandLogo modelId={first.harnessImage?.modelId || first.modelName} kind={first.type === 'video' ? 'video' : 'image'} isDark={isDark} size={13} fallback={first.type === 'video' ? <Video size={13} /> : <Image size={13} />} />
                            <span>{first.modelName}</span>
                        </span>
                        <span>{first.harnessImage?.ratio === 'Auto' ? tUi("智能比例") : first.harnessImage?.ratio}</span>
                        <span>{first.harnessImage?.resolution === 'Auto' ? tUi("自动清晰度") : first.harnessImage?.resolution}</span>
                        {qualityLabel && <span>{tUi(qualityLabel)}{tUi("质量")}</span>}
                        {group && <span>{isPlatformGroupModelKey(group) ? tUi("模型 Key") : group === PLATFORM_GROUP_AUTO ? tUi("自动分组") : formatPlatformGroupDisplayLabel(group)}</span>}
                        <span>{reference.historyIds.length}{tUi(" 张")}</span>
                    </div>}
                    {first?.prompt && <details className="harness-image-prompt-fold">
                        <summary>
                            <span className="harness-image-prompt">{first.prompt}</span>
                            <button type="button" className="harness-image-prompt-copy" onClick={event => {
                                event.preventDefault();
                                event.stopPropagation();
                                void navigator.clipboard?.writeText(first.prompt || '').then(() => setCopiedId(reference.requestId)).catch(() => {});
                            }}>{copiedId === reference.requestId ? tUi('已复制') : tUi('复制')}</button>
                        </summary>
                        <p className="harness-image-prompt-full">{first.prompt}</p>
                    </details>}
                    {!complete && (!items.length || items.some(record => record.item.status !== 'generating' || record.error || record.recovered)) && status}
                </div>}
                {!compact && items.map(record => (record.item.status === 'failed' || record.error || (record.recovered && record.item.status === 'generating')) ? <div className="harness-image-notice" key={record.item.id}>
                    <p>{record.item.status === 'failed' ? tUi(record.item.errorMsg || '') || tUi("本次任务未能生成图片，可更换模型后重试。") : tUi(record.error || '') || tUi("正在恢复原任务状态")}</p>
                    <div className="harness-image-recovery-actions">
                        {(record.item.status === 'generating' || record.item.geminiVideoReceipt) && <button type="button" disabled={record.querying} onClick={() => void refreshHarnessImage(record.item.id, scope)}><RefreshCw size={12} />{tUi("查询原任务")}</button>}
                        {records.some(next => next.item.harnessImage?.scope === scope && next.item.harnessImage.retryOf === record.item.id)
                            ? <span>{tUi("已重新提交，请查看重试任务")}</span>
                            : onRetry && record.item.type === 'image' && (record.item.status === 'failed' || record.error) && <StudioHarnessImageRetry record={record} onRetry={onRetry} />}
                        {onDelete && record.item.status === 'failed' && <button type="button" className="harness-image-delete" disabled={deleting !== null || !record.saved} onClick={async () => {
                            setDeleting(record.item.id);
                            try { await onDelete(record.item.id); }
                            catch (error) { toastError(error instanceof Error ? error.message : '删除失败，请重试'); }
                            finally { setDeleting(null); }
                        }}><Trash2 size={12} />{deleting === record.item.id ? tUi("正在删除") : tUi("删除记录")}</button>}
                    </div>
                </div> : null)}
                {!inPlainChat && items.filter(record => record.item.type === 'image' && record.item.status === 'completed' && record.item.harnessImage?.workspaceSaveState !== 'saved').map(({ item }) => <div className="harness-workspace-result" key={`workspace:${item.id}`}>
                    {item.harnessImage?.workspaceSaveState === 'pending' ? <span role="status" className="is-background">{tUi('后台保存到工作区中，可继续对话')}</span> : <>
                        {item.harnessImage?.workspaceSaveError && <span role="alert">{item.harnessImage.workspaceSaveError}</span>}
                        <button type="button" onClick={() => requestHarnessWorkspaceSave(item.id, scope)}>{tUi(item.harnessImage?.workspaceSaveState === 'error' ? '重试保存到工作区' : '保存到工作区')}</button>
                    </>}
                </div>)}
                {compact && !hideDetail && !inPlainChat && <button type="button" className="harness-image-detail" onClick={() => openHarnessImages(scope, reference.requestId)}>{tUi("查看生成详情")}<ArrowUpRight size={12} /></button>}
            </section>;
        })}</div>}
        </>}
        {preview && createPortal(<LightboxHost key={preview.item.id} item={preview.item} openingMotion={preview.motion} quickOpen fastBackdrop showPromptCopy={false} onClose={() => setPreview(null)} toastLoading={toastLoading} toastSuccess={toastSuccess} toastError={toastError} removeToast={removeToast} />, document.body)}
    </div>;
}
