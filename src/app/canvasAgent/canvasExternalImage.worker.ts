/** Decode only the requested image, away from the canvas UI; PNG is accepted by MCP clients. */
export async function renderExternalImagePreview(blob: Blob, maxEdge: number): Promise<Blob> {
    const bitmap = await createImageBitmap(blob).catch(() => { throw new Error('image_decode_failed: 图片字节无法解码'); });
    try {
        const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
        const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('image_preview_unavailable: 无法创建图片预览');
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return await canvas.convertToBlob({ type: 'image/png' });
    } finally { bitmap.close(); }
}

if (typeof self !== 'undefined' && typeof document === 'undefined') self.onmessage = async (event: MessageEvent<{ blob: Blob; maxEdge: number }>) => {
    try { self.postMessage({ blob: await renderExternalImagePreview(event.data.blob, event.data.maxEdge) }); }
    catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
