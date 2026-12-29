export const GENERATION_CONNECTION_FLOW_MODES = ['default', 'custom', 'off'] as const;

export type GenerationConnectionFlowMode = (typeof GENERATION_CONNECTION_FLOW_MODES)[number];

export const GENERATION_CONNECTION_FLOW_MODE_OPTIONS: ReadonlyArray<{
    id: GenerationConnectionFlowMode;
    label: string;
}> = [
    { id: 'off', label: '关闭' },
    { id: 'default', label: '默认' },
    { id: 'custom', label: '自定义' },
];

export function parseGenerationConnectionFlowMode(raw: unknown): GenerationConnectionFlowMode {
    if (raw === false || raw === 'false' || raw === 'off') return 'off';
    if (raw === 'custom') return 'custom';
    return 'default';
}

export function isGenerationConnectionFlowEnabled(mode: GenerationConnectionFlowMode): boolean {
    return mode !== 'off';
}

export function cycleGenerationConnectionFlowMode(
    mode: GenerationConnectionFlowMode,
): GenerationConnectionFlowMode {
    return mode === 'off' ? 'default' : 'off';
}
