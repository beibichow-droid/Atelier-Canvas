/**
 * 分镜镜头：新建空白镜头时从上一镜头继承的生成参数（不含文案、媒体、状态）
 */
const SHOT_SETTINGS_KEYS = [
    'model',
    'ratio',
    'duration',
    'resolution',
    'seedanceVolcGenerateAudio',
    'seedanceGenerateAudio',
    'seedanceOutputFormat',
    'seedanceBitrateMode',
    'seedanceVolcIsUploadAsset',
    'seedanceVolcNsfw',
    'seedanceVolcMcpWebSearch',
    'seedanceVolcCameraFixed',
    'enableFrames',
    'enableHD',
    'veoFramesMode',
    'wanAudio',
    'promptExtend',
    'promptExpansionMode',
    'h3MaxFalTurbo',
    'h3MaxFalDirector',
    'h3MaxFalCameraControls',
    'h3MaxFalCameraTrajectory',
    'h3MaxFalLipSync',
    'h3MaxFalLipSyncTranscription',
    'h3MaxFalReframe',
    'h3MaxFalReferenceDirector',
    'wanWatermark',
    'wan30Prime',
    'enableThinking',
    'wan26AudioConfig',
    'wan26MultiShot',
    'klingSubjects',
    'klingVideos',
    'klingImages',
] as const;

export function pickShotSettingsForNewShot(
    source: Record<string, unknown> | undefined | null
): Record<string, unknown> {
    if (!source) return {};
    const out: Record<string, unknown> = {};
    for (const key of SHOT_SETTINGS_KEYS) {
        if (source[key] !== undefined) out[key] = source[key];
    }
    return out;
}
