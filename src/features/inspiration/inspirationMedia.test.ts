import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { availableInspirationImage, claimInspirationCover, clearInspirationMediaFailures, forgetInspirationMediaFailure, inspirationImageUrl, inspirationPlaybackUrl, isInspirationMediaFailed, markInspirationMediaFailed, resetInspirationCoverQueue } from './inspirationMedia';

beforeEach(() => { clearInspirationMediaFailures(); resetInspirationCoverQueue(); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('skips failed URLs across previews and permits explicit retry after sync', () => {
    const images = ['https://example.com/bad.png', 'https://example.com/good.png'];
    markInspirationMediaFailed(images[0]);
    expect(availableInspirationImage(images)).toBe(1);
    expect(availableInspirationImage(images, 0, -1)).toBe(-1);
    markInspirationMediaFailed(images[1]);
    expect(availableInspirationImage(images)).toBe(-1);
    clearInspirationMediaFailures();
    expect(availableInspirationImage(images)).toBe(0);
});

it('bounds retained failed URL strings instead of accumulating every visited resource', () => {
    for (let i = 0; i < 513; i++) markInspirationMediaFailed(`https://example.com/${i}`);
    expect(isInspirationMediaFailed('https://example.com/0')).toBe(false);
    expect(isInspirationMediaFailed('https://example.com/512')).toBe(true);
});

it('plays referer-blocked videos through the same-origin proxy and leaves other videos direct', () => {
    const video = 'https://v26-artist.vlabvod.com/clip.mp4?expire_time=1792013316&a=1';
    const xyq = 'https://v5-xyq-video.jianying.com/clip.mp4?a=1';
    const flova = 'https://cdn-ap.flova.tv/videos/clip.mp4?auth_key=1';
    vi.stubGlobal('window', {}); vi.stubEnv('DEV', true);
    expect(inspirationPlaybackUrl(video)).toBe(`/api/image-proxy?url=${encodeURIComponent(video)}`);
    expect(inspirationPlaybackUrl(xyq)).toBe(`/api/image-proxy?url=${encodeURIComponent(xyq)}`);
    expect(inspirationPlaybackUrl(flova)).toBe(flova);
    vi.stubEnv('DEV', false);
    expect(inspirationPlaybackUrl(video)).toBe(video);
    markInspirationMediaFailed(video);
    forgetInspirationMediaFailure(video);
    expect(isInspirationMediaFailed(video)).toBe(false);
});

it('uses the existing image proxy only where available and preserves signed URL parameters', () => {
    const url = 'https://example.com/image.png?sig=a%2Bb&size=320#preview';
    vi.stubGlobal('window', {}); vi.stubEnv('DEV', true);
    expect(inspirationImageUrl(url)).toBe(`/api/image-proxy?url=${encodeURIComponent(url)}`);
    expect(inspirationImageUrl('/local.png')).toBe('/local.png');
    vi.stubEnv('DEV', false);
    expect(inspirationImageUrl(url)).toBe(url);
    vi.stubGlobal('window', { __LINGO_ELECTRON_NATIVE_SHELL__: true });
    expect(inspirationImageUrl(url)).toContain('/api/image-proxy?url=');
});

it('lets only three visible covers download at once', async () => {
    const releases = await Promise.all([claimInspirationCover(), claimInspirationCover(), claimInspirationCover()]);
    let started = false;
    const fourth = claimInspirationCover().then(release => { started = true; return release; });
    await Promise.resolve();
    expect(started).toBe(false);
    releases[0]();
    const releaseFourth = await fourth;
    expect(started).toBe(true);
    releaseFourth();
    releases[1]();
    releases[2]();
});
