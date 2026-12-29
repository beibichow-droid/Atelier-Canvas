import { describe, expect, it } from 'vitest';
import { isRelightLocalDiskUrl } from './relightPreviewSource';

describe('relight local disk urls', () => {
  it('treats convertFileSrc and local-asset as disk pixels', () => {
    expect(isRelightLocalDiskUrl('http://asset.localhost/D%3A/cache/thumbnails/preview_a.webp')).toBe(true);
    expect(isRelightLocalDiskUrl('https://asset.tauri.localhost/C%3A/cache/images/a.png')).toBe(true);
    expect(isRelightLocalDiskUrl('asset://localhost/cache/images/a.png')).toBe(true);
    expect(isRelightLocalDiskUrl('local-asset://522442-14-eps2digvx')).toBe(true);
  });

  it('leaves blob, data and public https on the existing path', () => {
    expect(isRelightLocalDiskUrl('blob:http://localhost/abc')).toBe(false);
    expect(isRelightLocalDiskUrl('data:image/png;base64,aaaa')).toBe(false);
    expect(isRelightLocalDiskUrl('https://example.oss-cn-hangzhou.aliyuncs.com/images/a.png')).toBe(false);
    expect(isRelightLocalDiskUrl('')).toBe(false);
  });
});
