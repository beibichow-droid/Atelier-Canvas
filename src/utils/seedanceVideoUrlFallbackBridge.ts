
import { tUi } from '../i18n/uiLanguage';
/**
 * 参考视频 / 任意视频 multipart 上传失败时，由 UI 层弹出公网 URL 输入框（全局复用）。
 * 在 App 根挂载 `SeedanceVideoUrlFallbackHost` 注册 opener；未注册时降级为 `window.prompt`。
 */

export type SeedanceVideoUrlFallbackRequest = {
    errorMessage: string;
    resolve: (url: string | null) => void;
};

type OpenerFn = (req: SeedanceVideoUrlFallbackRequest) => void;

let opener: OpenerFn | null = null;

export function setSeedanceVideoUrlFallbackOpener(fn: OpenerFn | null): void {
    opener = fn;
}

export function requestSeedanceVideoFallbackUrl(errorMessage: string): Promise<string | null> {
    return new Promise((resolve) => {
        const msg = String(errorMessage || '').trim();
        if (opener) {
            opener({ errorMessage: msg, resolve });
            return;
        }
        const v = window.prompt(
            tUi("视频自动上传失败。请粘贴可直链下载的地址（.mp4/.mov），或 Streamable 观看页（将尝试解析）：\n\n错误摘要：{0}", msg.slice(0, 280)),
            ''
        );
        resolve(v?.trim() || null);
    });
}
