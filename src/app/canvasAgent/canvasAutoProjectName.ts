const UNTITLED_CANVAS_RE = /^(未命名项目|未命名画布|Untitled(\s+(Project|Canvas))?)(\s*#?\d+)?$/i;

const GENERIC_CANVAS_NAME_STOPWORDS = new Set([
  '未命名项目', '未命名画布', '未命名', 'untitled', 'project', 'canvas',
  '正面', '背面', '侧面', '正视图', '侧视图', '背视图', '侧颜', '侧脸', '正脸',
  '全身', '半身', '胸像', '大头', '大头照', '头像', '证件照', '定脸', '定脸照', '定帧', '定帧图',
  '三视图', '四视图', '六视图', '九宫格', '十六宫格', '宫格', '多视图', '视图',
  '场景', '空镜', '场景空镜', '背景', '环境', '空间', '空间规划图', '三维空间', '平面图',
  '道具', '信物', '道具信物', '物品', '封面', '剧情封面', '宣发封面', '海报', '高光', '高光卡', '高光图',
  '分镜', '分镜图', '分镜简报', '视频分镜', '通话', '视频通话', '通话定帧', '彩蛋', '开场', '预告',
  '角色卡', '角色', '人物', '男主', '男主角', '女主', '女主角', '主角', '人设', '档案', '设定', '设定图', '人物设定',
  '提示词', '生图提示词', '视频提示词', '设计图提示词', '剧本', '日常', '剧情', '剧情共用', '日常prompt', '剧情共用prompt',
  '设计图', '视频', '音频', '声音', '配音', '换声', '动作', '表情', '服设', '服装', '换装', '造型', '衍生造型', '皮肤', '新皮肤',
  '锚点', '核心锚点', '角色锚点', '母版', '资产', '资产图', '原画', '成片', '草图', '参考图', '参考', '效果图', '预览', '界面预览',
  '图像放大结果', '放大结果', '精绘', '节点', '新建', '测试', '未归档画布', '新剧情', '新角色', '模板', '色板',
  'prompt', 'ssr', 'sr', 'pov', 'ui', 'psd', 'png', 'jpg', 'cg', 'id', 'video', 'image', 'scene', 'prop', 'cover',
  'full', 'head', 'body', 'sheet', 'portrait', 'anchor', 'outfit', 'variant', 'card', 'script', 'test', 'demo', 'draft',
  'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'o1', 'o2', 'o3', 'o4', 'o5', 'o6',
  's1', 's2', 's3', 's4', 's5', 's6', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6',
  'v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'ssr1', 'ssr2', 'ssr3',
]);

const GENERIC_ASSET_TOKEN_RE = /^(?:[a-z]+\d+|\d+(?:[:：x×]\d+)?|2x2|2x3|3x3|3:2|3:4|4:3|9:16|16:9|1:1|1k|2k|4k|8mp|r\d+|v\d+|ep\d+|step\d+|shot\d+|图\d+|第\d+[张个幕镜段页]?|正面|背面|侧面|全身|半身|胸像|大头|头像|证件照|定脸|定帧|三视图|四视图|六视图|九宫格|十六宫格|宫格|场景|空镜|道具|信物|封面|高光|分镜|通话|彩蛋|开场|预告|角色卡|角色|人物|男主|男主角|女主|主角|设定图?|提示词|剧本|日常|剧情|设计图|视频|动作|表情|服设|服装|换装|衍生造型|造型|锚点|核心锚点|母版|资产|原画|成片|草图|参考图?|效果图|预览|精绘|色板|prompt|ssr\d*|sr\d*|pov|ui|psd|45度|90度|三维空间规划图|影棚人物资产图|人物资产图|影棚四视图|白底|浅灰底|纯白底|无字|纯净|强化版|定色卡|定妆剧照|剧照|特写|近景|远景|中景|俯拍|仰拍)$/i;

const CHARACTER_ROLE_WRITE_ACTIONS = new Set([
  'gen_image',
  'create_node',
  'write_text',
  'create_image_series',
  'update_node',
  'batch_actions',
]);

export function isUntitledCanvasName(raw?: string | null): boolean {
  const trimmed = String(raw ?? '').trim();
  return !trimmed || UNTITLED_CANVAS_RE.test(trimmed);
}

export function isCanvasAutoNameAction(action?: string | null): boolean {
  return CHARACTER_ROLE_WRITE_ACTIONS.has(String(action ?? '').trim());
}

export function sanitizeCandidateCharacterName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw
    .trim()
    .replace(/^[\s#"'“”‘’《》【】\[\]()（）·•・:：\-—_｜|]+/, '')
    .replace(/[\s"'“”‘’《》【】\[\]()（）·•・:：\-—_｜|]+$/, '')
    .trim();
  if (!cleaned) return null;
  if (/[\r\n\t/\\]|https?:\/\//i.test(cleaned)) return null;
  // Exclude pure digits, pure ratios/resolution, or bare asset codes
  if (/^[\d\s:：x×._\-]+$/i.test(cleaned)) return null;
  const charLen = Array.from(cleaned).length;
  if (charLen < 2 || charLen > 16) return null;
  const lower = cleaned.toLowerCase();
  const compact = lower.replace(/\s+/g, '');
  if (GENERIC_CANVAS_NAME_STOPWORDS.has(lower) || GENERIC_CANVAS_NAME_STOPWORDS.has(compact)) return null;
  if (GENERIC_ASSET_TOKEN_RE.test(compact)) return null;
  if (UNTITLED_CANVAS_RE.test(cleaned)) return null;
  // Reject strings that look like "正面全身" or "场景空镜" (all composed of generic asset words)
  if (/^(?:正面|背面|侧面|全身|半身|胸像|大头|头像|证件照|定脸|定帧|三视图|四视图|六视图|九宫格|场景|空镜|道具|信物|封面|高光|分镜|通话|角色|人物|男主|设定|提示词|剧本|日常|剧情|设计|视频|动作|表情|服设|服装|造型|锚点|母版|资产|原画|成片|草图|参考|预览|精绘|色板|白底|浅灰|纯白|无字|纯净|强化|剧照|特写|图)+$/.test(compact)) {
    return null;
  }
  // If candidate starts/ends with whitespace-separated multiple words where the tail is pure descriptor, trim trailing descriptors only if not a foreign full name.
  if (/\s/.test(cleaned) && /[\u4e00-\u9fff]/.test(cleaned)) {
    const first = cleaned.split(/\s+/)[0];
    if (first && Array.from(first).length >= 2) {
      cleaned = first;
    }
  }
  // Re-validate after optional whitespace split
  const finalLen = Array.from(cleaned).length;
  if (finalLen < 2 || finalLen > 16) return null;
  const finalCompact = cleaned.toLowerCase().replace(/\s+/g, '');
  if (GENERIC_CANVAS_NAME_STOPWORDS.has(finalCompact) || GENERIC_ASSET_TOKEN_RE.test(finalCompact) || UNTITLED_CANVAS_RE.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function isDescriptorSegment(seg: string): boolean {
  const s = seg.trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return true;
  if (GENERIC_CANVAS_NAME_STOPWORDS.has(s) || GENERIC_ASSET_TOKEN_RE.test(s)) return true;
  return /(?:三视图|四视图|六视图|九宫格|十六宫格|宫格|证件照|全身|半身|胸像|大头|正面|背面|侧面|侧脸|空镜|场景|道具|信物|封面|分镜|定帧|通话|定脸|定妆|剧照|设定图?|母版|锚点|高光|提示词|造型|服设|换装|皮肤|原画|色板|规划图|资产图|特写|近景|远景|中景|俯拍|仰拍|prompt|ssr|sr|pov|ui|psd)/i.test(s);
}

function extractNameFromLabel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;

  // 1) Fixed character/sheet prefixes
  const fixedPatterns = [
    /^(?:角色卡|日常\s*Prompt|剧情共用\s*Prompt|设计图提示词|设计图|角色设定图?|人物设定|角色档案)\s*[·•・:：\-—_｜|]\s*([^·•・:：\-—_｜|()（）\r\n]+?)(?:\s*[·•・:：\-—_｜|()（）]|$)/i,
    /^剧本\s*[·•・:：\-—]\s*《[^》]+》\s*[（(]([^）)\r\n]+)[）)]/,
  ];
  for (const re of fixedPatterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const candidate = sanitizeCandidateCharacterName(m[1]);
      if (candidate) return candidate;
    }
  }

  // 2) Leading bracket tag: 【角色A】正面全身 / [角色B] 3:2 四视图
  const bracketMatch = text.match(/^[【\[]([^】\]\r\n]+)[】\]]\s*(.+)?$/);
  if (bracketMatch?.[1]) {
    const candidate = sanitizeCandidateCharacterName(bracketMatch[1]);
    if (candidate) return candidate;
  }

  // 3) Indexed prefix: A1_角色C_证件照 / O1-角色A-西装 / 01 · 角色B · 正面全身
  const indexedMatch = text.match(/^(?:[A-Za-z]{1,4}\d{1,3}|\d{1,3})\s*[·•・_\-—｜|/]\s*([^·•・_\-—｜|/\r\n]+?)(?:\s*[·•・_\-—｜|/]\s*(.+))?$/);
  if (indexedMatch?.[1]) {
    const candidate = sanitizeCandidateCharacterName(indexedMatch[1]);
    if (candidate) return candidate;
  }

  // 4) Split by common separators: 角色B · 3:2 四视图 / 角色A_正面全身
  const parts = text.split(/\s*[·•・_\-—｜|：:]\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const first = sanitizeCandidateCharacterName(parts[0]);
    const rest = parts.slice(1).join(' ');
    if (first && isDescriptorSegment(rest)) {
      return first;
    }
    // Check if the second segment is a character name while the first is a prefix like "定妆" or "人物"
    if (GENERIC_CANVAS_NAME_STOPWORDS.has(parts[0].toLowerCase().replace(/\s+/g, ''))) {
      const second = sanitizeCandidateCharacterName(parts[1]);
      if (second) return second;
    }
    // Also handle "林雾 · 某造型 · 正面" where any subsequent part looks like descriptor
    if (first && parts.slice(1).some((seg) => isDescriptorSegment(seg))) {
      return first;
    }
  }

  return null;
}

function extractNameFromBodyText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const head = raw.slice(0, 600);
  if (!head.trim()) return null;

  const patterns = [
    /^#\s*角色卡\s*[·•・:：\-—]\s*([^\r\n·•・｜|()（）]+)/m,
    /(?:角色名|人物名称?|男主角?|女主角?|主角|角色)\s*[:：]\s*([^\r\n，,。；;·•・｜|()（）]+)/,
  ];
  for (const re of patterns) {
    const m = head.match(re);
    if (m?.[1]) {
      const candidate = sanitizeCandidateCharacterName(m[1]);
      if (candidate) return candidate;
    }
  }
  return null;
}

function collectActionPayloads(action: string, payload: Record<string, unknown>): Array<Record<string, unknown>> {
  const list: Array<Record<string, unknown>> = [payload];
  if (action === 'batch_actions' && Array.isArray(payload.actions)) {
    for (const step of payload.actions) {
      if (!step || typeof step !== 'object' || Array.isArray(step)) continue;
      const rec = step as Record<string, unknown>;
      const subPayload = rec.payload && typeof rec.payload === 'object' && !Array.isArray(rec.payload)
        ? (rec.payload as Record<string, unknown>)
        : rec;
      list.push(subPayload);
    }
  }
  return list;
}

export function inferCharacterNameFromCanvasAction(action: string, payload: Record<string, unknown>): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const payloads = collectActionPayloads(action, payload);

  // Priority 1: explicit projectName / roleName / characterName / _autoProjectName
  for (const p of payloads) {
    for (const key of ['projectName', 'roleName', 'characterName', '_autoProjectName'] as const) {
      const candidate = sanitizeCandidateCharacterName(p[key]);
      if (candidate) return candidate;
    }
  }

  // Priority 2: nodeName / title / label (majority vote across batch steps)
  const counts = new Map<string, { count: number; firstIndex: number }>();
  let order = 0;
  for (const p of payloads) {
    for (const key of ['nodeName', 'title', 'label'] as const) {
      const extracted = extractNameFromLabel(p[key]);
      if (!extracted) continue;
      const prev = counts.get(extracted);
      if (prev) prev.count += 1;
      else counts.set(extracted, { count: 1, firstIndex: order });
      order += 1;
      break;
    }
  }
  if (counts.size > 0) {
    const best = [...counts.entries()].sort((a, b) => b[1].count - a[1].count || a[1].firstIndex - b[1].firstIndex)[0];
    return best[0];
  }

  // Priority 3: explicit headings/labels in text / content / prompt
  for (const p of payloads) {
    for (const key of ['text', 'content', 'prompt'] as const) {
      const candidate = extractNameFromBodyText(p[key]);
      if (candidate) return candidate;
    }
  }

  return null;
}
