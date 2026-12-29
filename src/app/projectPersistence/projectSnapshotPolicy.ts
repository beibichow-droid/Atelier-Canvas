import type { ProjectPayload } from './projectTypes';
import { isProjectAssetRef } from '../../utils/projectAssetManifest';

/** 单字段最大字符数，避免 JSON.stringify 触发 Invalid string length（约 300KB） */
export const MAX_STRING_LENGTH = 300000;
const OVERSIZED_PLACEHOLDER = '[内容过大已省略]';

export function isInvalidStringLengthError(e: unknown): boolean {
  if (e instanceof RangeError) return true;
  if (e instanceof Error && /Invalid string length|string length/i.test(e.message)) return true;
  return false;
}

/** 递归将 payload 中过长的字符串替换为占位符，避免序列化时 Invalid string length（兜底用） */
export function stripOversizedStrings<T>(obj: T, maxLen: number): T {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') {
    return (obj.length > maxLen ? OVERSIZED_PLACEHOLDER : obj) as T;
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => stripOversizedStrings(item, maxLen)) as T;
  }
  if (typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = stripOversizedStrings(v, maxLen);
    }
    return out as T;
  }
  return obj;
}

/** 判断字符串是否为媒体 URL（data:/blob:/http 等） */
function isMediaUrl(s: unknown): s is string {
  if (typeof s !== 'string' || !s) return false;
  return (
    s.startsWith('data:image/') ||
    s.startsWith('data:video/') ||
    s.startsWith('data:audio/') ||
    s.startsWith('blob:') ||
    (s.startsWith('http') && (s.includes('/image') || /\.(jpg|jpeg|png|gif|webp|mp4|webm|mp3|wav|m4a)(\?|$)/i.test(s)))
  );
}

/** 递归清除 payload 中节点/分组内的媒体 URL，仅保留工作流结构（用于「仅保存当前画布工作流」） */
export function stripMediaFromPayload(payload: ProjectPayload): void {
  const clearMediaInObject = (obj: unknown, depth: number): void => {
    if (depth > 20) return;
    if (Array.isArray(obj)) {
      obj.forEach((item, i) => {
        if (isMediaUrl(item)) (obj as unknown[])[i] = '';
        else if (item !== null && typeof item === 'object') clearMediaInObject(item, depth + 1);
      });
      return;
    }
    if (obj !== null && typeof obj === 'object' && !isProjectAssetRef(obj)) {
      const record = obj as Record<string, unknown>;
      for (const k of Object.keys(record)) {
        const v = record[k];
        if (isMediaUrl(v)) record[k] = '';
        else if (k === 'settings' && v !== null && typeof v === 'object') {
          const settings = v as Record<string, unknown>;
          if (Array.isArray(settings.inputMedia)) {
            settings.inputMedia = settings.inputMedia.map((item: unknown) =>
              typeof item === 'object' && item !== null && (item as Record<string, unknown>).url
                ? { ...(item as Record<string, unknown>), url: '' }
                : item
            );
          }
          if (Array.isArray(settings.generatedImages)) {
            settings.generatedImages = settings.generatedImages.map((img: unknown) =>
              typeof img === 'object' && img !== null
                ? { ...(img as Record<string, unknown>), thumbUrl: '', fullUrl: '' }
                : img
            );
          }
          if (settings.canvasData && typeof settings.canvasData === 'object') {
            const cd = (settings.canvasData as Record<string, unknown>).images as Array<{ src?: string }> | undefined;
            if (Array.isArray(cd)) cd.forEach((img) => { if (img && typeof img === 'object') img.src = ''; });
          }
          if (typeof settings._blobUrl === 'string') settings._blobUrl = '';
        } else if (k === 'frames' && Array.isArray(v)) {
          (record as Record<string, unknown>)[k] = v.map((f: unknown) =>
            typeof f === 'object' && f !== null && (f as Record<string, unknown>).url
              ? { ...(f as Record<string, unknown>), url: '' }
              : f
          );
        } else if (k === 'shots' && Array.isArray(v)) {
          (record as Record<string, unknown>)[k] = v.map((s: unknown) =>
            typeof s === 'object' && s !== null
              ? { ...(s as Record<string, unknown>), image_url: '', video_url: '' }
              : s
          );
        } else if (v !== null && typeof v === 'object') {
          clearMediaInObject(v, depth + 1);
        }
      }
    }
  };
  if (payload.nodes) payload.nodes.forEach((n) => clearMediaInObject(n, 0));
}
