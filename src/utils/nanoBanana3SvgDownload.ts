import { fetchWithTauriProxy } from './tauriProxy';
import { showAppToast } from './appToastBridge';

/** 下载 Nano Banana 3 svg-layering 生成的分层 SVG（先取回内容再以 blob 保存，避免跨域 download 失效） */
export async function downloadNb3SvgFile(url: string, filename = `nano-banana-3-layers-${Date.now()}.svg`): Promise<void> {
    const target = String(url || '').trim();
    if (!target) return;
    try {
        const resp =
            target.startsWith('data:') || target.startsWith('blob:')
                ? await fetch(target)
                : await fetchWithTauriProxy(target, { method: 'GET' });
        if (!resp.ok) throw new Error(`下载失败 (${resp.status})`);
        const text = await resp.text();
        const blob = new Blob([text], { type: 'image/svg+xml' });
        const href = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = href;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 10_000);
    } catch (e) {
        showAppToast('error', e instanceof Error ? e.message : '下载 SVG 失败');
    }
}
