import { expect, it, vi } from 'vitest';
import { isCanvasVideoThumbUrl } from '../canvasNodeThumbUrl';
import {
    createInstantCanvasPreviewUrl,
    createInstantVideoPosterPreview,
    isInstantCanvasPreviewUrl,
    releaseInstantCanvasPreviewUrl,
} from '../instantCanvasPreview';

it('keeps gif bytes as the preview instead of flattening to a still', async () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:https://app/gif');
    const file = new File(['GIF89a'], 'loop.gif', { type: 'image/gif' });
    await expect(createInstantCanvasPreviewUrl(file, 'preview_gif')).resolves.toBe(
        'blob:https://app/gif',
    );
    expect(create).toHaveBeenCalledWith(file);
    create.mockRestore();
});

it('skips non-image files without creating an object URL', async () => {
    const create = vi.spyOn(URL, 'createObjectURL');
    const file = new File(['clip'], 'clip.mp4', { type: 'video/mp4' });
    await expect(createInstantCanvasPreviewUrl(file, 'preview_1')).resolves.toBeNull();
    expect(create).not.toHaveBeenCalled();
    create.mockRestore();
});

it('does not capture a poster from a non-video file', async () => {
    const file = new File(['png'], 'a.png', { type: 'image/png' });
    await expect(createInstantVideoPosterPreview(file, 'poster_1')).resolves.toBeNull();
});

it('releases a blob preview and unregisters display mappings', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    releaseInstantCanvasPreviewUrl('blob:https://app/preview');
    expect(revoke).toHaveBeenCalledWith('blob:https://app/preview');
    expect(isInstantCanvasPreviewUrl('blob:https://app/preview')).toBe(false);
    revoke.mockRestore();
});

it('does not treat unknown video blobs as image thumbs', () => {
    expect(isCanvasVideoThumbUrl('blob:https://app/video', 'input-image', 'video')).toBe(true);
    expect(isCanvasVideoThumbUrl('https://cdn.example/a.mp4', 'input-image', 'video')).toBe(true);
});
