import { truncateLabelHead3 } from '../config/api.constants';
import {
    isKlingO1FalFamily,
    isKlingO1Model,
    isKlingO3FalFamily,
    isKlingOmniVideoModel,
    isKlingV3OmniModel,
    isKlingV25TurboUiModel,
    isKlingV26UiModel,
    isKlingV3Model,
    isKlingV3UiModel,
    isSoraProModel,
    isWan26Model,
    showsKlingMultiShotUiModel,
} from '../config/api.constants';
import { buildGenVideoSettingsSummaryLabel, resolveVideoToolbarParamOptions } from './genVideoSettingsParams';
import { estimateGenImageToolbarReservedPx } from './genImageToolbarLayout';

export type GenVideoToolbarReservedOptions = {
    settings: Record<string, unknown>;
    currentModel: string;
    showOss?: boolean;
    ossLabel?: string;
    showPlatform?: boolean;
    platformLabel?: string;
    /** Kling v2.5 Fal 等 Fal 变体 id，与节点内局部变量一致 */
    isKlingV25Fal?: boolean;
    isKlingV26Fal?: boolean;
    isKlingV3Fal?: boolean;
};

function pushTruncated(labels: string[], label: string | undefined | null, compact = true): void {
    const s = String(label || '').trim();
    if (!s) return;
    labels.push(compact ? truncateLabelHead3(s) : s);
}

/** 与 gen-video 底栏可见控件对齐，估算右侧参数区宽度 */
export function estimateGenVideoToolbarReservedPx(opts: GenVideoToolbarReservedOptions): number {
    const { settings, currentModel } = opts;
    const labels: string[] = [];

    if (opts.showOss && opts.ossLabel) {
        pushTruncated(labels, opts.ossLabel);
    }
    if (opts.showPlatform) {
        pushTruncated(labels, opts.platformLabel || 'default');
    }

    // 合并摘要芯片：模式 · 比例 · 清晰度 · 时长（有声时略加宽）
    const videoParams = resolveVideoToolbarParamOptions(currentModel, settings);
    const modeLabel = videoParams.grok15ModeOptions.length > 0
        ? videoParams.grok15ModeOptions.find((o) => o.value === (videoParams.customMode ?? videoParams.grok15WorkflowMode))?.label
        : videoParams.showGenMode
          ? videoParams.framesMode
              ? videoParams.modeLabels?.frames
              : videoParams.modeLabels?.reference
          : undefined;
    const summary = buildGenVideoSettingsSummaryLabel({
        modeLabel,
        ratio: videoParams.showRatioSection
            ? String(settings.ratio || 'Auto')
            : undefined,
        resolution: videoParams.showResolutionSection
            ? videoParams.selectedResolution || undefined
            : undefined,
        duration: videoParams.showDurationSection
            ? videoParams.selectedDuration || undefined
            : undefined,
    });
    labels.push(summary || '1:1 · 720p · 5s');
    if (videoParams.showAudio && videoParams.audioEnabled) {
        labels.push('♪');
    }

    if (isSoraProModel(currentModel)) {
        labels.push('HD');
    }

    if (isWan26Model(currentModel)) {
        labels.push('多镜头');
        const audioConfig = String(settings.wan26AudioConfig || 'none');
        labels.push(audioConfig === 'none' ? '无音频' : audioConfig === 'auto' ? '自动配乐' : '音频');
    }

    if (isKlingV25TurboUiModel(currentModel) && !opts.isKlingV25Fal) {
        const res = String(settings.klingV25Resolution || 'std');
        labels.push(res === 'pro' ? 'pro (高表现)' : 'std (高性能)');
    }

    if (isKlingV26UiModel(currentModel)) {
        if (opts.isKlingV26Fal) {
            labels.push(
                String(settings.klingV26Sound || 'off') === 'on' ? '声音 on' : '声音 off',
            );
        } else {
            const res = String(settings.klingV26Resolution || 'std');
            labels.push(res === 'pro' ? 'pro (高表现)' : 'std (高性能)');
            labels.push(
                String(settings.klingV26Sound || 'off') === 'on' ? '声音 on' : '声音 off',
            );
        }
    }

    if (isKlingV3UiModel(currentModel)) {
        labels.push(
            String(settings.klingV3Sound || 'on') === 'on' ? '声音 on' : '声音 off',
        );
    }

    if (currentModel === 'flux-3-fal') {
        const workflow = String(settings.flux3WorkflowMode || 't2v');
        if (workflow !== 'edit') {
            labels.push(settings.flux3GenerateAudio === false ? '无声' : '有声');
        }
    }

    if (isKlingO3FalFamily(currentModel)) {
        const workflow = String(settings.klingNative4kWorkflowMode || 't2v');
        if (workflow === 'edit' || workflow === 'v2v-ref') {
            labels.push(
                String(settings.klingNative4kKeepAudio || 'on') === 'on' ? '保留原声' : '去掉原声',
            );
        } else if (!isKlingO1FalFamily(currentModel)) {
            labels.push(
                String(settings.klingNative4kSound || 'off') === 'on' ? '声音 on' : '声音 off',
            );
        }
    }

    if (currentModel === 'happy-horse-fal') {
        const workflow = String(settings.happyHorseWorkflowMode || 't2v');
        if (workflow === 'edit') {
            labels.push(
                String(settings.happyHorseAudioSetting || 'auto') === 'origin' ? '保留原声' : '智能配音',
            );
        }
    }

    if (isKlingOmniVideoModel(currentModel)) {
        if (isKlingV3OmniModel(currentModel)) {
            const hasVideo = !!(settings.klingVideoUrl || settings.klingVideoFile);
            const sound = hasVideo ? 'off' : String(settings.klingV3Sound || 'on');
            labels.push(sound === 'on' ? '声音 on' : '声音 off');
        }
        labels.push('主体');
        labels.push('视频');
        labels.push('图片');
    } else if (isKlingV3Model(currentModel)) {
        if (showsKlingMultiShotUiModel(currentModel)) {
            labels.push('智能分镜');
        }
        labels.push('主体');
    }

    if (isKlingO1Model(currentModel)) {
        // omni 已覆盖；保留无额外
    }

    return estimateGenImageToolbarReservedPx({
        paramLabels: labels,
        ossCheckboxPx: opts.showOss ? 18 : 0,
    });
}
