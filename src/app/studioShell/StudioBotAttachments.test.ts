import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatPanelAttachmentFile, SetChatFilesFn } from '../../components/panels/chatAttachmentFiles';
const mocks = vi.hoisted(() => ({ resolve: vi.fn(), build: vi.fn() }));
vi.mock('../../utils/materialLibraryCanvasResolve', () => ({ resolveMaterialLibraryAssetForCanvas: mocks.resolve }));
vi.mock('../../utils/chatLocalMedia', () => ({ buildChatComposerMediaFromUrl: mocks.build }));
vi.mock('./StudioReferenceDeck', () => ({ StudioReferenceDeck: () => null }));
vi.mock('./StudioGenerationMedia', () => ({ StudioGenerationMedia: () => null, studioMediaPreview: vi.fn() }));
vi.mock('../LightboxHost', () => ({ LightboxHost: () => null }));
vi.mock('../../utils/toastStore', () => ({ toastError: vi.fn(), toastLoading: vi.fn(), toastSuccess: vi.fn(), removeToast: vi.fn() }));
vi.mock('../../utils/compactGenVersions', () => ({ makeLocalAssetLightboxUrl: vi.fn() }));
vi.mock('../../components/panels/chatAttachmentFiles', () => ({ CHAT_MAX_ATTACHMENTS: 16 }));
import { appendBotMaterial } from './StudioBotAttachments';

describe('Bot material attachments', () => {
    let files: ChatPanelAttachmentFile[];
    const setFiles: SetChatFilesFn = update => { files = typeof update === 'function' ? update(files) : update; };
    const item = { id: 'cat', name: '参考图', category: '角色', thumbnailUrl: 'blob:thumbnail', materialAsset: { id: 'cat', name: 'cat.png', kind: 'image' as const, path: 'E:/素材/角色/cat.png' } };
    beforeEach(() => { files = []; vi.clearAllMocks(); mocks.resolve.mockResolvedValue({ content: 'asset://original', settingsExtras: { _assetId: 'original-cat' } }); });
    it('persists the original asset reference instead of the menu thumbnail', async () => {
        mocks.build.mockResolvedValue({ name: 'cat.png', isImage: true, _assetId: 'original-cat', preview: 'asset://stable-preview' });
        await appendBotMaterial(item, setFiles);
        expect(mocks.build).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'original-cat', sourceUrl: 'asset://original', preferOriginal: true }));
        expect(files).toEqual([expect.objectContaining({ _assetId: 'original-cat', preview: 'asset://stable-preview' })]);
        expect(files[0]._pendingToken).toBeUndefined();
    });
    it('does not resurrect an attachment removed during import', async () => {
        let finish!: (value: unknown) => void;
        mocks.build.mockReturnValue(new Promise(resolve => { finish = resolve; }));
        const work = appendBotMaterial(item, setFiles);
        await vi.waitFor(() => expect(finish).toBeDefined());
        expect(files[0]._pendingToken).toBeTruthy(); files = [];
        finish({ name: 'cat.png', isImage: true, _assetId: 'original-cat' }); await work;
        expect(files).toEqual([]);
    });
    it('removes a failed placeholder and does not overwrite other attachments', async () => {
        files = [{ name: 'existing.png', _assetId: 'existing' } as ChatPanelAttachmentFile];
        mocks.build.mockRejectedValue(new Error('read failed'));
        await expect(appendBotMaterial(item, setFiles)).rejects.toThrow('read failed');
        expect(files).toEqual([{ name: 'existing.png', _assetId: 'existing' }]);
    });
});
