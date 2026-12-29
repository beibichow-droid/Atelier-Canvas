import { openUrl } from '@tauri-apps/plugin-opener';

/** Native webviews do not reliably handle target=_blank links. */
export async function openProviderWebsite(value: string): Promise<void> {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('网站地址无效');
    if (('__TAURI_INTERNALS__' in window || '__TAURI__' in window) && !(window as any).__LINGO_ELECTRON_NATIVE_SHELL__) {
        await openUrl(url.href);
    } else {
        window.open(url.href, '_blank', 'noopener,noreferrer');
    }
}
