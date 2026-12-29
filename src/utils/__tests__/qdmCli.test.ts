import { describe, expect, it } from 'vitest';
import { canvasActionToCliArgs, getQdmCliMode } from '../qdmCli';

describe('qdm CLI generation mapping', () => {
    it('keeps an inline run_generation prompt, including compatibility text fields', () => {
        expect(
            canvasActionToCliArgs('run_generation', {
                nodeId: 'g1',
                settings: { text: '完整生成提示词' },
            }),
        ).toEqual(['run', 'g1', '--prompt', '完整生成提示词', '--json']);
    });

    it('defaults writes to the in-process bridge until CLI is explicitly enabled', () => {
        expect(getQdmCliMode()).toBe('off');
    });
});
