import { expect, it, vi } from 'vitest';
import {
    canvasUploadAccept,
    detectUploadFileMediaType,
    detectUploadFileMediaTypeOrNull,
    extractNodeNameFromFileName,
    notifyInvalidCanvasUpload,
    validateCanvasUploadFile,
} from '../uploadFileMetadata';

vi.mock('../appToastBridge', () => ({
    showAppToast: vi.fn(),
}));

it.each([['x.PNG', '', 'image'], ['x.mp4', '', 'video'], ['x.mp3', '', 'audio'],
    ['x.ogg', 'audio/ogg', 'audio'], ['x.ogg', '', 'video'], ['x.mp3', 'video/mp4', 'video']])(
    '%s / %s preserves MIME-first Windows extension fallback: %s', (name, type, expected) => {
        expect(detectUploadFileMediaType(new File([], name, { type }))).toBe(expected);
    });
it('name extraction retains multiple dots and its empty-name fallback', () => {
    expect(extractNodeNameFromFileName('a.b.png')).toBe('a.b');
    expect(extractNodeNameFromFileName('.png')).toBe('未命名文件');
});
it('unknown files stay image for legacy detect, but validation rejects them', () => {
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' });
    expect(detectUploadFileMediaType(file)).toBe('image');
    expect(detectUploadFileMediaTypeOrNull(file)).toBeNull();
    expect(validateCanvasUploadFile(file).valid).toBe(false);
});
it('rejects empty files after type recognition', () => {
    const file = new File([], 'shot.png', { type: 'image/png' });
    const result = validateCanvasUploadFile(file);
    expect(result).toMatchObject({ valid: false, mediaType: 'image', error: '文件 shot.png 内容为空' });
});
it('rejects oversized files with the human-readable limit', () => {
    const file = new File(['x'], 'huge.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: 31 * 1024 * 1024 });
    const result = validateCanvasUploadFile(file);
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.error).toContain('30MB');
});
it('lists audio formats when only audio is allowed', () => {
    const file = new File(['x'], 'shot.png', { type: 'image/png' });
    const result = validateCanvasUploadFile(file, ['audio']);
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.error).toContain('.mp3');
});
it('accept strings keep this canvas format set', () => {
    expect(canvasUploadAccept(['image'])).toContain('image/*');
    expect(canvasUploadAccept(['video'])).toContain('.webm');
    expect(canvasUploadAccept(['audio'])).toContain('.opus');
});
it('notifyInvalidCanvasUpload blocks invalid files and lets valid ones through', async () => {
    const { showAppToast } = await import('../appToastBridge');
    expect(notifyInvalidCanvasUpload(new File([], 'empty.png', { type: 'image/png' }))).toBe(true);
    expect(showAppToast).toHaveBeenCalled();
    expect(notifyInvalidCanvasUpload(new File(['ok'], 'ok.png', { type: 'image/png' }))).toBe(false);
});
