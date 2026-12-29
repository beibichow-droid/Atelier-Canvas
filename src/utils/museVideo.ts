/** Soon Muse Video /v1/videos：普通分组 seconds，VIP 分组 duration。 */
export const MUSE_VIDEO_MODEL_ID = 'muse-video';
export const MUSE_VIDEO_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3'];
export const MUSE_VIDEO_DURATIONS = ['10s'];
export const MUSE_VIDEO_RESOLUTIONS = ['720p'];
export const MUSE_VIDEO_MAX_IMAGES = 9;
export const MUSE_VIDEO_VIP_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'];
export const MUSE_VIDEO_VIP_DURATIONS = Array.from({ length: 60 }, (_, i) => `${i + 1}s`);
export const MUSE_VIDEO_VIP_MODES = [
    { value: 'text', label: '文生视频' }, { value: 'frames', label: '首尾帧' },
    { value: 'reference', label: '多参考' }, { value: 'extend', label: '延长视频' },
];

export function museVideoMode(settings: Record<string, unknown>): string {
    const mode = String(settings.museVideoMode || (settings.veoFramesMode ? 'frames' : 'reference'));
    return MUSE_VIDEO_VIP_MODES.some(item => item.value === mode) ? mode : 'reference';
}

export function isMuseVideoModel(modelId: string | undefined | null): boolean {
    return modelId === MUSE_VIDEO_MODEL_ID;
}
