import { describe, expect, it } from 'vitest';
import {
    cycleGenerationConnectionFlowMode,
    GENERATION_CONNECTION_FLOW_MODE_OPTIONS,
    isGenerationConnectionFlowEnabled,
    parseGenerationConnectionFlowMode,
} from '../generationConnectionFlowMode';

describe('generation connection flow mode', () => {
    it('parses legacy boolean storage and treats jimeng as default', () => {
        expect(parseGenerationConnectionFlowMode(null)).toBe('default');
        expect(parseGenerationConnectionFlowMode(true)).toBe('default');
        expect(parseGenerationConnectionFlowMode('true')).toBe('default');
        expect(parseGenerationConnectionFlowMode('default')).toBe('default');
        expect(parseGenerationConnectionFlowMode('custom')).toBe('custom');
        expect(parseGenerationConnectionFlowMode('jimeng')).toBe('default');
        expect(parseGenerationConnectionFlowMode(false)).toBe('off');
        expect(parseGenerationConnectionFlowMode('false')).toBe('off');
        expect(parseGenerationConnectionFlowMode('off')).toBe('off');
    });

    it('cycles default → off → default', () => {
        expect(cycleGenerationConnectionFlowMode('default')).toBe('off');
        expect(cycleGenerationConnectionFlowMode('off')).toBe('default');
        expect(cycleGenerationConnectionFlowMode('custom')).toBe('off');
        expect(isGenerationConnectionFlowEnabled('custom')).toBe(true);
        expect(isGenerationConnectionFlowEnabled('default')).toBe(true);
        expect(isGenerationConnectionFlowEnabled('off')).toBe(false);
    });

    it('lists menu options as 关闭 / 默认 / 自定义', () => {
        expect(GENERATION_CONNECTION_FLOW_MODE_OPTIONS.map((option) => option.label)).toEqual([
            '关闭',
            '默认',
            '自定义',
        ]);
    });
});
