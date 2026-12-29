import { invoke } from '@tauri-apps/api/core';
import { assetStore } from './assetStore';

/** Use the retained binary as the cache key; two versions with identical text can have different layouts. */
export async function convertChatWordToPdf(blob: Blob, name: string): Promise<Blob | null> {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return null;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const id = `chat_document_pdf_v1_${Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')}`;
    const cached = await assetStore.getAssetBlob(id);
    if (cached) return cached;
    let binary = '';
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    const data = await invoke<string>('convert_document_preview', { extension: name.split('.').pop()?.toLowerCase(), data: btoa(binary) });
    const decoded = atob(data);
    if (!decoded.startsWith('%PDF-')) throw new Error('文档排版结果无效');
    const pdf = new Blob([Uint8Array.from(decoded, char => char.charCodeAt(0))], { type: 'application/pdf' });
    // This is a regenerable derivative. Clearing media cache must not remove the original.
    await assetStore.saveBlobAsset(id, pdf, '', undefined, { idbOnly: true, silent: true });
    return pdf;
}
