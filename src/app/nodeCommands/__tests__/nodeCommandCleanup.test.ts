import { afterEach, expect, it, vi } from 'vitest';
import { defaultNodeCommandIO } from '../defaultNodeCommandIO';
import { node } from './commandFixture';
import { protectMaterialLibraryBlobUrl, unprotectMaterialLibraryBlobUrl } from '../../../utils/materialLibraryBlobRegistry';

afterEach(() => vi.restoreAllMocks());
it('lazy cleanup sees a newly attached owner and only revokes the unshared URL', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let current = [node('survivor')];
    const result = defaultNodeCommandIO.cleanup([
        node('cleanup-shared', { content: 'blob:command-shared', settings: { _blobUrl: 'blob:command-unused' } }),
    ], () => current);
    current = [node('new-owner', { settings: { videoPosterUrl: 'blob:command-shared' } })];
    await result;
    expect(revoke.mock.calls).toEqual([['blob:command-unused']]);
});
it('undo before cleanup import resolves preserves the restored node resources', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const deleted = node('cleanup-restored', { content: 'blob:command-restored' });
    let current = [] as ReturnType<typeof node>[];
    const result = defaultNodeCommandIO.cleanup([deleted], () => current);
    current = [deleted]; await result;
    expect(revoke).not.toHaveBeenCalled();
});
it('changed document and material-library ownership prevent revocation', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    await defaultNodeCommandIO.cleanup([node('cleanup-stale', { content: 'blob:command-stale' })], () => null);
    protectMaterialLibraryBlobUrl('blob:command-library');
    try {
        await defaultNodeCommandIO.cleanup([node('cleanup-library', { content: 'blob:command-library' })], () => []);
        expect(revoke).not.toHaveBeenCalled();
    } finally { unprotectMaterialLibraryBlobUrl('blob:command-library'); }
});

