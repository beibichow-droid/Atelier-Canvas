import { fetchStreamingWithTauriProxy } from '../utils/tauriProxy';

export async function downloadModelBytes(url: string, signal: AbortSignal, onProgress: (received: number, total: number) => void): Promise<Uint8Array<ArrayBuffer>> {
    signal.throwIfAborted();
    const response = await fetchStreamingWithTauriProxy(url, { method: 'GET', signal });
    signal.throwIfAborted();
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    const total = Number(response.headers.get('content-length')) || 0;
    const reader = response.body?.getReader();
    if (!reader) throw new Error('下载通道没有返回文件数据');
    const chunks: Uint8Array[] = [];
    let received = 0, lastReport = 0;
    const cancel = () => { void reader.cancel().catch(() => {}); };
    signal.addEventListener('abort', cancel, { once: true });
    try {
        onProgress(0, total);
        while (true) {
            signal.throwIfAborted();
            const { done, value } = await reader.read();
            signal.throwIfAborted();
            if (done) break;
            chunks.push(value); received += value.length;
            if (Date.now() - lastReport >= 100) { onProgress(received, total); lastReport = Date.now(); }
        }
        if (!received) throw new Error('模型下载返回了空文件');
        if (total && received !== total) throw new Error('模型文件下载不完整，请重试');
        onProgress(received, total);
        const bytes = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        return bytes;
    } finally { signal.removeEventListener('abort', cancel); reader.releaseLock(); }
}
