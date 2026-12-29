/**
 * 表格智能分类服务 - 调用大模型分析文本并输出结构化表格
 * 列名由大模型根据文本内容动态生成，不固定
 */

import { buildApiRequestFailureMessage } from '../utils/apiGenerationErrorMessage';
import { postAgentChatRequest } from '../utils/agentChatStream';
import { extractGeminiOfficialText, type GeminiChatApiFormat } from '../utils/geminiChatApi';
import type { ReasoningEffort } from '../utils/reasoningEffort';

export interface DynamicTableResult {
  columns: string[];
  rows: Array<{ id: string; [key: string]: string }>;
}

const generateRowId = () => `row-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const BASE_PROMPT = `你是一个专业的内容分类助手。请分析用户提供的文本，提取其中的结构化信息，并整理成表格。

【重要】整理分类时不能改变原文里的内容，只负责归类排列，要细致保留原文所有信息。不要增删改原文，仅按类别整理。
1. 根据文本内容智能确定列名，不固定。例如：分镜类可能是 时间段、镜头类型、画面描述、视觉/技术要求、音效/旁白；列表类可能是 序号、名称、说明。
2. 每一行对应一个完整条目。
3. 列名用简短中文，清晰表达含义。
4. 将原文内容准确归类到对应列，保持原文信息完整，不遗漏、不篡改。
5. 只输出 JSON，不要其他文字。格式如下：
{
  "columns": ["列1", "列2", "列3", ...],
  "rows": [
    {"列1": "值1", "列2": "值2", ...},
    ...
  ]
}`;

export type TableChatCallOptions = {
  baseUrl: string;
  apiKey: string;
  modelName: string;
  modelId?: string;
  format?: GeminiChatApiFormat;
  reasoningEffort?: ReasoningEffort;
};

export async function classifyTableWithLLM(
  text: string,
  options: TableChatCallOptions & { customPrompt?: string },
): Promise<DynamicTableResult> {
  const { customPrompt } = options;
  const systemPrompt = customPrompt?.trim()
    ? `${BASE_PROMPT}\n\n【用户自定义指令】${customPrompt}`
    : BASE_PROMPT;
  const content = await callChat(options, [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `请分析以下文本，提取结构化表格数据（保持原文不变，仅归类整理）：\n\n${text}` },
  ], 16000);

  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('未找到 JSON 格式的表格数据');
  }

  const parsed = JSON.parse(jsonMatch[0]);
  const columns: string[] = Array.isArray(parsed.columns)
    ? parsed.columns.map((c: unknown) => String(c).trim()).filter(Boolean)
    : [];
  const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];

  const rows = rawRows.map((r: Record<string, unknown>) => {
    const row: Record<string, string> = { id: generateRowId() };
    columns.forEach(col => {
      const val = r[col] ?? r[col.toLowerCase()] ?? r[col.toUpperCase()] ?? '';
      row[col] = String(val ?? '').trim();
    });
    return row;
  });

  if (columns.length === 0 || rows.length === 0) {
    throw new Error('未生成有效的表格列或行');
  }

  return { columns, rows };
}

export const TABLE_PROMPT_COLUMN = '画面提示词';
const LIST_LIMITS = { columns: 12, rows: 40, cellChars: 8000 };
const BANNED_COLUMN = /^(?:图片|参考图|生成输入|输入\s*\d+)$/;

async function callChat(
  options: TableChatCallOptions,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  maxTokens: number,
): Promise<string> {
  const format = options.format || 'openai';
  const response = await postAgentChatRequest({
    format,
    baseUrl: options.baseUrl,
    apiKey: options.apiKey,
    modelName: options.modelName,
    modelId: options.modelId,
    messages,
    maxTokens,
    temperature: 0.3,
    stream: false,
    reasoningEffort: options.reasoningEffort,
  });
  if (!response.ok) {
    throw new Error(buildApiRequestFailureMessage(response.status));
  }
  const data = await response.json();
  if (format === 'gemini-official') {
    return extractGeminiOfficialText(data);
  }
  return String(
    data.choices?.[0]?.message?.content ||
      data.data?.choices?.[0]?.message?.content ||
      data.content ||
      '',
  );
}

function parseListTable(content: string): DynamicTableResult {
  let parsed: { columns?: unknown; rows?: unknown };
  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('empty');
    parsed = JSON.parse(jsonMatch[0]);
  } catch {
    throw new Error('模型没有返回表格');
  }
  const columns = (Array.isArray(parsed.columns) ? parsed.columns : [])
    .map((col) => String(col ?? '').trim())
    .filter((col) => col && !BANNED_COLUMN.test(col))
    .slice(0, LIST_LIMITS.columns);
  if (!columns.includes(TABLE_PROMPT_COLUMN)) columns.unshift(TABLE_PROMPT_COLUMN);
  const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
  const rows = rawRows.slice(0, LIST_LIMITS.rows).map((raw, index) => {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const row: DynamicTableResult['rows'][number] = { id: `row-${Date.now()}-${index}` };
    columns.forEach((col) => {
      const val = source[col] ?? '';
      row[col] = String(val ?? '').trim().slice(0, LIST_LIMITS.cellChars);
    });
    if (!row[TABLE_PROMPT_COLUMN]) {
      row[TABLE_PROMPT_COLUMN] = columns
        .filter((col) => col !== TABLE_PROMPT_COLUMN)
        .map((col) => row[col])
        .filter(Boolean)
        .join('\n');
    }
    return row;
  });
  if (!rows.length) throw new Error('模型没有返回表格行');
  return { columns, rows };
}

/** 生成列表：先规划，再出表。解析失败只再修一次。 */
export async function generateListTableWithLLM(
  text: string,
  options: TableChatCallOptions & {
    customPrompt?: string;
    mediaHierarchy?: string;
    onStage?: (stage: 'planning' | 'generating' | 'repairing') => void;
  },
): Promise<DynamicTableResult & { plan: string }> {
  const instruction = options.customPrompt?.trim() || '';
  const source = [text.trim(), options.mediaHierarchy?.trim()].filter(Boolean).join('\n\n');
  const generationSystem = instruction
    ? [
        '用户的自定义指令优先级最高，必须执行，不要只把原文原样拆开。',
        `自定义指令：${instruction}`,
        '按指令补写或改写后，整理成表格。必须有「画面提示词」列，每一行是一条可直接用于绘画的提示词。',
        '不要创建图片、参考图或生成输入列。只返回一个 JSON。',
      ].join('\n')
    : [
        '你在拆分用户给出的原文，不是重新创作。',
        '每一行对应原文里的一个条目。原文有几条就出几行，不要合并，也不要多写。',
        '「画面提示词」必须原样抄写该条的英文提示词；没有英文时原样抄写画面描述。禁止写成「设计指令」，禁止概括、润色或补写关系句。',
        '名称、画面设计也原样摘录。',
        '不要创建图片、参考图或生成输入列。',
        '只返回一个 JSON：{"columns":["名称","画面设计","画面提示词"],"rows":[{"名称":"...","画面设计":"...","画面提示词":"..."}]}',
      ].join('\n');
  const askTable = (extra: string) => callChat(options, [
    { role: 'system', content: generationSystem },
    { role: 'user', content: extra },
  ], 8192);

  options.onStage?.('generating');
  let raw = await askTable(instruction
    ? `按自定义指令处理下面的上游内容，并输出表格：\n\n${source}`
    : `按原文拆成表格，单元格保持原文：\n\n${source}`);
  try {
    return { ...parseListTable(raw), plan: '' };
  } catch {
    options.onStage?.('repairing');
    raw = await askTable(`把下面结果修成合法表格 JSON。不要删原文，不要改写成设计指令，不要 Markdown。必须有「画面提示词」列。\n\n待修复：${raw}`);
    return { ...parseListTable(raw), plan: '' };
  }
}
