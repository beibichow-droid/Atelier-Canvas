import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { ChevronDown, Clock3, SlidersHorizontal } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { isHailuoModel, isMiniMaxH3MetasoModel } from '../../config/api.constants';
import { isReplicateModel } from '../../utils/replicate';
import { isKling45Model, kling45SupportsAdaptiveDuration } from '../../utils/kling45Fal';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import type { ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import { GenRatioResolutionPopover } from '../../components/UI/GenRatioResolutionPopover';
import { GEMINI_WEB_EFFORTS, geminiMediaMode, geminiVideoMode, geminiVideoSettings, geminiImageSettings } from '../../config/geminiWebModels';
import { GenSlidingSegmentedRow } from '../../components/UI/SlidingSegmentedRow';
import { RatioShapeIcon } from '../../components/UI/RatioLegendBar';
import { studioGenerationOptions, studioVideoMode, type StudioGenerationDraft } from './studioGeneration';
import { resolveGenQualityControls } from '../../components/nodes/genImageVideo/resolveGenQualityControls';
import { getJimengCanvasModel, getJimengCanvasFixedImageCount } from '../../utils/jimengCanvasModels';
import './studioGeneration.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type ParameterValues = Pick<StudioGenerationDraft, 'kind' | 'ratio' | 'resolution' | 'quality' | 'duration' | 'count' | 'geminiImageFormat' | 'reasoningEffort'> & { videoMode?: string; references?: StudioGenerationDraft['references'] };

function RatioIcon({ value, compact = false, isDark = true }: { value: string; compact?: boolean; isDark?: boolean }) {
    useUiLanguage();
    const match = value.match(/^(\d+(?:\.\d+)?)\s*[:x×]\s*(\d+(?:\.\d+)?)$/i);
    if (compact) return <RatioShapeIcon isDark={isDark} item={{ label: value,
        ratio: match ? [Number(match[1]), Number(match[2])] : null,
        value: /^(auto|自适应)$/i.test(value) ? undefined : value === 'custom' ? '自定义' : value }} />;
    const ratio = match ? Number(match[1]) / Number(match[2]) : 1;
    return <span className="sg-ratio-icon" aria-hidden="true"><i style={{ width: `${Math.max(4, Math.min(18, 18 * ratio))}px`, height: `${Math.max(4, Math.min(18, 18 / ratio))}px` }} /></span>;
}

export function StudioGenerationParameters({ draft, model, activeDropdown, setActiveDropdown, onChange, scopeId = 'studio-generation', options: availableOptions, counts = [1, 2, 4], isDark = true }: {
    draft: ParameterValues;
    model?: ApiConfig;
    activeDropdown: ChatModelDropdownActive;
    setActiveDropdown: Dispatch<SetStateAction<ChatModelDropdownActive>>;
    onChange: (patch: Partial<ParameterValues>) => void;
    scopeId?: string;
    options?: { ratios: string[]; resolutions: string[]; durations: string[]; modes?: Array<{ value: string; label: string }> };
    counts?: readonly number[];
    isDark?: boolean;
}) {
    useUiLanguage();
    const anchor = useRef<HTMLButtonElement>(null);
    const fixedImageCount = draft.kind === 'image' ? getJimengCanvasFixedImageCount(model?.id) : undefined;
    const countLabel = (count: number) => fixedImageCount ? tUi('{0} 张', count * fixedImageCount) : tUi('{0} 个', count);
    const countTitle = fixedImageCount ? tUi('生成数量（每组 {0} 张）', fixedImageCount) : tUi('生成数量');
    const imageAnchor = useRef<HTMLDivElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const canvasImagePicker = scopeId === 'studio-generation' && !!model && (draft.kind === 'image' || !!geminiVideoMode(model.id));
    const webMode = canvasImagePicker && geminiMediaMode(model.id);
    const web = webMode && (draft.kind === 'video' ? geminiVideoSettings(draft) : geminiImageSettings(draft));
    const quality = canvasImagePicker && getJimengCanvasModel(model.id)?.qualities
        ? resolveGenQualityControls('gen-image', model.id, { gptImageQuality: draft.quality }) : undefined;
    const open = activeDropdown?.nodeId === scopeId && activeDropdown.type === 'parameters';
    const options = availableOptions ?? (model ? studioGenerationOptions(model, draft) : { ratios: [], resolutions: [], durations: [], modes: [] });
    const videoParams = draft.kind === 'video' && model && (isHailuoModel(model.id) || isMiniMaxH3MetasoModel(model.id))
        ? resolveVideoToolbarParamOptions(model.id, { resolution: draft.resolution, duration: draft.duration }) : undefined;
    const durations = videoParams ? options.durations.filter(value => videoParams.durationOptions.includes(value)) : options.durations;
    useEffect(() => {
        if (videoParams && durations.length > 0 && !durations.includes(draft.duration)) onChange({ duration: durations[0] });
    }, [videoParams, durations, draft.duration, onChange]);
    const modes = options.modes || [];
    const selectedMode = studioVideoMode({ videoMode: draft.videoMode || '', references: draft.references || [] }, modes);
    const kling45 = isKling45Model(model?.id);
    const hideSize = selectedMode === 'regeneration' || (kling45 && selectedMode === 'draft');
    const hideRatio = hideSize || (kling45 && (selectedMode === 'frames' || !!draft.references?.length));
    const panelId = `${scopeId}-parameters`;
    useEffect(() => {
        if (!open) return;
        const menu = canvasImagePicker ? panel.current?.closest('[data-gen-node-portal-dropdown]') : panel.current;
        const trigger = canvasImagePicker ? imageAnchor.current?.querySelector('button') : anchor.current;
        const dismiss = (event: PointerEvent) => {
            if (!trigger?.contains(event.target as Node) && !menu?.contains(event.target as Node)) setActiveDropdown(null);
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { setActiveDropdown(null); trigger?.focus(); }
        };
        window.addEventListener('pointerdown', dismiss, true);
        window.addEventListener('keydown', escape);
        menu?.querySelector<HTMLButtonElement>('button[aria-pressed="true"], button[aria-selected="true"], button[data-dropdown-option-selected="true"]')?.focus();
        return () => { window.removeEventListener('pointerdown', dismiss, true); window.removeEventListener('keydown', escape); };
    }, [open, canvasImagePicker, setActiveDropdown]);
    const durationRow = useRef<HTMLDivElement>(null);
    const scrollDurations = draft.kind === 'video' && durations.length > 8;
    useEffect(() => {
        const row = durationRow.current;
        if (!open || !row) return;
        const align = () => {
            const active = row.querySelector<HTMLElement>('[aria-pressed="true"]');
            if (active && row.clientWidth) row.scrollLeft = Math.max(0, active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2);
        };
        align();
        const frame = requestAnimationFrame(align);
        const onWheel = (event: WheelEvent) => {
            if (row.scrollWidth <= row.clientWidth) return;
            const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
            if (!delta) return;
            event.preventDefault();
            row.scrollLeft += delta;
        };
        row.addEventListener('wheel', onWheel, { passive: false });
        return () => { cancelAnimationFrame(frame); row.removeEventListener('wheel', onWheel); };
    }, [open, draft.duration, scrollDurations]);
    const label = (value: string) => /^(auto|自适应)$/i.test(value) ? '自动' : value;
    if (canvasImagePicker) return <div ref={imageAnchor} className="sg-image-parameters" role="group" aria-label={tUi("生成参数")}>
        <GenRatioResolutionPopover nodeId={scopeId} dropdownType="parameters" isDark={isDark}
            activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown}
            selectedRatio={draft.ratio} ratioOptions={options.ratios} hideRatioSection={!options.ratios.length}
            onSelectRatio={ratio => { onChange({ ratio }); imageAnchor.current?.querySelector('button')?.focus(); }}
            resolutionOptions={options.resolutions} selectedResolution={draft.resolution} onSelectResolution={resolution => onChange({ resolution })}
            qualityOptions={quality?.options} selectedQuality={quality?.selected} onSelectQuality={value => onChange({ quality: value })}
            summaryExtra={[web && web.format === 'gif' && 'GIF', countLabel(draft.count)].filter(Boolean).join(' · ')} settingsSlot={<div ref={panel} id={panelId}>
                {web && draft.kind === 'image' && <div className="mt-3"><div className="qiaodoumayi-gen-popover-label">{tUi('格式')}</div>
                    <GenSlidingSegmentedRow isDark={isDark} ariaLabel={tUi('格式')} selected={web.format} options={[{ value: 'image', label: tUi('图片') }, { value: 'gif', label: 'GIF' }]}
                        onSelect={geminiImageFormat => onChange({ geminiImageFormat, ratio: geminiImageSettings({ ratio: draft.ratio, geminiImageFormat }).ratio })} /></div>}
                {web && webMode !== 'auto' && <div className="mt-3"><div className="qiaodoumayi-gen-popover-label">{tUi('思考等级')}</div>
                    <GenSlidingSegmentedRow isDark={isDark} ariaLabel={tUi('思考等级')} options={GEMINI_WEB_EFFORTS.map(({ value, label }) => ({ value, label: tUi(label) }))} selected={web.effort} onSelect={reasoningEffort => onChange({ reasoningEffort })} /></div>}
                <div className="qiaodoumayi-gen-size-section mt-3">
                <div className="qiaodoumayi-gen-popover-label">{countTitle}</div>
                <GenSlidingSegmentedRow isDark={isDark} options={counts.map(count => ({ value: String(count), label: fixedImageCount ? countLabel(count) : String(count) }))}
                    selected={String(draft.count)} onSelect={value => onChange({ count: Number(value) })} ariaLabel={tUi("生成数量")} />
                </div>
            </div>} />
    </div>;
    const choices = (field: 'resolution' | 'duration', values: string[], title: string) => values.length > 0 && <fieldset>
        <legend>{title}</legend><div ref={field === 'duration' && scrollDurations ? durationRow : undefined} className={`sg-param-options${field === 'duration' && scrollDurations ? ' is-scroll' : ''}`}>
            {values.map(value => <button type="button" key={value} aria-label={`${title} ${label(value)}`} aria-pressed={draft[field] === value} onClick={() => onChange({ [field]: value,
                ...(field === 'resolution' && videoParams && model ? { duration: resolveVideoToolbarParamOptions(model.id, { resolution: value, duration: draft.duration }).selectedDuration } : {}),
            })}>{label(value)}</button>)}
        </div>
    </fieldset>;
    return <>
        <button ref={anchor} type="button" className="sg-parameter-summary" aria-label={tUi("生成参数")} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
            disabled={!model} onClick={() => setActiveDropdown(open ? null : { nodeId: scopeId, type: 'parameters' })}>
            {draft.kind === 'video' && modes.length > 0 && <span>{modes.find(mode => mode.value === selectedMode)?.label}</span>}
            {!hideRatio && options.ratios.length ? <>{draft.kind === 'video' && modes.length > 0 && <b>·</b>}<RatioIcon value={draft.ratio} /><span>{label(draft.ratio)}</span></> : !modes.length && <SlidersHorizontal size={13} />}
            {!hideSize && !!options.resolutions.length && <><b>·</b><span>{label(draft.resolution)}</span></>}
            {!hideSize && draft.kind === 'video' && !!durations.length && <><b>·</b><Clock3 size={12} /><span>{label(draft.duration)}</span></>}
            <b>·</b><span>{countLabel(draft.count)}</span><ChevronDown size={12} />
        </button>
        <FloatingPortalMenu open={open} anchorRef={anchor} isDark={isDark} placement="above" gap={10} minWidth={0} className="sg-popup sg-parameter-menu">
            <div ref={panel} id={panelId} role="dialog" aria-label={tUi("生成参数设置")}>
                {draft.kind === 'video' && modes.length > 0 && <fieldset><legend>{tUi("生成方式")}</legend><div className={`sg-param-options${modes.length >= 4 && modes.some(mode => [...mode.label].length >= 6) ? ' is-grid' : modes.length >= 4 ? ' is-compact' : ''}`}>
                    {modes.map(mode => <button type="button" key={mode.value} aria-label={tUi("生成方式 {0}", mode.label)} aria-pressed={selectedMode === mode.value} onClick={() => onChange({ videoMode: mode.value })}>{mode.label}</button>)}
                </div></fieldset>}
                {kling45 && hideSize && <p>{tUi('选择一条同账号 14 天内的 480p 草稿，输出 1080p。')}</p>}
                {!hideRatio && !!options.ratios.length && <fieldset><legend>{tUi("比例")}</legend><div className="sg-ratio-options">
                    {options.ratios.map(ratio => <button type="button" key={ratio} aria-label={tUi("比例 {0}", label(ratio))} aria-pressed={draft.ratio === ratio} data-freeform-ratio={!/^(?:auto|自适应|自定义|custom|\d+(?:\.\d+)?\s*[:x×]\s*\d+(?:\.\d+)?)$/i.test(ratio) ? 'true' : undefined} onClick={() => onChange({ ratio })}><RatioIcon value={ratio} compact isDark={isDark} /><span>{label(ratio)}</span></button>)}
                </div></fieldset>}
                {!hideSize && choices('resolution', options.resolutions, draft.kind === 'video' ? '清晰度' : '分辨率')}
                {!hideSize && draft.kind === 'video' && choices('duration', kling45 && kling45SupportsAdaptiveDuration(model?.id) ? ['自适应', ...durations] : durations, '生成时长')}
                <fieldset><legend>{countTitle}</legend><div className="sg-param-options">{counts.map(count => <button type="button" key={count} aria-label={fixedImageCount ? tUi('生成 {0} 张图片', count * fixedImageCount) : tUi("生成 {0} 个作品", count)} aria-pressed={draft.count === count} onClick={() => onChange({ count })}>{fixedImageCount ? countLabel(count) : count}</button>)}</div></fieldset>
            </div>
        </FloatingPortalMenu>
    </>;
}
