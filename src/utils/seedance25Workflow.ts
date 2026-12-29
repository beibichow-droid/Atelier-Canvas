/** Seedance 2.5 原生任务语义；Ark 与 Fal 分别映射字段名。 */
export type Seedance25WorkflowMode = 'auto' | 'reference' | 'frames' | 'edit' | 'extend';
export type Seedance25MediaCounts = { images: number; videos: number; audios: number };
export const SEEDANCE25_MEDIA_LIMITS = { images: 30, videos: 10, audios: 10, total: 50 } as const;

export function resolveSeedance25WorkflowMode(
    settings: Record<string, unknown> = {}, supportsFrames = true,
): Seedance25WorkflowMode {
    const mode = settings.seedance25WorkflowMode;
    if (mode === 'auto' || mode === 'reference' || mode === 'edit' || mode === 'extend') return mode;
    return supportsFrames && (mode === 'frames' || settings.veoFramesMode) ? 'frames' : 'auto';
}

export function seedance25WorkflowConstraints(mode: Seedance25WorkflowMode, hasVideo: boolean) {
    const automaticVideo = mode === 'auto' && hasVideo;
    return {
        inheritRatio: automaticVideo || mode === 'frames' || mode === 'edit' || mode === 'extend',
        inheritDuration: automaticVideo || mode === 'edit',
    };
}

export function assertSeedance25WorkflowInputs(mode: Seedance25WorkflowMode, counts: Seedance25MediaCounts): void {
    if (counts.images > 30 || counts.videos > 10 || counts.audios > 10 || counts.images + counts.videos + counts.audios > 50) {
        throw new Error('Seedance 2.5 最多支持 30 张图片、10 个视频、10 段音频，合计 50 个素材；请减少素材后重试');
    }
    if ((mode === 'edit' || mode === 'extend') && counts.videos === 0) {
        throw new Error(`Seedance 2.5 ${mode === 'edit' ? '视频编辑' : '视频延长'}需要至少一条参考视频`);
    }
    if (mode === 'frames' && (counts.images < 1 || counts.images > 2 || counts.videos > 0 || counts.audios > 0)) {
        throw new Error('Seedance 2.5 首尾帧需要 1–2 张图片，不能混入参考视频或音频');
    }
}

export function seedance25WorkflowPrompt(prompt: string, mode: Seedance25WorkflowMode): string {
    if (mode !== 'edit' && mode !== 'extend') return prompt;
    if (!prompt.trim()) throw new Error(`请输入视频${mode === 'edit' ? '编辑内容' : '延长后的内容'}`);
    return `${mode === 'edit' ? '编辑视频' : '延续视频'}：${prompt.trim()}`;
}

export function formatSeedance25TaskError(message: string): string {
    if (/TaskTypeMismatch/i.test(message)) {
        return `所选任务类型与提示词意图不一致，请选择「视频编辑」或「视频延长」，并描述要修改或续写的内容。\n${message}`;
    }
    if (/TaskTypeConstraint|classified.*(?:editing|extension)|识别.*视频编辑|判定.*视频编辑/i.test(message)) {
        return `Seedance 2.5 任务参数冲突：编辑请选择「视频编辑」（比例、时长跟随原片，源视频 4–30 秒）；续写请选择「视频延长」。也可选择「全能参考」使用自适应参数。\n${message}`;
    }
    return message;
}
