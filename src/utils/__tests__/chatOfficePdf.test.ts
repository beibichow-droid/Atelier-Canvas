import { afterEach, expect, it, vi } from 'vitest';
import { convertChatWordToPdf } from '../chatOfficePdf';
import { invoke } from '@tauri-apps/api/core';
import { assetStore } from '../assetStore';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../assetStore', () => ({ assetStore: { getAssetBlob: vi.fn(async () => null), saveBlobAsset: vi.fn(async () => true) } }));
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('caches pages by original bytes and never sends extracted text to the native converter', async () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    vi.mocked(invoke).mockResolvedValue(btoa('%PDF-1.7\nfixture'));
    const original = new Blob(['PK original OOXML']);
    const pdf = await convertChatWordToPdf(original, '协议.docx');
    expect(await pdf!.text()).toBe('%PDF-1.7\nfixture');
    expect(invoke).toHaveBeenCalledWith('convert_document_preview', { extension: 'docx', data: btoa('PK original OOXML') });
    const firstId = vi.mocked(assetStore.getAssetBlob).mock.calls[0][0];
    await convertChatWordToPdf(new Blob(['PK same text different layout']), '协议.docx');
    expect(vi.mocked(assetStore.getAssetBlob).mock.calls[1][0]).not.toBe(firstId);
    vi.mocked(assetStore.getAssetBlob).mockResolvedValueOnce(pdf);
    await convertChatWordToPdf(original, '协议.docx');
    expect(invoke).toHaveBeenCalledTimes(2);
});

it('supports browser fallback and rejects invalid conversion output', async () => {
    vi.stubGlobal('window', {});
    expect(await convertChatWordToPdf(new Blob(['PK']), 'test.docx')).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    vi.mocked(invoke).mockResolvedValue(btoa('<html>error</html>'));
    await expect(convertChatWordToPdf(new Blob(['PK']), 'test.docx')).rejects.toThrow('排版结果无效');
});
