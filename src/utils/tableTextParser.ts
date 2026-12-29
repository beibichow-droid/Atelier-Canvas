/**
 * 将 Chat 返回的表格文本智能解析为分镜表格行
 * 支持 Markdown 表格、JSON、段落式文本，智能分类填充
 */

export interface TableRow {
  id: string;
  时间段: string;
  镜头类型: string;
  画面描述: string;
  '视觉/技术要求': string;
  '音效/旁白': string;
}

const COL_KEYS = ['时间段', '镜头类型', '画面描述', '视觉/技术要求', '音效/旁白'] as const;

const generateRowId = () => `row-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

/** 镜头类型关键词：从【远景/全景】等提取 */
const SHOT_TYPE_PATTERN = /【([^】]+)】/g;
const SHOT_KEYWORDS = ['远景', '全景', '近景', '中景', '特写', '微距特写', '俯拍', '仰拍', '推镜头', '拉镜头', '跟拍'];

/** 从画面描述中提取镜头类型 */
function extractShotType(visualDesc: string): string {
  const found: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = SHOT_TYPE_PATTERN.exec(visualDesc)) !== null) {
    const s = m[1].trim();
    if (SHOT_KEYWORDS.some(k => s.includes(k)) || /^(远景|全景|近景|中景|特写|微距|俯|仰)/i.test(s)) {
      found.push(s);
    }
  }
  return found[0] || '';
}

/** 从画面描述中提取视觉/技术要求（8K、fps、布光等） */
const TECH_PATTERNS = [
  /(\d+fps[^\s,，。]*)/gi,
  /(\d+K分辨率[^\s,，。]*)/gi,
  /(探针镜头[^\s,，。]*)/gi,
  /(伦勃朗布光[^\s,，。]*)/gi,
  /(推镜头[^\s,，。]*)/gi,
  /(动态遮罩[^\s,，。]*)/gi,
  /(电影级调色[^\s,，。]*)/gi,
  /(侧逆光[^\s,，。]*)/gi,
  /(高对比度[^\s,，。]*)/gi,
  /(微距拍摄[^\s,，。]*)/gi,
  /(高速摄影[^\s,，。]*)/gi,
  /(Dolly\s*in[^\s,，。]*)/gi,
  /(Masking[^\s,，。]*)/gi,
];

/** 从画面描述中提取视觉/技术要求，不修改原描述 */
function extractVisualTechnical(desc: string): string {
  const extracted: string[] = [];
  for (const re of TECH_PATTERNS) {
    const m = desc.match(re);
    if (m) {
      m.forEach(s => {
        const t = s.trim();
        if (t && !extracted.includes(t)) extracted.push(t);
      });
    }
  }
  return extracted.join('。').replace(/。+/g, '。').trim();
}

/** 列名映射：源表头 → 目标列 */
const COLUMN_ALIASES: Record<string, keyof TableRow> = {
  时间段: '时间段', 时间: '时间段', time: '时间段', Time: '时间段',
  镜头类型: '镜头类型', 镜头: '镜头类型', shot_type: '镜头类型', 景别: '镜头类型',
  画面描述: '画面描述', 画面: '画面描述', description: '画面描述', Visual: '画面描述',
  '画面内容描述': '画面描述', '画面内容': '画面描述', 描述: '画面描述',
  '视觉/技术要求': '视觉/技术要求', 视觉: '视觉/技术要求', 技术: '视觉/技术要求',
  visual: '视觉/技术要求', technical: '视觉/技术要求', 要求: '视觉/技术要求',
  '音效/旁白': '音效/旁白', 音效: '音效/旁白', 旁白: '音效/旁白', Audio: '音效/旁白',
  sound: '音效/旁白', narration: '音效/旁白', '音效旁白': '音效/旁白',
};

function mapHeaderToCol(header: string): keyof TableRow | null {
  const h = header.trim().toLowerCase();
  for (const [alias, col] of Object.entries(COLUMN_ALIASES)) {
    if (h.includes(alias.toLowerCase()) || header.includes(alias)) return col;
  }
  if (/时间|time/i.test(header)) return '时间段';
  if (/镜头|shot|景别/i.test(header)) return '镜头类型';
  if (/画面|描述|visual|description/i.test(header)) return '画面描述';
  if (/视觉|技术|visual|technical/i.test(header)) return '视觉/技术要求';
  if (/音效|旁白|audio|sound|narration/i.test(header)) return '音效/旁白';
  return null;
}

/** 智能补全行：从已有内容提取镜头类型、视觉要求等 */
function enrichRow(row: TableRow): TableRow {
  let { 镜头类型, 画面描述, '视觉/技术要求': visual } = row;
  if (!镜头类型 && 画面描述) {
    镜头类型 = extractShotType(画面描述);
  }
  if (!visual && 画面描述) {
    visual = extractVisualTechnical(画面描述);
  }
  return { ...row, 镜头类型, 画面描述, '视觉/技术要求': visual };
}

/** 从 Markdown 表格解析 */
function parseMarkdownTable(text: string): TableRow[] {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  const headerIdx = lines.findIndex(l => l.startsWith('|') && l.endsWith('|'));
  if (headerIdx < 0) return [];

  const headerLine = lines[headerIdx];
  const headerParts = headerLine.split('|').map(h => h.trim());
  const headers = headerParts.length > 2 ? headerParts.slice(1, -1) : headerParts.filter(Boolean);
  const colMap = new Map<keyof TableRow, number>();
  headers.forEach((h, i) => {
    const col = mapHeaderToCol(h);
    if (col && !colMap.has(col)) colMap.set(col, i);
  });

  const rows: TableRow[] = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('|')) continue;
    // 不把整条 Markdown 分隔行写成字符类正则；Tailwind 会扫描源码注释和
    // 正则文本，容易将该字符集合误识别为任意工具类并生成非法 CSS。
    const isSeparatorRow = line
      .slice(1, line.endsWith('|') ? -1 : undefined)
      .split('|')
      .every(cell => /^:?-+:?$/.test(cell.trim()));
    if (isSeparatorRow) continue;
    const parts = line.split('|').map(c => c.trim());
    const cells = parts.length > 2 ? parts.slice(1, -1) : parts.filter(Boolean);
    if (cells.length === 0) continue;

    const getCell = (col: keyof TableRow) => {
      const idx = colMap.get(col);
      return (idx !== undefined ? (cells[idx] ?? '') : '').trim();
    };

    const row: TableRow = {
      id: generateRowId(),
      时间段: getCell('时间段'),
      镜头类型: getCell('镜头类型'),
      画面描述: getCell('画面描述'),
      '视觉/技术要求': getCell('视觉/技术要求'),
      '音效/旁白': getCell('音效/旁白'),
    };
    rows.push(enrichRow(row));
  }
  return rows;
}

/** 从 JSON 解析 */
function parseJsonTable(text: string): TableRow[] {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return [];

  try {
    const data = JSON.parse(jsonMatch[0]);
    const arr = data.rows || data.shots || data.data || (Array.isArray(data) ? data : []);
    if (!Array.isArray(arr) || arr.length === 0) return [];

    return arr.map((item: Record<string, unknown>) => {
      const row: TableRow = {
        id: generateRowId(),
        时间段: String(item.时间段 ?? item.time_range ?? item.time ?? item['时间'] ?? ''),
        镜头类型: String(item.镜头类型 ?? item.shot_type ?? item.镜头 ?? item.type ?? ''),
        画面描述: String(item.画面描述 ?? item.description ?? item.desc ?? item.visual ?? ''),
        '视觉/技术要求': String(item['视觉/技术要求'] ?? item['视觉技术要求'] ?? item.visual_technical ?? item.technical ?? ''),
        '音效/旁白': String(item['音效/旁白'] ?? item['音效旁白'] ?? item.sound ?? item.narration ?? item.audio ?? ''),
      };
      return enrichRow(row);
    });
  } catch {
    return [];
  }
}

/** 按时间段/镜头块解析（如 "0-2s"、"2-4s" 开头的段落） */
function parseTimeBlockText(text: string): TableRow[] {
  const shotPattern = /(微距特写|近景|中景|远景|特写|全景|远景|俯拍|仰拍)/i;
  const rows: TableRow[] = [];
  let match;

  const blockRegex = /(?:^|\n)\s*\*\*?(?:Row|行)?\s*(\d+)\s*\*\*?\s*[：:]?\s*([\s\S]*?)(?=\n\s*\*\*?(?:Row|行)|$)/gi;
  const altBlockRegex = /(?:^|\n)\s*(\d+-\d+s?)\s*[|｜]\s*([^|｜]+)\s*[|｜]\s*([^|｜]+)\s*[|｜]\s*([^|｜]*)/g;

  // 尝试 0-2s | 镜头 | 描述 格式
  while ((match = altBlockRegex.exec(text)) !== null) {
    rows.push({
      id: generateRowId(),
      时间段: (match[1] || '').trim(),
      镜头类型: (match[2] || '').trim(),
      画面描述: (match[3] || '').trim(),
      '视觉/技术要求': (match[4] || '').trim(),
      '音效/旁白': '',
    });
  }
  if (rows.length > 0) return rows;

  // 按时间段块
  const timeBlocks = text.split(/(?=\d+-\d+s?)/i);
  for (const block of timeBlocks) {
    const timeMatch = block.match(/^(\d+-\d+s?)\s*[：:]?\s*/i);
    if (!timeMatch) continue;

    const time = timeMatch[1];
    const rest = block.slice(timeMatch[0].length).trim();

    const lines = rest.split('\n').map(l => l.trim()).filter(Boolean);
    let shotType = '';
    let desc = '';
    let visual = '';
    let sound = '';

    const shotFound = rest.match(shotPattern);
    if (shotFound) shotType = shotFound[1];

    const descMatch = rest.match(/(?:画面描述|描述)[：:]\s*([^\n]+)/i);
    if (descMatch) desc = descMatch[1].trim();
    else if (lines[0] && !lines[0].includes('**')) desc = lines[0];

    const visualMatch = rest.match(/(?:视觉|技术|要求)[^：:]*[：:]\s*([^\n]+)/i);
    if (visualMatch) visual = visualMatch[1].trim();

    const soundMatch = rest.match(/(?:音效|旁白)[^：:]*[：:]\s*([^\n]+)/i);
    if (soundMatch) sound = soundMatch[1].trim();

    if (time || shotType || desc || visual || sound) {
      rows.push(enrichRow({
        id: generateRowId(),
        时间段: time,
        镜头类型: shotType,
        画面描述: desc,
        '视觉/技术要求': visual,
        '音效/旁白': sound,
      }));
    }
  }
  return rows;
}

/** 动态表格行（列名不固定） */
export type DynamicTableRow = { id: string; [key: string]: string };

/** 将表格行转为 Markdown 字符串 */
export function rowsToMarkdown(rows: TableRow[]): string;
export function rowsToMarkdown(rows: DynamicTableRow[], columns: string[]): string;
export function rowsToMarkdown(rows: TableRow[] | DynamicTableRow[], columns?: string[]): string {
  if (rows.length === 0) return '';
  const cols = columns ?? COL_KEYS;
  const header = '| ' + cols.join(' | ') + ' |';
  const sep = '| ' + cols.map(() => '---').join(' | ') + ' |';
  const body = rows.map((r) => {
    const rec = r as DynamicTableRow;
    return '| ' + cols.map((c) => (rec[c] ?? '').replace(/\n/g, ' ')).join(' | ') + ' |';
  }).join('\n');
  return header + '\n' + sep + '\n' + body;
}

/** 主入口：智能解析 */
export function parseTableText(text: string): TableRow[] {
  const t = (text || '').trim();
  if (!t) return [];

  // 1. Markdown 表格
  const mdRows = parseMarkdownTable(t);
  if (mdRows.length > 0) return mdRows;

  // 2. JSON
  const jsonRows = parseJsonTable(t);
  if (jsonRows.length > 0) return jsonRows;

  // 3. 时间段块
  const blockRows = parseTimeBlockText(t);
  if (blockRows.length > 0) return blockRows;

  return [];
}
