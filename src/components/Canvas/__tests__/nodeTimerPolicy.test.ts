import { expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { wantsNodeGenerationTimer as wants } from '../nodeTimerPolicy';
const node = (type: CanvasNode['type'], patch: Partial<CanvasNode> = {}): CanvasNode => ({ id: 'n', type, x: 0, y: 0, width: 100, height: 100, content: '', ...patch });
it.each(['gen-image', 'gen-video', 'gen-music', 'gen-speech', 'generate-character-image', 'generate-scene-image',
    'generate-character-video', 'generate-scene-video', 'motion-control', 'rh-app', 'rh-comfy', 'storyboard-chart-node'] as CanvasNode['type'][])(
    '%s follows the existing runtime signal and global switch', type => {
        expect(wants(node(type), true, true)).toBe(true);
        expect(wants(node(type), true, false)).toBe(false);
        expect(wants(node(type), false, true)).toBe(false);
        expect(wants(node(type, { settings: { isGenerating: true } }), false, true)).toBe(true);
    });
it.each(['gen-image', 'gen-video'] as const)('%s old result must not stop an active runtime timer', type => {
    const result = node(type, { content: 'https://example.test/result', settings: { progress: 100, isGenerating: true } });
    expect(wants(result, true, true)).toBe(true);
    expect(wants(result, false, true)).toBe(false);
});
it('recognizes generated image lists as completed results', () => {
    expect(wants(node('gen-image', { settings: { generatedImages: [{ id: 'a', thumbUrl: 'thumb', fullUrl: 'full', createdAt: 1 }], isGenerating: true, progress: 100 } }), false, true)).toBe(false);
});
it.each(['preview', 'input-image'] as const)('%s expand preview requires a start timestamp', type => {
    expect(wants(node(type, { settings: { _expandPending: true } }), false, true)).toBe(false);
    const expanding = node(type, { settings: { _expandPending: true, _expandTaskStartTime: 1 } });
    expect(wants(expanding, false, true)).toBe(true);
    expect(wants(expanding, false, false)).toBe(false);
});
it('does not mount generation timers on unrelated node types', () => {
    expect(wants(node('text-node', { isGenerating: true }), true, true)).toBe(false);
});
