const DEFAULT_FALLBACK = '操作失败，请稍后重试';

const TECHNICAL_PATTERNS: RegExp[] = [
  /https?:\/\/[^\s<>"']+/gi,
  /\/api\/[^\s<>"']*/gi,
  /\bapi\/[a-z0-9_\-/.]+/gi,
  /platform-proxy/gi,
  /ai\.comfly\.(?:org|chat)/gi,
  /ai\.t8star\.(?:org|cn)/gi,
];

function tryExtractJsonMessage(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return raw;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
      if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
      if (typeof obj.msg === 'string' && obj.msg.trim()) return obj.msg.trim();
    }
  } catch {
    // ignore
  }
  return raw;
}

/** 面向用户的平台相关提示：剥离接口路径、代理地址等技术细节 */
export function sanitizePlatformUserFacingMessage(
  raw: string,
  fallback: string = DEFAULT_FALLBACK,
): string {
  let text = tryExtractJsonMessage(String(raw || '').trim());
  if (!text) return fallback;

  text = text.replace(/^\/api\/[^\s:]+:\s*/i, '');

  for (const pattern of TECHNICAL_PATTERNS) {
    text = text.replace(pattern, '');
  }

  text = text
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,;:\s-]+|[,;:\s-]+$/g, '')
    .trim();

  if (!text || /^HTTP\s+\d{3}$/i.test(text)) return fallback;
  return text;
}
