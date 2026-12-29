import { describe, expect, it } from 'vitest';
import {
    applyJimengExpandOutputSize,
    buildJimengOutpaintPrompt,
    getJimengOutpaintFrame,
    snapJimengExpandOutputSize,
} from '../expandCanvas';

describe('jimeng outpaint frame', () => {
    it('maps 1.5x original ratio to symmetric 0.25 margins', () => {
        const frame = getJimengOutpaintFrame(1024, 1024, 'Auto', 1.5, 1.5, 1.5);
        expect(frame.outputWidth).toBe(1536);
        expect(frame.outputHeight).toBe(1536);
        expect(frame.left).toBeCloseTo(0.25, 5);
        expect(frame.right).toBeCloseTo(0.25, 5);
        expect(frame.top).toBeCloseTo(0.25, 5);
        expect(frame.bottom).toBeCloseTo(0.25, 5);
    });

    it('keeps the source on the left when offset is 0', () => {
        const frame = getJimengOutpaintFrame(1000, 1000, 'Auto', 2, 2, 1, 0, 0.5);
        expect(frame.outputWidth).toBe(2000);
        expect(frame.left).toBeCloseTo(0, 5);
        expect(frame.right).toBeCloseTo(1, 5);
    });

    it('puts output pixels onto Seedream JSON bodies', () => {
        const payload: Record<string, unknown> = {
            prompt: '扩展草地',
            parameters: { size: '2K' },
        };
        expect(applyJimengExpandOutputSize(payload, 1536, 1024)).toBe('1536x1024');
        expect(payload.size).toBe('1536x1024');
        expect((payload.parameters as { size: string }).size).toBe('1536x1024');
        expect(String(payload.prompt)).toContain('1536x1024');
    });

    it('snaps custom expand pixels to API-legal multiples of 16', () => {
        expect(snapJimengExpandOutputSize(1773, 2364)).toEqual({ width: 1776, height: 2368 });
        expect(applyJimengExpandOutputSize({ parameters: { size: '2K' } }, 1773, 2364)).toBe('1776x2368');
    });

    it('keeps an empty prompt fillable', () => {
        const prompt = buildJimengOutpaintPrompt('', {
            top: 0.25,
            right: 0.25,
            bottom: 0.25,
            left: 0.25,
        });
        expect(prompt).toContain('向外扩展画面');
        expect(prompt).toContain('0.250');
    });
});
