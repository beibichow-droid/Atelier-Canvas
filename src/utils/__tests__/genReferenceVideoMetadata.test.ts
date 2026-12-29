import { describe, expect, it } from 'vitest';
import { resolveGenReferenceUrlsForApi } from '../agentAliyunOssMedia';

describe('generation reference video metadata without hosting', () => {
    it('preserves local video URLs identified by input slot or source metadata', async () => {
        const url = 'blob:http://localhost/ba8a5630-e1c7-48dc-8e72-97154e254411';
        await expect(resolveGenReferenceUrlsForApi([url], { useOss: false, metaByIndex: [{ type: 'video' }] })).resolves.toEqual([url]);
        await expect(resolveGenReferenceUrlsForApi([url], { useOss: false, metaByRawUrl: new Map([[url, { type: 'video' }]]) })).resolves.toEqual([url]);
    });
});
