import { describe, expect, it } from 'vitest';
import {
    resolveEffectiveApiAssetTransportMode,
    isApiAssetTransportMode,
} from '../modelAssetTransport/apiAssetTransportMode';
import {
    lookupModelAssetCapability,
    listMigratedModelCapabilities,
    listUnmigratedModelCapabilities,
} from '../modelAssetTransport/modelAssetCapability';
import {
    MAX_INLINE_BASE64_SIZE,
    InlineBase64TooLargeError,
    assertInlineBase64Allowed,
    assertInlineBase64DataUrlAllowed,
} from '../modelAssetTransport/base64Limits';
import {
    createTemporaryOssUploadResult,
    shouldRejectTemporaryOssForDisplay,
    canUseTemporaryOssForApiSubmit,
    isTemporaryOssExpired,
} from '../modelAssetTransport/temporaryOssAsset';

describe('Phase3 apiAssetTransportMode', () => {
    it('accepts known modes only', () => {
        expect(isApiAssetTransportMode('auto')).toBe(true);
        expect(isApiAssetTransportMode('direct-file')).toBe(true);
        expect(isApiAssetTransportMode('temporary-oss')).toBe(true);
        expect(isApiAssetTransportMode('base64')).toBe(true);
        expect(isApiAssetTransportMode('oss')).toBe(false);
        expect(isApiAssetTransportMode('local')).toBe(false);
    });

    it('resolves auto by capability', () => {
        expect(
            resolveEffectiveApiAssetTransportMode('auto', {
                inputType: 'multipart',
                requiresPublicUrl: false,
            }),
        ).toBe('direct-file');
        expect(
            resolveEffectiveApiAssetTransportMode('auto', {
                inputType: 'url',
                requiresPublicUrl: true,
            }),
        ).toBe('temporary-oss');
        expect(
            resolveEffectiveApiAssetTransportMode('auto', {
                inputType: 'base64',
                requiresPublicUrl: false,
            }),
        ).toBe('base64');
        expect(resolveEffectiveApiAssetTransportMode('direct-file', { inputType: 'url' })).toBe(
            'direct-file',
        );
    });
});

