import { describe, expect, it, vi } from 'vitest';
vi.mock('../../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: vi.fn() }));
import { fillBarPosition, fillPanelPosition, fillPreviewPosition, fillPreviewMaskPixels, fillMaskPixels, fillPrompt, runPhotoCraftFill } from './fill';
import type { PhotoCraftBridge, PhotoCraftSelection } from './persistence';

it('keeps a floating selection toolbar inside its viewport at every edge', () => {
    for (const x of [-500, 0, 900]) for (const y of [-300, 0, 700]) {
        const selection: PhotoCraftSelection = { bounds: [], editing: false, screen: { x, y, width: 40, height: 40 }, viewport: { x: 30, y: 50, width: 800, height: 600 } };
        const position = fillBarPosition(selection, 316, 38);
        expect(position.left).toBeGreaterThanOrEqual(38); expect(position.left + 316).toBeLessThanOrEqual(822);
        expect(position.top).toBeGreaterThanOrEqual(58); expect(position.top + 38).toBeLessThanOrEqual(642);
    }
});

it('follows the selection toolbar with an eight pixel gap and flips above near the bottom', () => {
    const toolbar = { width: 228, height: 38 }, panel = { width: 780, height: 136 };
    const selection: PhotoCraftSelection = { bounds: [], editing: false, screen: { x: 500, y: 200, width: 200, height: 100 }, viewport: { x: 30, y: 50, width: 1200, height: 800 } };
    const initial = fillPanelPosition(selection, toolbar, panel);
    expect(initial).toEqual({ left: 210, top: 354 });
    selection.screen.x += 100; selection.screen.y += 50;
    expect(fillPanelPosition(selection, toolbar, panel)).toEqual({ left: 310, top: 404 });
    selection.screen.y = 700;
    const anchor = fillBarPosition(selection, toolbar.width, toolbar.height);
    const flipped = fillPanelPosition(selection, toolbar, panel);
    expect(flipped.top + panel.height).toBe(anchor.top - 8);
    for (const x of [-500, 1400]) {
        selection.screen.x = x;
        const position = fillPanelPosition(selection, toolbar, panel);
        expect(position.left).toBeGreaterThanOrEqual(38);
        expect(position.left + panel.width).toBeLessThanOrEqual(1222);
    }
});

it('preserves holes, feather coverage and transparent padding in provider masks', () => {
    const { mask, guide } = fillMaskPixels(new Uint8ClampedArray([0,0,0,255, 128,128,128,255, 255,255,255,255, 255,255,255,0]));
    expect([...mask]).toEqual([0,0,0,255, 128,128,128,127, 255,255,255,0, 0,0,0,255]);
    expect([guide[3],guide[7],guide[11],guide[15]]).toEqual([0,54,107,0]);
    expect([...fillMaskPixels(new Uint8ClampedArray([128,128,128,255,255,255,255,255]), false).mask]).toEqual([128,128,128,255,255,255,255,255]);
    expect(fillPrompt('  ')).toContain('补全背景');
    expect(fillPrompt('换成红花')).toContain('换成红花');
    expect(fillPrompt('参考图1的花朵', 2)).toContain('第三张起是用户参考图');
    expect(fillPrompt('参考图1的花朵', 2)).toContain('参考图 1 至 2');
});

it('aligns the cropped preview with the selection at different zoom and pan offsets', () => {
    const selection: PhotoCraftSelection = { bounds: [228, 328, 996, 840], editing: false,
        screen: { x: 200, y: 200, width: 384, height: 256 }, viewport: { x: 40, y: 62, width: 900, height: 700 } };
    const crop = { x: 100, y: 200, width: 1024, height: 768 };
    expect(fillPreviewPosition(selection, crop)).toEqual({ left: 96, top: 74, width: 512, height: 384 });
    selection.screen = { x: 300, y: 250, width: 768, height: 512 };
    expect(fillPreviewPosition(selection, crop)).toEqual({ left: 132, top: 60, width: 1024, height: 768 });
});

it('makes the loading preview transparent outside the selection and preserves feather coverage', () => {
    const pixels = new Uint8ClampedArray([0,0,0,255, 128,128,128,255, 255,255,255,255, 255,255,255,0]);
    expect([...fillPreviewMaskPixels(pixels)].filter((_, index) => index % 4 === 3)).toEqual([0,128,255,0]);
});

describe('fill request lifecycle', () => {
    const setup = () => {
        const request = vi.fn(async (action: string) => action === 'fillSnapshot' ? { fillToken: 7, image: new Uint8Array(), project: new Uint8Array() } : {});
        const run = vi.fn();
        return { request, input: { api: { ready: Promise.resolve(), request } as unknown as PhotoCraftBridge,
            run, config: { id: 'test' } as any, prompt: '', resolution: '2K', settings: {}, valid: () => true, onProgress: vi.fn() } };
    };
    it('releases the native lock after invalid snapshots without submitting a paid request', async () => {
        const f = setup();
        await expect(runPhotoCraftFill(f.input)).rejects.toThrow('选区');
        expect(f.input.run).not.toHaveBeenCalled();
        expect(f.request.mock.calls.map(c => c[0])).toEqual(['fillSnapshot','fillFinish']);
    });
    it('cannot dispatch after disposal or contact a replacement editor', async () => {
        const f = setup(); f.input.valid = () => false;
        await expect(runPhotoCraftFill(f.input)).rejects.toThrow('会话');
        expect(f.request).not.toHaveBeenCalled();
        let current = true;
        f.input.valid = () => current;
        f.request.mockImplementation(async () => { current = false; return { fillToken: 7, image: new Uint8Array(), project: new Uint8Array() }; });
        await expect(runPhotoCraftFill(f.input)).rejects.toThrow('会话');
        expect(f.request).toHaveBeenCalledOnce(); expect(f.input.run).not.toHaveBeenCalled();
    });
    it('releases the same editor lock when its document lease expires', async () => {
        const f = setup(); let current = true;
        f.input.valid = () => current;
        f.request.mockImplementation(async () => { current = false; return { fillToken: 7, image: new Uint8Array(), project: new Uint8Array() }; });
        await expect(runPhotoCraftFill({ ...f.input, connected: () => true })).rejects.toThrow('会话');
        expect(f.request.mock.calls.map(c => c[0])).toEqual(['fillSnapshot','fillFinish']);
        expect(f.input.run).not.toHaveBeenCalled();
    });
});
