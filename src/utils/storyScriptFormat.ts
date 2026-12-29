/**
 * 剧情剧本 / 视频节点 prompt 格式（与 scripts/mcp-script-workflow.mjs 对齐，供 TextNode 使用）
 */

export function extractExpandedScriptBody(text: string): string {
  const t = String(text || '').trim();
  if (!t) return '';

  if (!/你是短视频广告分镜编剧|【任务】请将下方/.test(t)) {
    const m = t.match(/(【\s*一[、.]\s*风格与整体氛围\s*】[\s\S]*)/i);
    return m ? m[1].trim() : t;
  }

  const matches = [...t.matchAll(/【\s*一[、.]\s*风格与整体氛围\s*】/gi)];
  if (matches.length >= 2) {
    return t.slice(matches[matches.length - 1].index).trim();
  }

  const afterRawParts = t.split(/【\s*原始剧情\s*】/i);
  if (afterRawParts.length > 1) {
    const tail = afterRawParts[afterRawParts.length - 1];
    const idx = tail.search(/【\s*一[、.]\s*风格与整体氛围\s*】/i);
    if (idx >= 0) return tail.slice(idx).trim();
  }

  return '';
}

export function isStoryExpandInstructionText(text: string): boolean {
  const t = String(text || '').trim();
  if (!/你是短视频广告分镜编剧|【任务】请将下方/.test(t)) return false;
  const body = extractExpandedScriptBody(t);
  if (
    body &&
    (/【\s*四[、.]\s*分镜头描述\s*】/i.test(body) ||
      /【\s*四[、.]\s*\d+\s*s分镜头描述\s*】/i.test(body)) &&
    body.length > 400
  ) {
    return false;
  }
  return /【\s*原始剧情\s*】/.test(t) || /【\s*输出结构/.test(t);
}

/** Chat 已扩写完成（含一至四节），用于阻止懒加载 / 重挂载时重复请求 API */
export function hasCompletedStoryScriptText(text: string): boolean {
  const t = String(text || '').trim();
  if (!t || isStoryExpandInstructionText(t)) return false;
  const body = extractExpandedScriptBody(t) || t;
  if (!/【\s*一[、.]\s*风格与整体氛围\s*】/i.test(body)) return false;
  if (
    !/【\s*四[、.]\s*分镜头描述\s*】/i.test(body) &&
    !/【\s*四[、.]\s*\d+\s*s分镜头描述\s*】/i.test(body)
  ) {
    return false;
  }
  const sec1 = body.match(
    /【\s*一[、.]\s*风格与整体氛围\s*】\s*([\s\S]*?)【\s*二[、.]\s*场景设定\s*】/i
  );
  if (!sec1 || sec1[1].trim().length < 40) return false;
  return body.length > 400;
}

export function normalizeVideoScriptRefs(text: string): string {
  let out = String(text || '');
  out = out.replace(/@(\d+)\s*(?:人物|精灵|角色)/gu, '@$1');
  return out;
}

/** 视频节点：一至四节，去掉第五节角色卡 */
export function buildVideoPromptForNode(scriptText: string): string {
  let text = extractExpandedScriptBody(scriptText) || String(scriptText || '').trim();
  text = text
    .replace(
      /【?\s*[五六][、.]?\s*(?:可直接用于生成的|真人)?角色卡提示词\s*】?[\s\S]*$/i,
      ''
    )
    .trim();
  text = text.replace(/【?\s*五[、.]?\s*可直接接[\s\S]*$/i, '').trim();
  text = text.replace(/【\s*风格补充\s*】[\s\S]*?(?=【\s*一[、.]|$)/gi, '').trim();
  text = text.replace(/【\s*原始剧情\s*】[\s\S]*$/i, '').trim();
  if (!/【\s*一[、.]\s*风格与整体氛围\s*】/i.test(text)) {
    return normalizeVideoScriptRefs(scriptText);
  }
  return normalizeVideoScriptRefs(text);
}

export function shouldSkipAutoStoryChatRun(settings: Record<string, unknown> | undefined): boolean {
  if (!settings || settings.aiGenerated !== true) return false;
  const text = String(settings.text || '').trim();
  return hasCompletedStoryScriptText(text);
}
