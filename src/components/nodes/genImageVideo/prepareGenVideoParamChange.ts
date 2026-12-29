import type { ModelSettings } from '../../../utils/modelSettingsMemory';
import { applyVideoDurationChange, applyVideoResolutionChange, type VideoResolutionField } from '../../../utils/genVideoSettingsParams';

/** 只准备设置与有序记忆更新，复用已有供应商校正规则。 */
export function prepareGenVideoResolutionChange(model: string, settings: Record<string, unknown>, resolution: string, field: VideoResolutionField) {
    const next = applyVideoResolutionChange(model, settings, resolution, field);
    const saved = field === 'wan26Resolution' ? String(next.wan26Resolution || resolution) : String(next.resolution || resolution);
    const memoryUpdates: Partial<ModelSettings>[] = [{ videoResolution: saved, resolution: saved }];
    if (typeof next.duration === 'string') memoryUpdates.push({ videoDuration: parseInt(next.duration, 10) });
    return { settings: next, memoryUpdates };
}

export function prepareGenVideoDurationChange(model: string, settings: Record<string, unknown>, duration: string) {
    const next = applyVideoDurationChange(model, settings, duration);
    const seconds = duration === '自适应' || duration === '-1' ? -1 : parseInt(duration, 10);
    const memoryUpdates: Partial<ModelSettings>[] = [];
    if (Number.isFinite(seconds)) memoryUpdates.push({ videoDuration: seconds });
    if (typeof next.resolution === 'string' && next.resolution !== settings.resolution) {
        memoryUpdates.push({ videoResolution: next.resolution });
    }
    return { settings: next, memoryUpdates };
}
