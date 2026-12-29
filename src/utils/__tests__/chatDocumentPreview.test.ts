import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { chatDocumentSourceId, readChatDocumentSource, restoreChatWordSource } from '../chatDocumentPreview';
import { extractLocalSkillDocumentText } from '../localSkillDocumentRead';
import { assetStore } from '../assetStore';
import { chatWordFixture } from '../../../tests/fixtures/chatDocuments';
import * as sessionDb from '../localSkillSessionDb';
import { appendChatAttachmentFiles, type ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('restores a matching original for an old message, survives serialization and rejects a different document', async () => {
    const original = await chatWordFixture();
    const content = await extractLocalSkillDocumentText(original.name, new Uint8Array(await original.arrayBuffer()));
    const messageFile = { name: original.name, content };
    await restoreChatWordSource(messageFile, original);
    expect(await (await readChatDocumentSource(JSON.parse(JSON.stringify(messageFile))))!.arrayBuffer()).toEqual(await original.arrayBuffer());
    expect(messageFile).not.toHaveProperty('_documentAssetId');
    await expect(restoreChatWordSource({ name: original.name, content: '另一份协议' }, original)).rejects.toThrow('不一致');
    expect(await readChatDocumentSource({ name: original.name, content: '另一份协议' })).toBeNull();
    expect(await chatDocumentSourceId({ ...messageFile, _documentAssetId: 'existing-original' })).toBe('existing-original');
});

it('keeps new originals after clearing media cache and migrates existing cached originals on read', async () => {
    const original = await chatWordFixture();
    let files: ChatPanelAttachmentFile[] = [];
    await appendChatAttachmentFiles([original], 0, update => { files = typeof update === 'function' ? update(files) : update; });
    expect(files).toHaveLength(1);
    const legacy = { name: original.name, _documentAssetId: 'legacy-source-test' };
    expect(await assetStore.saveBlobAsset(legacy._documentAssetId, original, '', undefined, { idbOnly: true, silent: true })).toBe(true);
    expect(await (await readChatDocumentSource(legacy))!.arrayBuffer()).toEqual(await original.arrayBuffer());
    await assetStore.clearAll();
    for (const file of [JSON.parse(JSON.stringify(files[0])), legacy]) {
        expect(await (await readChatDocumentSource(file))!.arrayBuffer()).toEqual(await original.arrayBuffer());
    }
});

it('does not publish a text-only attachment when original storage fails', async () => {
    const alert = vi.fn(); vi.stubGlobal('alert', alert);
    vi.spyOn(sessionDb, 'writeLocalSkillRecord').mockRejectedValueOnce(new DOMException('Quota exceeded', 'QuotaExceededError'));
    let files: ChatPanelAttachmentFile[] = [];
    await appendChatAttachmentFiles([await chatWordFixture()], 0, update => { files = typeof update === 'function' ? update(files) : update; });
    expect(files).toEqual([]);
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('原文件未能保存'));
});
