import { requestSeedanceVideoFallbackUrl } from './seedanceVideoUrlFallbackBridge';
import { resolveSeedanceReferenceVideoHttpUrl } from './seedanceReferenceVideoUrl';

/**
 * 任意场景下「视频 multipart 上传」全部失败后：弹出全局 URL 面板（与 Seedance 同款），
 * 用户粘贴公网直链或 Streamable 观看页后继续；取消则抛出原始错误。
 */
export async function promptPublicVideoUrlAfterAllUploadsFailed(originalError: unknown): Promise<string> {
    const errMsg = originalError instanceof Error ? originalError.message : String(originalError);
    const manual = await requestSeedanceVideoFallbackUrl(errMsg);
    const u = String(manual || '').trim();
    if (!u) {
        throw originalError instanceof Error ? originalError : new Error(errMsg);
    }
    if (!/^https?:\/\//i.test(u)) {
        throw new Error(`手动填写的视频地址需以 http:// 或 https:// 开头。${errMsg.slice(0, 160)}`);
    }
    return resolveSeedanceReferenceVideoHttpUrl(u);
}
