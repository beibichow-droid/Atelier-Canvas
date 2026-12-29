import { describe, expect, it, vi } from 'vitest';
import { consumeUploadLightboxMotion, resolveUploadLightboxMotion, stashUploadLightboxMotion, lightboxContainRect, lightboxFlipCss, lightboxFlipFromOrigin, lightboxFlyLocalRadius, lightboxNodeIdFromItemId } from '../UploadFullscreenView';

describe('lightboxFlipFromOrigin', () => {
    it('keeps the expanded card origin when the motion is resolved again', () => {
        const motion = {
            nodeId: 'node-card', src: 'card.jpg',
            rect: { left: 500, top: 80, width: 200, height: 100 },
            sourceElement: { isConnected: true } as HTMLElement,
        };
        stashUploadLightboxMotion('node-card', motion);
        expect(resolveUploadLightboxMotion('node-card_lightbox')).toBe(motion);
        expect(resolveUploadLightboxMotion('node-card_lightbox')).toBe(motion);
    });

    it('opens a material from its measured thumbnail without querying canvas nodes', () => {
        const motion = { nodeId: 'batch-material-1', src: 'thumb.jpg', rect: { left: 100, top: 200, width: 150, height: 150 } };
        stashUploadLightboxMotion('material-1', motion);
        expect(consumeUploadLightboxMotion('material-1')).toBe(motion);
        // StrictMode may initialize the lightbox twice before it commits.
        expect(resolveUploadLightboxMotion('material-1')).toBe(motion);
        expect(consumeUploadLightboxMotion('material-2')).toBeNull();
        stashUploadLightboxMotion('material-2', null);
        expect(consumeUploadLightboxMotion('material-2')).toBeNull();
    });

    it('maps origin onto dest like PreviewFrame', () => {
        const origin = { left: 100, top: 80, width: 80, height: 80 };
        const dest = { left: 200, top: 40, width: 400, height: 400 };
        expect(lightboxFlipFromOrigin(origin, dest)).toEqual({
            x: -100,
            y: 40,
            scaleX: 0.2,
            scaleY: 0.2,
        });
        expect(lightboxFlipCss(lightboxFlipFromOrigin(origin, dest))).toBe(
            'translate(-100px, 40px) scale(0.2, 0.2)',
        );
    });

    it('fits contain rect inside the viewport pad', () => {
        vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720 });
        const box = lightboxContainRect(1, 24);
        expect(box.width).toBeLessThanOrEqual(1280 - 48);
        expect(box.height).toBeLessThanOrEqual(720 - 48);
        expect(box.width).toBeCloseTo(box.height);
        vi.unstubAllGlobals();
    });

    it('keeps the node corner radius on screen while the fly image scales down', () => {
        const collapsed = lightboxFlyLocalRadius(false, 200, 1000, 200);
        expect(collapsed * (200 / 1000)).toBeCloseTo(16);
        expect(lightboxFlyLocalRadius(true, 200, 1000, 200)).toBe(16);
        const zoomed = lightboxFlyLocalRadius(false, 400, 1000, 200);
        expect(zoomed * (400 / 1000)).toBeCloseTo(32);
    });

    it('strips the lightbox suffix used by canvas wrappers', () => {
        expect(lightboxNodeIdFromItemId('node-1_lightbox')).toBe('node-1');
        expect(lightboxNodeIdFromItemId('node-1')).toBe('node-1');
    });
});
