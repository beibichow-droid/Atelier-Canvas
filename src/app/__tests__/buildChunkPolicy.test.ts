import { describe, expect, it } from 'vitest';
import { selectManualChunk } from '../../../scripts/viteManualChunks';
import * as fields from '../../utils/ossNodeSettingsKeys';

describe('production chunk initialization boundaries', () => {
    it.each(['react', 'react-dom', 'scheduler'])('keeps %s in one synchronous React runtime', (name) => {
        expect(selectManualChunk(`/project/node_modules/${name}/index.js`)).toBe('react-vendor');
        expect(selectManualChunk(`D:\\project\\node_modules\\${name}\\index.js`)).toBe('react-vendor');
    });

    it('isolates shared CommonJS glue and data-only canvas fields', () => {
        expect(selectManualChunk('\0commonjsHelpers.js')).toBe('vendor-common');
        expect(selectManualChunk('/project/src/utils/ossNodeSettingsKeys.ts')).toBe('canvas-contracts');
    });

    it.each([
        'App.tsx', 'app/canvasAgent/canvasAgentBatchAction.ts', 'utils/globalOssMaterial.ts',
        'utils/compactGenVersions.ts', 'app/AppModalStack.tsx',
    ])('does not force interdependent business module %s into a separate chunk', (file) => {
        expect(selectManualChunk(`/project/src/${file}`)).toBeUndefined();
    });

    it('preserves persisted field names when moving them out of the OSS runtime', () => {
        expect(Object.fromEntries(Object.entries(fields))).toEqual({
            OSS_REMOTE_URL_SETTING_KEY: '_ossRemoteUrl',
            OSS_THUMBNAIL_URL_SETTING_KEY: '_ossThumbnailUrl',
            OSS_URL_ONLY_MODE_KEY: '_ossUrlOnlyMode',
            PREVIEW_MJ_OSS_REMOTE_URLS_KEY: 'previewMjOssRemoteUrls',
            OSS_UPLOADING_SETTING_KEY: '_ossUploading',
            CROP_SPLIT_PENDING_SETTING_KEY: '_cropSplitPending',
        });
    });
});
