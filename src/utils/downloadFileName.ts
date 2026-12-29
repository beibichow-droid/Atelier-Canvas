import type { CanvasNode } from '../types';
import type { LightboxItem } from '../components/UI/Lightbox';
import { isTauriAssetProtocolUrl } from './canvasStorageMode';

type DownloadNode = Pick<CanvasNode, 'nodeName' | 'content' | 'previewType' | 'settings' | 'videoFileName'>;

/** Windows 非法文件名字符 + 易触发路径错误的符号 */
const INVALID_FILE_CHARS = /[<>:"/\\|?*{}[\]\x00-\x1f]/g;

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function splitNameAndExt(fileName: string): { base: string; ext: string } {
  const trimmed = fileName.replace(/^.*[/\\]/, '').trim();
  if (!trimmed) return { base: 'download', ext: '' };
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0 || lastDot >= trimmed.length - 1) {
    return { base: trimmed, ext: '' };
  }
  return { base: trimmed.slice(0, lastDot), ext: trimmed.slice(lastDot) };
}

function cleanBaseName(base: string, maxLength: number): string {
  let cleaned = base
    .replace(INVALID_FILE_CHARS, '_')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim();
  if (!cleaned) cleaned = 'download';
  if (WINDOWS_RESERVED.test(cleaned)) cleaned = `_${cleaned}`;
  const chars = [...cleaned];
  if (chars.length > maxLength) {
    cleaned = chars.slice(0, maxLength).join('').replace(/[. ]+$/g, '').trim() || 'download';
  }
  return cleaned;
}

/**
 * 生成本地缓存视频落盘文件名。
 * 按模型族给前缀；未识别时用 `video_`。
 */
export function buildLocalGenVideoCacheFileName(
    taskId: string,
    model?: string | null,
): string {
    const id = String(taskId || '')
        .trim()
        .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
        .slice(0, 80) || `video_${Date.now()}`;
    const prefix = resolveLocalGenCacheBrandPrefix(model, 'video');
    if (prefix === 'video') return `video_${id}.mp4`;
    return `${prefix}_video_${id}.mp4`;
}

/**
 * 按模型族解析本地回传品牌前缀。
 * 默认用 `fallback`（图片 `image` / 视频 `video`）。
 */
export function resolveLocalGenCacheBrandPrefix(
    model?: string | null,
    fallback: 'image' | 'video' = 'image',
): string {
    const m = String(model || '').trim().toLowerCase();
    if (!m) return fallback;
    // 视频族优先于裸「即梦」，避免 seedance/即梦视频被收成 jimeng
    if (/vidu/.test(m)) return 'vidu';
    if (/kling|可灵/.test(m)) return 'kling';
    if (/seedance|doubao|火山|即梦.*视频/.test(m)) return 'seedance';
    if (fallback === 'video' && /veo|gemini/.test(m)) return 'veo';
    if (/veo/.test(m)) return 'veo';
    if (/sora/.test(m)) return 'sora';
    if (/runway/.test(m)) return 'runway';
    if (/luma|dream.?machine/.test(m)) return 'luma';
    if (/minimax|海螺/.test(m)) return 'minimax';
    if (/pika/.test(m)) return 'pika';
    // 图片 / 即梦工具节点
    if (/jimeng|dreamina|即梦|智能超清|super-?res/.test(m)) return 'jimeng';
    if (/topaz/.test(m)) return 'topaz';
    if (/midjourney|\bmj\b|niji/.test(m)) return 'mj';
    if (/grok/.test(m)) return 'grok';
    if (/gemini/.test(m)) return 'gemini';
    if (/seedream|豆包.*图|doubao.*image/.test(m)) return 'seedream';
    if (/flux/.test(m)) return 'flux';
    if (/gpt.?image|dall-?e|openai/.test(m)) return 'gpt';
    if (/wan\b|wan2/.test(m)) return 'wan';
    if (/z[-_]?image|智谱/.test(m)) return 'zimage';
    if (/grsai/.test(m)) return 'grsai';
    if (/stable.?diffusion|sdxl|\bsd3\b|\bsd\b/.test(m)) return 'sd';
    return fallback;
}

function sanitizeLocalGenTaskId(taskId: string, fallbackPrefix: string): string {
    return (
        String(taskId || '')
            .trim()
            .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
            .slice(0, 80) || `${fallbackPrefix}_${Date.now()}`
    );
}

/**
 * 生成本地缓存图片落盘文件名。
 * 未识别时用 `image_`。
 */
export function buildLocalGenImageCacheFileName(
    taskId: string,
    model?: string | null,
    ext = 'png',
): string {
    const id = sanitizeLocalGenTaskId(taskId, 'image');
    const prefix = resolveLocalGenCacheBrandPrefix(model, 'image');
    const safeExt = String(ext || 'png').replace(/^\./, '') || 'png';
    return `${prefix}_${id}.${safeExt}`;
}

/** 本地缓存图片 assetId：`{brand}_gen_{taskId}`，未知模型用 `image_gen_` */
export function buildLocalGenImageAssetId(taskId: string, model?: string | null): string {
    const id = sanitizeLocalGenTaskId(taskId, 'image');
    const prefix = resolveLocalGenCacheBrandPrefix(model, 'image');
    return `${prefix}_gen_${id}`;
}

