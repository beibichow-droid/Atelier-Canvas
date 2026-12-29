export const GENERATION_NODE_ANIMATION_MODES = ['default', 'off', 'starfield', 'thinking', 'blocks', 'progress', 'viewfinder', 'flow'] as const;

export type GenerationNodeAnimationMode = (typeof GENERATION_NODE_ANIMATION_MODES)[number];

export const GENERATION_NODE_ANIMATION_MODE_OPTIONS: ReadonlyArray<{
    id: GenerationNodeAnimationMode;
    label: string;
}> = [
    { id: 'off', label: '简约' },
    { id: 'default', label: '点阵' },
    { id: 'starfield', label: '星闪' },
    { id: 'thinking', label: '思考' },
    { id: 'blocks', label: '积木' },
    { id: 'progress', label: '进度' },
    { id: 'viewfinder', label: '取景' },
    { id: 'flow', label: '流光' },
];

export function parseGenerationNodeAnimationMode(raw: unknown): GenerationNodeAnimationMode {
    if (raw === false || raw === 'false' || raw === 'off') return 'off';
    if (raw === 'jimeng' || raw === 'starfield') return 'starfield';
    if (raw === 'thinking') return 'thinking';
    if (raw === 'blocks') return 'blocks';
    if (raw === 'progress') return 'progress';
    if (raw === 'viewfinder') return 'viewfinder';
    if (raw === 'flow') return 'flow';
    return 'default';
}

export function isGenerationNodeAnimationEnabled(mode: GenerationNodeAnimationMode): boolean {
    return mode !== 'off';
}

export function cycleGenerationNodeAnimationMode(
    mode: GenerationNodeAnimationMode,
): GenerationNodeAnimationMode {
    if (mode === 'default') return 'off';
    if (mode === 'off') return 'starfield';
    if (mode === 'starfield') return 'thinking';
    if (mode === 'thinking') return 'blocks';
    if (mode === 'blocks') return 'progress';
    if (mode === 'progress') return 'viewfinder';
    if (mode === 'viewfinder') return 'flow';
    return 'default';
}
