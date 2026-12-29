import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import type { HistoryItem } from '../../types';
import type { ApiConfig } from '../../config/api.types';
import { CHARACTER_ACTIONS, actionFrameLayout, defaultActionDraft } from './characterActions';

const mocks = vi.hoisted(() => ({ load: vi.fn(), blob: vi.fn() }));
vi.mock('../localEdit/localEditRuntime', () => ({ loadLocalImage: mocks.load, localImageBlob: mocks.blob }));
vi.mock('./characterActionPoses', () => ({ actionPoseUrl: () => 'pose-reference.png' }));
import { actionArchive, generateActionFrames } from './characterActionsRuntime';

class TestCanvas {
    constructor(public width = 768, public height = 768, public label = 'canvas') {}
    toDataURL() { return `data:image/png;base64,${this.label}-${this.width}-${this.height}`; }
    getContext() {
        return { fillStyle: '', imageSmoothingEnabled: false, fillRect() {}, drawImage() {}, putImageData() {}, getImageData: (_x: number, _y: number, width: number, height: number) => {
            const data = new Uint8ClampedArray(width * height * 4);
            for (let i = 0; i < data.length; i += 4) data.set([45, 60, 95, 255], i);
            return { data };
        } };
    }
}
const model = { id: 'configured-model', modelName: 'real-wire-model-name', key: '', url: '' } as ApiConfig;
describe('action generation and game asset export', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.stubGlobal('document', { createElement: () => new TestCanvas() });
        mocks.load.mockImplementation(async (media: { assetId?: string; url: string }) => new TestCanvas(media.assetId ? 1024 : 768, media.assetId ? 1024 : 768, media.assetId ? 'original-identity' : media.url));
    });
    afterEach(() => vi.unstubAllGlobals());
    it('sends original identity first, a separate pose guide second, and configured model/key selection unchanged', async () => {
        const draft = { ...defaultActionDraft(), reference: { url: '', assetId: 'identity-original', thumbnailUrl: 'do-not-send-thumbnail' }, savedApiKeyId: 'key-id', group: 'custom-group' };
        const run = vi.fn(async () => ['model-sheet.png']), progress = vi.fn();
        const output = await generateActionFrames(CHARACTER_ACTIONS[0], draft, model, run, () => true, progress, vi.fn());
        expect(mocks.load).toHaveBeenCalledWith(draft.reference);
        const call = run.mock.calls[0] as unknown as [string, string, ApiConfig, string, string, { refImages: string[]; savedApiKeyId: string; platformGroup: string }];
        expect(call[0]).toContain('original-identity-1024-1024'); expect(call[0]).not.toContain('do-not-send-thumbnail');
        expect(call[1]).toContain('第二张输入图是灰阶动作'); expect(call[2].modelName).toBe(model.modelName);
        expect(call[3]).toBe('1:1'); expect(call[5]).toMatchObject({ savedApiKeyId: 'key-id', platformGroup: 'custom-group' });
        expect(call[5].refImages).toHaveLength(1); expect(output.layout.frames.map(frames => frames.length)).toEqual([2, 2, 1]);
        expect(output.sheet.width).toBe(256); expect(progress).toHaveBeenLastCalledWith(94);
    });
    it('stops local processing after cancellation and preserves the input draft on empty output', async () => {
        const draft = defaultActionDraft(), before = JSON.stringify(draft); let valid = true;
        await expect(generateActionFrames(CHARACTER_ACTIONS[0], draft, model, async () => { valid = false; return ['late-result']; }, () => valid, vi.fn(), vi.fn())).rejects.toThrow('已停止');
        expect(mocks.load).not.toHaveBeenCalledWith({ url: 'late-result' });
        await expect(generateActionFrames(CHARACTER_ACTIONS[0], draft, model, async () => null, () => true, vi.fn(), vi.fn())).rejects.toThrow('没有返回图片');
        expect(JSON.stringify(draft)).toBe(before);
    });
    it('packages originals with bounded frame rectangles and complete Godot resource links', async () => {
        const draft = defaultActionDraft(), action = CHARACTER_ACTIONS[1], layout = actionFrameLayout(action, draft.cellSize);
        const item = { id: 'atlas', url: '', _assetId: 'original-atlas', characterActions: { batchId: 'batch', actionId: action.id, draft, ...layout } } as HistoryItem;
        mocks.blob.mockResolvedValue(new Uint8Array([137, 80, 78, 71]));
        const blob = await actionArchive([item]), archive = await JSZip.loadAsync(await blob.arrayBuffer());
        expect(mocks.load).toHaveBeenCalledWith({ url: '', assetId: 'original-atlas' });
        const manifest = JSON.parse(await archive.file('animations.json')!.async('string'));
        expect(manifest.animations.map((animation: { frames: unknown[] }) => animation.frames.length)).toEqual([6, 6, 6]);
        expect(manifest.animations[0]).toMatchObject({ fps: 8, loop: true });
        for (const animation of manifest.animations) expect(archive.file(animation.image)).not.toBeNull();
        const resource = await archive.file('character_frames.tres')!.async('string');
        expect(resource.match(/\[sub_resource type="AtlasTexture"/g)).toHaveLength(18);
        expect(resource).toContain('res://sprites/motion-005-0.png'); expect(resource).toContain('speed": 8.0');
        expect(await archive.file('character.tscn')!.async('string')).toContain('autoplay = "motion-005_front"'); expect(archive.file('project.godot')).not.toBeNull();
    });
});
