import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const readBlob = vi.hoisted(() => vi.fn());
vi.mock('../assetStore', () => ({ assetStore: { getAssetBlob: readBlob } }));
import { localSkillImageInput } from '../localSkillImageInput';

beforeEach(() => { readBlob.mockReset().mockResolvedValue(null); });
afterEach(() => vi.unstubAllGlobals());

it('accepts persisted inline image content without a preview URL', async () => {
    const content = 'data:image/png;base64,ORIGINAL';
    expect(await localSkillImageInput({ name: 'image.png', type: 'image/png', content })).toBe(content);
    expect(readBlob).not.toHaveBeenCalled();
});

it.each([
    { _assetId: 'missing', preview: 'data:image/webp;base64,PREVIEW' },
    { _assetId: 'missing', preview: 'https://example.test/preview.png' },
    { url: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/list.webp' },
    { _ossRemoteUrl: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/1-list.webp' },
    { url: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/1.png?x-oss-process=image/resize,w_256' },
])('rejects a display preview when the original is unavailable: %j', async metadata => {
    await expect(localSkillImageInput({ name: 'lost.png', type: 'image/png', ...metadata })).rejects.toThrow('不可读取');
});

it('encodes the real saved blob even when its display URL is a thumbnail', async () => {
    const blob = new Blob(['original'], { type: 'image/png' });
    readBlob.mockResolvedValue(blob);
    const encode = vi.fn();
    vi.stubGlobal('FileReader', class {
        result = 'data:image/png;base64,ORIGINAL';
        onload?: () => void;
        readAsDataURL(value: Blob) { encode(value); this.onload?.(); }
    });
    expect(await localSkillImageInput({ name: 'saved.png', type: 'image/png', _assetId: 'saved', preview: 'https://example.test/thumbnails/image.webp' })).toBe('data:image/png;base64,ORIGINAL');
    expect(encode).toHaveBeenCalledWith(blob);
});