/**
 * 生成可写入用户指定下载目录的安全文件名（去路径、非法字符、超长截断）。
 */
export function sanitizeDownloadFileName(fileName: string, maxBaseLength = 100): string {
  const { base, ext } = splitNameAndExt(fileName);
  const safeBase = cleanBaseName(base, maxBaseLength);
  return ext ? `${safeBase}${ext}` : safeBase;
}

/** 下载展示用短名（节点名/提示词片段），避免与序号拼接后超长 */
export function sanitizeDownloadLabel(label: string, maxLength = 48): string {
  return cleanBaseName(label, maxLength);
}

/** convertFileSrc 的 pathname 常把整段 Windows 路径编成一段，取真实文件名，不用编码路径当下载名 */
function originalNameFromTauriAssetUrl(url: string): string | null {
  try {
    let path = '';
    if (url.startsWith('asset:')) {
      const withoutScheme = url.replace(/^asset:\/\//i, '');
      const slash = withoutScheme.indexOf('/');
      path = slash >= 0 ? withoutScheme.slice(slash) : withoutScheme;
    } else {
      path = new URL(url).pathname || '';
    }
    path = decodeURIComponent(path).replace(/\\/g, '/');
    const base = path.split('/').filter(Boolean).pop() || '';
    if (!base.includes('.') || /%2f|%5c/i.test(base) || /^[a-z]:/i.test(base)) return null;
    return base.replace(/\.[^/.]+$/, '') || null;
  } catch {
    return null;
  }
}

/** 从 URL 中提取原始文件名（不含扩展名），供批量下载与节点内下载共用 */
export async function extractDownloadOriginalFileName(
  url: string,
  node?: DownloadNode,
): Promise<string | null> {
  try {
    if (node?.videoFileName) {
      return node.videoFileName.replace(/\.[^/.]+$/, '');
    }

    if (isTauriAssetProtocolUrl(url)) {
      return originalNameFromTauriAssetUrl(url);
    }

    if (url.startsWith('blob:')) {
      const parts = url.split('/');
      const lastPart = parts[parts.length - 1];
      return lastPart || null;
    }

    if (url.startsWith('content_ref:') || url.startsWith('data:')) {
      return null;
    }

    const urlObj = new URL(url);
    const filename = urlObj.pathname.split('/').pop();
    if (filename && filename.includes('.')) {
      return filename.replace(/\.[^/.]+$/, '').split('?')[0];
    }
  } catch {
    /* URL 解析失败 */
  }
  return null;
}

/**
 * 根据节点名称与 URL 生成下载文件名（与右上角「下载」选中节点逻辑一致）
 */
export async function generateNodeDownloadFileName(
  node: DownloadNode,
  nodeIndex = 0,
  fileIndex?: number,
  extension?: string,
  url?: string,
): Promise<string> {
  const nodeName = node.nodeName || `节点${nodeIndex + 1}`;
  const sanitizedNodeName = sanitizeDownloadLabel(nodeName, 48);

  let ext = extension;
  if (!ext) {
    if (node.content) {
      const content = String(node.content);
      const isAudio =
        node.previewType === 'audio' ||
        node.settings?.mediaType === 'audio' ||
        /\.(mp3|wav|ogg|m4a|aac|flac)(\?|$)/i.test(content.split('?')[0]);
      const isVideo =
        content.includes('.mp4') || content.includes('video') || node.previewType === 'video';
      ext = isAudio ? 'mp3' : isVideo ? 'mp4' : 'png';
    } else {
      ext = 'png';
    }
  }

  let originalFileName = '';
  if (url) {
    const extracted = await extractDownloadOriginalFileName(url, node);
    if (extracted) {
      originalFileName = sanitizeDownloadLabel(extracted, 48);
    }
  }

  let finalName = sanitizedNodeName;
  if (originalFileName) {
    finalName = `${sanitizedNodeName}_${originalFileName}`;
  }

  if (fileIndex !== undefined && fileIndex > 0) {
    return `${finalName}_${fileIndex + 1}.${ext}`;
  }

  return `${finalName}.${ext}`;
}

/** 模型展示名不能直接作为文件名；Studio/Harness 与画布共用「名称 + 原文件名」。 */
export async function generateLightboxDownloadFileName(
  item: Pick<LightboxItem, 'title' | 'type' | 'url' | 'originalUrl' | '_ossRemoteUrl' | '_assetId' | 'id'>,
  displayFilename: string,
  displayUrl: string,
): Promise<string> {
  const title = item.title?.trim();
  if (!title) return displayFilename;
  const url = item.originalUrl || item._ossRemoteUrl || item.url || displayUrl;
  const originalName = await extractDownloadOriginalFileName(url);
  const extension = url.split(/[?#]/)[0].match(/\.(png|jpe?g|webp|gif|avif|mp4|webm|mov|mp3|wav|ogg|m4a)$/i)?.[1]
    || (item.type === '3d' ? undefined : { image: 'png', video: 'mp4', audio: 'mp3' }[item.type]);
  return generateNodeDownloadFileName({
    nodeName: title.replace(/\.(png|jpe?g|webp|gif|avif|mp4|webm|mov|mp3|wav|ogg|m4a)$/i, ''),
    videoFileName: originalName ? undefined : item._assetId || item.id,
  }, 0, undefined, extension, url);
}
