
import { tUi } from '../i18n/uiLanguage';
/** volcengine 返回：素材仍在 Processing */
export function isVolcAssetProcessingError(message: string): boolean {
  const m = String(message || '');
  return /素材状态异常|期望状态为Active|status\s*=\s*Processing/i.test(m);
}

/** 参考图含真人脸但未走肖像报备 */
export function isVolcRealPersonBlockedError(message: string): boolean {
  const m = String(message || '');
  return /may contain real person|input image may contain real person|含真人|真人脸/i.test(m);
}

function normalizeBaseUrl(baseUrl: string): string {
  return String(baseUrl || '').trim().replace(/\/+$/, '');
}

function requireValue(val: string, label: string): string {
  const v = String(val || '').trim();
  if (!v) throw new Error(`${label} 未配置`);
  return v;
}

function isLikelyImageHttpUrl(url: string): boolean {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) return false;
  if (/\.(png|jpe?g|webp|bmp|gif|tiff?)($|\?)/i.test(u)) return true;
  if (/aliyuncs\.com/i.test(u)) return true;
  return false;
}

function pickUploadUrlFromResponse(baseUrl: string, raw: any): string | null {
  const direct =
    raw?.url ||
    raw?.file_url ||
    raw?.download_url ||
    raw?.data?.url ||
    raw?.data?.file_url ||
    raw?.data?.download_url;
  if (typeof direct === 'string' && /^https?:\/\//i.test(direct.trim())) return direct.trim();

  const id = raw?.id || raw?.data?.id || raw?.data?.file_id || raw?.file_id;
  if (typeof id === 'string' && id.trim()) {
    const b = normalizeBaseUrl(baseUrl);
    return `${b}/v1/files/${encodeURIComponent(id.trim())}/content`;
  }
  return null;
}

async function promptPublicImageUrlAfterUploadFailed(originalError: unknown): Promise<string> {
  const errMsg = originalError instanceof Error ? originalError.message : String(originalError || '');
  // eslint-disable-next-line no-alert
  const manual = window.prompt(
    tUi("自动上传图片失败。\n\n请粘贴一条“图片直链（Direct link）”（http(s)，通常以 .jpg/.png/.webp 结尾）。\n注意：像 https://ibb.co/xxxx 这种“查看页链接”不是图片直链，会报格式不支持。\n取消将中断创建。\n\n错误信息：{0}", errMsg.slice(0, 240)),
    ''
  );
  const u = String(manual || '').trim();
  if (!u) {
    throw originalError instanceof Error ? originalError : new Error(errMsg);
  }
  if (!/^https?:\/\//i.test(u)) {
    throw new Error(`手动填写的图片地址需以 http:// 或 https:// 开头。${errMsg.slice(0, 160)}`);
  }
  if (!isLikelyImageHttpUrl(u)) {
    throw new Error(
      '你粘贴的可能不是“图片直链”。请在图床选择 Direct link（例如 i.ibb.co 域名、或以 .jpg/.png/.webp 结尾的链接），再重试。'
    );
  }
  return u;
}

export async function uploadImageToPublicHttpUrl(
  inputUrl: string,
  cfg: { baseUrl: string; apiKey: string }
): Promise<string> {
  const u = String(inputUrl || '').trim();
  if (/^https?:\/\//i.test(u)) return u;

  const baseUrl = requireValue(cfg.baseUrl, 'BASE URL');
  const apiKey = requireValue(cfg.apiKey, 'API KEY');
  const b = normalizeBaseUrl(baseUrl);

  const blob = await (await fetch(u)).blob();
  const mime = blob.type || 'image/png';
  const ext = mime.includes('webp') ? 'webp' : mime.includes('png') ? 'png' : mime.includes('bmp') ? 'bmp' : mime.includes('gif') ? 'gif' : 'jpg';
  const file = new File([blob], `seedance-upload.${ext}`, { type: mime });

  const formData = new FormData();
  formData.append('file', file);

  let resp: Response;
  let text = '';
  try {
    resp = await fetch(`${b}/v1/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: formData,
    });
    text = await resp.text().catch(() => '');
  } catch (e) {
    return await promptPublicImageUrlAfterUploadFailed(e);
  }
  if (!resp.ok) {
    return await promptPublicImageUrlAfterUploadFailed(
      new Error(`上传素材失败 (HTTP ${resp.status}): ${text.slice(0, 200)}`)
    );
  }
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }
  const found = pickUploadUrlFromResponse(b, json) || (typeof text === 'string' && /^https?:\/\//i.test(text.trim()) ? text.trim() : null);
  if (!found) {
    return await promptPublicImageUrlAfterUploadFailed(
      new Error(`上传成功但未解析到可访问 URL，响应前 240 字: ${text.slice(0, 240)}`)
    );
  }
  return found;
}