describe('Phase3 modelAssetCapability', () => {
    it('marks Phase3-A pilots as migrated', () => {
        expect(lookupModelAssetCapability('qwen-image-edit')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('qwen-image-3-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('qwen-image-3-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('minimax-h3-image-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('minimax-h3-image-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('z-image-turbo-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('z-image-turbo-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('fibo-2-generate-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('fibo-2-generate-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('moss-image-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('moss-image-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('seedream-5.0-lite-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('seedream-5.0-lite-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('seedream-5.0-pro-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('seedream-5.0-pro-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('seedream-5.0-pro-us-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('seedream-5.0-pro-us-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('seedream-5.5-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('seedream-5.5-fal')?.migratedPhase3A).toBe(true);
    });

    it('marks Phase3-B flux / gpt-image / kling / Seedance sdols as migrated', () => {
        expect(lookupModelAssetCapability('flux-kontext')?.inputType).toBe('multipart');
        expect(lookupModelAssetCapability('flux-kontext')?.migratedPhase3A).toBe(true);

        expect(lookupModelAssetCapability('gpt-image-2')?.inputType).toBe('multipart');
        expect(lookupModelAssetCapability('gpt-image')?.migratedPhase3A).toBe(true);

        expect(lookupModelAssetCapability('kling-v3')?.inputType).toBe('base64');
        expect(lookupModelAssetCapability('kling-v2.6')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('kling-v2.5-turbo')?.migratedPhase3A).toBe(true);

        expect(lookupModelAssetCapability('seedance-2.0-sdols')?.inputType).toBe('multipart');
        expect(lookupModelAssetCapability('seedance-2.0-sdols')?.supportsVideo).toBe(true);
        expect(lookupModelAssetCapability('seedance-2.0-sdols')?.migratedPhase3A).toBe(true);

        expect(listMigratedModelCapabilities().length).toBeGreaterThanOrEqual(7);
    });

    it('marks Phase3-C veo / motion / grok / jimeng / agent as migrated', () => {
        expect(lookupModelAssetCapability('google-veo3')?.inputType).toBe('base64');
        expect(lookupModelAssetCapability('google-veo3')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('gemini-omini-flash-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('gemini-omini-flash-fal')?.supportsVideo).toBe(true);
        expect(lookupModelAssetCapability('gemini-omini-flash-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('gemini-omini-flash-1.2-fal')?.modelId).toBe(
            'gemini-omini-flash-1.2-fal',
        );
        expect(lookupModelAssetCapability('gemini-omini-flash-1.2-fal')?.supportsVideo).toBe(true);
        expect(lookupModelAssetCapability('kling-native-4k-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('kling-native-4k-fal')?.supportsVideo).toBe(true);
        expect(lookupModelAssetCapability('kling-native-4k-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('kling-o3-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('kling-o3-fal')?.supportsVideo).toBe(true);
        expect(lookupModelAssetCapability('kling-o3-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('kling-o3-standard-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('kling-o3-standard-fal')?.supportsVideo).toBe(true);
        expect(lookupModelAssetCapability('kling-o3-standard-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('kling-o1-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('kling-o1-fal')?.supportsVideo).toBe(true);
        expect(lookupModelAssetCapability('kling-o1-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('kling-o1-standard-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('kling-o1-standard-fal')?.supportsVideo).toBe(true);
        expect(lookupModelAssetCapability('kling-o1-standard-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('happy-horse-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('happy-horse-fal')?.supportsVideo).toBe(true);
        expect(lookupModelAssetCapability('happy-horse-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('kling-4.0-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('kling/v4/text-to-video')?.modelId).toBe('kling-4.0-fal');
        expect(lookupModelAssetCapability('flux-3-fal')?.inputType).toBe('url');
        expect(lookupModelAssetCapability('flux-3-fal')?.supportsVideo).toBe(true);
        expect(lookupModelAssetCapability('flux-3-fal')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('veo-3.1-fast')?.migratedPhase3A).toBe(true);

        expect(lookupModelAssetCapability('kling-motion-control')?.inputType).toBe('multipart');
        expect(lookupModelAssetCapability('kling-motion-control')?.supportsVideo).toBe(true);
        expect(lookupModelAssetCapability('kling-motion-control')?.migratedPhase3A).toBe(true);

        expect(lookupModelAssetCapability('grok-3')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('jimeng-cli')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('agent-chat-vision')?.migratedPhase3A).toBe(true);

        expect(listMigratedModelCapabilities().length).toBeGreaterThanOrEqual(12);
    });

    it('marks Phase3-D nano-banana / mj / seedream / hailuo / wan / sora as migrated', () => {
        expect(lookupModelAssetCapability('nano-banana')?.inputType).toBe('multipart');
        expect(lookupModelAssetCapability('nano-banana')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('nano-banana-2')?.migratedPhase3A).toBe(true);

        expect(lookupModelAssetCapability('mj-v6')?.inputType).toBe('base64');
        expect(lookupModelAssetCapability('mj-v6')?.migratedPhase3A).toBe(true);

        expect(lookupModelAssetCapability('seedream-4.5')?.migratedPhase3A).toBe(true);
        expect(lookupModelAssetCapability('seedream-5.0-api')?.migratedPhase3A).toBe(true);

        expect(lookupModelAssetCapability('hailuo-2.3')?.inputType).toBe('base64');
        expect(lookupModelAssetCapability('hailuo-2.3')?.migratedPhase3A).toBe(true);

        expect(lookupModelAssetCapability('wan-2.6')?.inputType).toBe('base64');
        expect(lookupModelAssetCapability('wan-2.6')?.migratedPhase3A).toBe(true);

        expect(lookupModelAssetCapability('sora-2')?.inputType).toBe('base64');
        expect(lookupModelAssetCapability('sora-2')?.migratedPhase3A).toBe(true);

        expect(listMigratedModelCapabilities().length).toBeGreaterThanOrEqual(18);
        expect(listUnmigratedModelCapabilities().length).toBe(0);
    });

    it('allows custom base64 size limit for sdols-scale images', () => {
        const sdolsLimit = 28 * 1024 * 1024;
        expect(() => assertInlineBase64Allowed(20 * 1024 * 1024, 'image/png', sdolsLimit)).not.toThrow();
        expect(() => assertInlineBase64Allowed(20 * 1024 * 1024, 'image/png')).toThrow(
            InlineBase64TooLargeError,
        );
    });

    it('does not guess unknown models as multipart', () => {
        expect(lookupModelAssetCapability('totally-unknown-model-xyz')).toBeNull();
    });
});

describe('Phase3 base64Limits', () => {
    it('rejects oversized and video inline', () => {
        expect(() => assertInlineBase64Allowed(MAX_INLINE_BASE64_SIZE + 1, 'image/png')).toThrow(
            InlineBase64TooLargeError,
        );
        expect(() => assertInlineBase64Allowed(100, 'video/mp4')).toThrow(InlineBase64TooLargeError);
        expect(() => assertInlineBase64Allowed(100, 'image/png')).not.toThrow();
        expect(() =>
            assertInlineBase64DataUrlAllowed('data:image/png;base64,' + 'a'.repeat(100)),
        ).not.toThrow();
    });
});

describe('Phase3 temporaryOssAsset', () => {
    it('rejects temporary OSS for display and expires', () => {
        const t = createTemporaryOssUploadResult('https://example.com/tmp.png', {
            expiresAt: Date.now() + 60_000,
        });
        expect(t.temporary).toBe(true);
        expect(shouldRejectTemporaryOssForDisplay(t)).toBe(true);
        expect(canUseTemporaryOssForApiSubmit(t)).toBe(true);
        expect(isTemporaryOssExpired({ ...t, expiresAt: Date.now() - 1 })).toBe(true);
    });
});
