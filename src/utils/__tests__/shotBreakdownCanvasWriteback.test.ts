import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { getVideoMetadata } from '../image';
import { parseShotBreakdownResult } from '../shotBreakdown';
import { materializeShotBreakdownCanvas } from '../shotBreakdownCanvasWriteback';
import { stabilizeBlobUrlForVideoExtraction } from '../videoFrameExtract';

vi.mock('../image', async (importOriginal) => ({
    ...await importOriginal<typeof import('../image')>(), getVideoMetadata: vi.fn(),
}));
vi.mock('../videoFrameExtract', () => ({
    stabilizeBlobUrlForVideoExtraction: vi.fn(),
    extractFrameFromVideo: vi.fn(async () => 'data:image/jpeg;base64,ZnJhbWU='),
    persistExtractedFrameForInputImage: vi.fn(async () => ({
        content: 'https://fixture.invalid/images/frame.jpg', settings: { mediaType: 'image' },
    })),
}));

const result = parseShotBreakdownResult(JSON.stringify({
    storyboard: [{ shotNo: 1, shotTime: { startSec: 5, endSec: 7.8 }, content: '产品特写' }],
    cameraMoves: [{ shotNo: 1, shotTime: { startSec: 5, endSec: 7.8 }, cameraMove: '推进' }],
}), { videoName: 'wide.mp4', durationSec: 30, dims: { storyboard: true, cameraMoves: true, musicRef: false } });
const source = (extra: Partial<CanvasNode> = {}): CanvasNode => ({
    id: 'video', type: 'input-image', x: 0, y: 0, width: 320, height: 180,
    content: 'https://fixture.invalid/thumbnails/source.jpg',
    settings: { mediaType: 'video', _ossRemoteUrl: 'https://fixture.invalid/videos/source.mp4' },
    ...extra,
});
async function materialize(videoSource: CanvasNode) {
    let nextId = 0;
    return materializeShotBreakdownCanvas({
        sourceNode: { ...source(), id: 'breakdown', type: 'shot-breakdown' }, videoSource,
        playUrl: 'blob:playable-video', result, generateId: () => `output-${++nextId}`, existingNodes: [],
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(stabilizeBlobUrlForVideoExtraction).mockResolvedValue({ url: 'blob:stable-video', revoke: vi.fn() });
    vi.mocked(getVideoMetadata).mockResolvedValue({ duration: 30, w: 1920, h: 1080 });
});
afterEach(() => vi.restoreAllMocks());

describe('shot breakdown output media', () => {
    it.each([[1920, 1080], [1080, 1920], [1080, 1080]])('uses OSS imageSize %s x %s without videoMeta', async (w, h) => {
        const output = await materialize(source({ settings: { ...source().settings, imageSize: `${w}×${h}` } }));
        expect(output.nodes).toHaveLength(2);
        for (const node of output.nodes) expect(node.width / node.height).toBeCloseTo(w / h, 2);
        expect(getVideoMetadata).not.toHaveBeenCalled();
    });

    it('keeps valid video metadata ahead of poster dimensions', async () => {
        const output = await materialize(source({ videoMeta: { w: 1920, h: 1080, duration: 30 },
            settings: { ...source().settings, imageSize: '720×1280' } }));
        expect(output.nodes[0].width / output.nodes[0].height).toBeCloseTo(16 / 9, 2);
        expect(getVideoMetadata).not.toHaveBeenCalled();
    });

    it('probes the prepared playback source when both metadata fields are missing', async () => {
        const output = await materialize(source());
        expect(getVideoMetadata).toHaveBeenCalledExactlyOnceWith('blob:stable-video');
        expect(output.nodes[0].width / output.nodes[0].height).toBeCloseTo(16 / 9, 2);
        const prepared = await vi.mocked(stabilizeBlobUrlForVideoExtraction).mock.results[0].value;
        expect(prepared.revoke).toHaveBeenCalledOnce();
    });

    it('falls back to the source display ratio if metadata cannot be decoded', async () => {
        vi.mocked(getVideoMetadata).mockRejectedValue(new Error('unsupported codec'));
        const output = await materialize(source());
        expect(output.nodes[0].width / output.nodes[0].height).toBeCloseTo(16 / 9, 2);
    });

    it('keeps the playable video and clip window through a saved-node round trip', async () => {
        const output = await materialize(source({ settings: { ...source().settings, imageSize: '1920×1080' } }));
        const [still, clip] = JSON.parse(JSON.stringify(output.nodes)) as CanvasNode[];
        expect(still.settings?.imageSize).toBe('1920×1080');
        expect(clip.content).toBe('blob:playable-video');
        expect(clip.settings).toMatchObject({ mediaType: 'video', imageSize: '1920×1080',
            shotBreakdownClipStart: 5, shotBreakdownClipEnd: 7.8,
            _ossRemoteUrl: 'https://fixture.invalid/videos/source.mp4' });
        expect(clip.videoMeta).toEqual({ duration: 2.8, w: 1920, h: 1080 });
    });
});
