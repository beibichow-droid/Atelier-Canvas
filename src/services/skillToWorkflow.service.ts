/**
 * 从 Skill 生成工作流 - 流式请求 + 截断续写 + 解析
 * 使用 stream: true 避免长响应导致连接关闭，截断时自动续写一次。
 */

import { SKILL_TO_WORKFLOW_SYSTEM_PROMPT, SKILL_TO_WORKFLOW_CONTINUE_PROMPT, SKILL_TO_WORKFLOW_CONVERT_SYSTEM_PROMPT } from '../config/skillToWorkflowPrompt';

export interface WorkflowInputItem {
    id: string;
    name: string;
    type: 'text' | 'image' | 'number';
    required?: boolean;
    default?: string;
}

export interface WorkflowStep {
    id: string;
    name: string;
    description: string;
    systemPrompt?: string;
}

export interface SkillToWorkflowResult {
    workflowName: string;
    workflowInputs?: WorkflowInputItem[];
    steps: WorkflowStep[];
}

/**
 * 标准化内容：去掉 BOM、统一换行、去掉空字符
 */
function normalizeContent(content: string): string {
    return content
        .replace(/\uFEFF/g, '')
        .replace(/\r\n?/g, '\n')
        .replace(/\0/g, '')
        .trim();
}

/**
 * 尝试移除 JSON 中常见的非法尾部逗号（, ] 与 , }），便于部分 API 返回的“宽松 JSON”能解析
 */
function removeTrailingCommas(jsonStr: string): string {
    return jsonStr
        .replace(/,\s*]/g, ']')
        .replace(/,\s*}/g, '}');
}

/**
 * 从内容中提取 ```json 或 ``` 代码块：匹配到「最后一个」```，避免 JSON 内 systemPrompt 等含 ``` 时被截断
 * 支持整段以 ``` 开头，或前有说明文字（如「解析结果」）的情况
 */
function extractCodeBlockToLastBacktick(content: string): string | null {
    const raw = content.trim().replace(/^【\s*/, '').replace(/\s*】\s*$/, '').trim();
    const firstBacktick = raw.indexOf('```');
    if (firstBacktick === -1) return null;
    const fromFirst = raw.slice(firstBacktick);
    const openMatch = fromFirst.match(/^```(?:json)?\s*\n?/);
    if (!openMatch) return null;
    const afterOpen = fromFirst.slice(openMatch[0].length);
    const lastBacktick = afterOpen.lastIndexOf('```');
    if (lastBacktick === -1) return afterOpen.trim();
    return afterOpen.slice(0, lastBacktick).trim();
}

/**
 * 从 content 中提取最外层完整 JSON 对象（忽略尾部模型说明等文字）
 * 兼容：首尾全角括号【】、尾部含 `}` 的说明文字、无闭合 ``` 的代码块、内容前有杂项时通过 workflowName 定位根
 */
function extractOutermostJson(content: string): string {
    let raw = content.trim();
    // 若整体被 ```json ... ``` 包裹，优先按「到最后一个 ```」取内容，避免 JSON 内含 ``` 被截断
    const openTag = raw.match(/^【?\s*```(?:json)?\s*\n?/);
    if (openTag) {
        const afterOpen = raw.slice(openTag[0].length);
        const lastBacktick = afterOpen.lastIndexOf('```');
        if (lastBacktick !== -1) raw = afterOpen.slice(0, lastBacktick).trim();
        else raw = afterOpen.trim();
    } else {
        const codeBlockMatch = raw.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/);
        if (codeBlockMatch) raw = codeBlockMatch[1].trim();
    }
    raw = raw.replace(/^【\s*/, '').replace(/\s*】\s*$/, '').trim();
    let firstBrace = raw.indexOf('{');
    if (firstBrace === -1) return raw;
    const workflowNameKey = raw.indexOf('"workflowName"');
    const workflowNameSnake = raw.indexOf('"workflow_name"');
    const keyPos = workflowNameKey === -1 ? workflowNameSnake : (workflowNameSnake === -1 ? workflowNameKey : Math.min(workflowNameKey, workflowNameSnake));
    if (keyPos !== -1 && keyPos < 600) {
        const braceBeforeKey = raw.lastIndexOf('{', keyPos);
        if (braceBeforeKey !== -1) firstBrace = braceBeforeKey;
    }
    let depth = 0;
    let inString = false;
    let escape = false;
    let quoteChar = '"';
    for (let i = firstBrace; i < raw.length; i++) {
        const c = raw[i];
        if (escape) {
            escape = false;
            continue;
        }
        if (c === '\\' && inString) {
            escape = true;
            continue;
        }
        if (!inString) {
            if (c === '{') depth++;
            else if (c === '}') {
                depth--;
                if (depth === 0) return raw.slice(firstBrace, i + 1);
            } else if (c === '"' || c === "'") {
                inString = true;
                quoteChar = c;
            }
            continue;
        }
        if (c === quoteChar) inString = false;
    }
    return raw.slice(firstBrace);
}

/**
 * 备用：按 steps 数组与根对象结尾 ]} 截取，避免尾部说明中的 `}` 干扰
 */
function extractJsonByStepsEnd(content: string): string | null {
    let raw = content.trim().replace(/^【\s*/, '').replace(/\s*】\s*$/, '').trim();
    const codeBlockMatch = raw.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/);
    const base = codeBlockMatch ? codeBlockMatch[1].trim().replace(/^【\s*/, '').replace(/\s*】\s*$/, '').trim() : raw;
    let firstBrace = base.indexOf('{');
    if (firstBrace === -1) return null;
    const workflowNameKey = base.indexOf('"workflowName"');
    const workflowNameSnake = base.indexOf('"workflow_name"');
    const keyPos = workflowNameKey === -1 ? workflowNameSnake : (workflowNameSnake === -1 ? workflowNameKey : Math.min(workflowNameKey, workflowNameSnake));
    if (keyPos !== -1 && keyPos < 600) {
        const braceBeforeKey = base.lastIndexOf('{', keyPos);
        if (braceBeforeKey !== -1) firstBrace = braceBeforeKey;
    }
    const lastMatch = base.match(/\]\s*}\s*$/);
    if (lastMatch && lastMatch.index != null) {
        const end = lastMatch.index + lastMatch[0].length;
        if (end > firstBrace) return base.slice(firstBrace, end);
    }
    return null;
}

/**
 * 从 LLM 返回的 content 中提取并解析 JSON（兼容尾部说明、多格式字段）
 */
export function parseSkillToWorkflowResponse(content: string): SkillToWorkflowResult {
    const raw = extractOutermostJson(content);
    const normalized = removeTrailingCommas(raw);
    let parsed: unknown;
    try {
        parsed = JSON.parse(normalized);
    } catch (e) {
        throw new Error('返回格式无效：无法解析 JSON，请重试或精简 Skill 内容');
    }
    return parseWorkflowObject(parsed);
}

/**
 * 将已解析的对象转为 SkillToWorkflowResult（与 parseSkillToWorkflowResponse 同一套校验与字段兼容）
 */
export function parseWorkflowObject(parsed: unknown): SkillToWorkflowResult {
    if (!parsed || typeof parsed !== 'object') {
        throw new Error('返回格式无效：缺少有效 JSON 对象');
    }
    let obj = parsed as Record<string, unknown>;
    if (obj.result && typeof obj.result === 'object' && obj.result !== null) {
        obj = obj.result as Record<string, unknown>;
    } else if (obj.data && typeof obj.data === 'object' && obj.data !== null) {
        obj = obj.data as Record<string, unknown>;
    }
    const workflowName = typeof obj.workflowName === 'string'
        ? obj.workflowName
        : (typeof obj.workflow_name === 'string' ? obj.workflow_name : '未命名工作流');
    let stepsRaw = obj.steps;
    if (!Array.isArray(stepsRaw) && Array.isArray(obj.step_list)) {
        stepsRaw = obj.step_list;
    }
    if (!Array.isArray(stepsRaw) || stepsRaw.length < 1) {
        throw new Error('返回格式无效：缺少 steps 数组或 steps 为空');
    }
    const steps: WorkflowStep[] = stepsRaw.map((s: unknown, idx: number) => {
        const item = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
        const name = typeof item.name === 'string' ? item.name : (typeof item.step_name === 'string' ? item.step_name : `步骤${idx + 1}`);
        const description = typeof item.description === 'string' ? item.description : (typeof item.desc === 'string' ? item.desc : '');
        const systemPrompt = typeof item.systemPrompt === 'string' ? item.systemPrompt : (typeof item.system_prompt === 'string' ? item.system_prompt : description);
        const id = typeof item.id === 'string' ? item.id : `step_${idx + 1}`;
        return { id, name, description, systemPrompt: systemPrompt || description };
    });
    return {
        workflowName: workflowName || '未命名工作流',
        workflowInputs: Array.isArray(obj.workflowInputs) ? obj.workflowInputs as WorkflowInputItem[] : (Array.isArray(obj.workflow_inputs) ? obj.workflow_inputs as WorkflowInputItem[] : undefined),
        steps,
    };
}

/**
 * 尝试解析当前内容为工作流结果（多策略：最外层括号 → 按 ]} 结尾截取 → 去尾部说明 → 补括号），供「从当前结果创建」使用
 * 返回 { result, errorMessage }，失败时 errorMessage 为最后一次解析的错误信息便于排查
 */
export function tryParseSkillToWorkflowContentWithError(content: string): { result: SkillToWorkflowResult | null; errorMessage?: string } {
    content = normalizeContent(content);
    let lastError: string | undefined;

    const tryParse = (text: string): SkillToWorkflowResult | null => {
        try {
            return parseSkillToWorkflowResponse(text);
        } catch (e) {
            lastError = e instanceof Error ? e.message : String(e);
            return null;
        }
    };

    // 策略1：整段被 【】 包裹的 ```json ... ```，按「到最后一个 ```」提取，再取最外层 JSON（兼容内容内含 ```）
    const codeBlockFull = extractCodeBlockToLastBacktick(content);
    if (codeBlockFull && codeBlockFull.startsWith('{')) {
        const outer = extractOutermostJson(codeBlockFull);
        const cleaned = removeTrailingCommas(outer);
        try {
            const result = parseWorkflowObject(JSON.parse(cleaned));
            return { result };
        } catch (e) {
            lastError = e instanceof Error ? e.message : String(e);
        }
    }

    // 策略2：常规代码块（非贪婪）内即完整 JSON
    try {
        const codeMatch = content.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/);
        const inner = codeMatch ? codeMatch[1].trim().replace(/^【\s*/, '').replace(/\s*】\s*$/, '').trim() : content;
        if (inner.startsWith('{')) {
            const cleaned = removeTrailingCommas(inner);
            const parsed = JSON.parse(cleaned);
            const result = parseWorkflowObject(parsed);
            return { result };
        }
    } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
    }

    // 策略3：直接整段为最外层 JSON（含去尾部说明、括号配对）
    let result = tryParse(content);
    if (result) return { result };

    const byStepsEnd = extractJsonByStepsEnd(content);
    if (byStepsEnd) {
        result = tryParse(byStepsEnd);
        if (result) return { result };
    }

    const strippedTrailing = content.replace(/\s*上述\s*JSON\s*已经[\s\S]*$/i, '').trim();
    if (strippedTrailing !== content) {
        result = tryParse(strippedTrailing);
        if (result) return { result };
        const byStepsEnd2 = extractJsonByStepsEnd(strippedTrailing);
        if (byStepsEnd2) result = tryParse(byStepsEnd2);
    }

    const repaired = tryRepairTruncatedJson(content);
    if (repaired) {
        result = tryParse(repaired);
        if (result) return { result };
    }
    if (byStepsEnd) {
        const repairedSteps = tryRepairTruncatedJson(byStepsEnd);
        if (repairedSteps) result = tryParse(repairedSteps);
    }

    return { result: result || null, errorMessage: lastError };
}

export function tryParseSkillToWorkflowContent(content: string): SkillToWorkflowResult | null {
    return tryParseSkillToWorkflowContentWithError(content).result;
}

export interface ConvertContentToWorkflowParams {
    content: string;
    apiKey: string;
    baseUrl: string;
    model: string;
    /** 流式接收时每收到一段可回调（可选，用于展示转换进度） */
    onStreamChunk?: (partialContent: string) => void;
}

/**
 * 调用大模型将任意格式的解析结果智能转换为工作流 JSON（流式请求并积累，避免长响应导致 ERR_CONNECTION_CLOSED）
 */
export async function convertContentToWorkflowJson(params: ConvertContentToWorkflowParams): Promise<string> {
    const { content, apiKey, baseUrl, model, onStreamChunk } = params;
    const url = `${baseUrl.replace(/\/+$/, '')}/v1/chat/completions`;
    const body = {
        model,
        messages: [
            { role: 'system', content: SKILL_TO_WORKFLOW_CONVERT_SYSTEM_PROMPT },
            { role: 'user', content: content.slice(0, 120000) },
        ],
        max_tokens: 16384,
    };
    return streamAndAccumulate(url, apiKey, body, onStreamChunk);
}

export interface CallSkillToWorkflowParams {
    skillText: string;
    apiKey: string;
    baseUrl: string;
    model: string;
    /** 流式接收时每收到一段内容就回调（用于界面“提示词流式输入”展示） */
    onStreamChunk?: (partialContent: string) => void;
}

/** 续写参数：在已有内容基础上继续生成并解析 */
export interface CallSkillToWorkflowContinueParams extends CallSkillToWorkflowParams {
    /** 已有内容（截断或未完成的内容），续写将在此基础上追加 */
    existingContent: string;
}

/**
 * 流式请求：读取 SSE 并积累 content，避免长响应导致连接关闭
 */
async function streamAndAccumulate(
    url: string,
    apiKey: string,
    body: Record<string, unknown>,
    onChunk?: (partial: string) => void
): Promise<string> {
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...body, stream: true }),
    });

    if (!response.ok) {
        const errText = await response.text();
        throw new Error(errText || `请求失败: ${response.status}`);
    }

    if (!response.body) {
        throw new Error('无响应体');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let fullContent = '';
    let buffer = '';

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const chunk = decoder.decode(value, { stream: true });
            buffer += chunk;
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || trimmed === 'data: [DONE]') continue;
                if (trimmed.startsWith('data: ')) {
                    try {
                        const jsonStr = trimmed.slice(6);
                        if (jsonStr === '[DONE]') continue;
                        const chunkData = JSON.parse(jsonStr);
                        const delta =
                            chunkData.choices?.[0]?.delta?.content
                            || chunkData.choices?.[0]?.text
                            || chunkData.delta?.content
                            || chunkData.content
                            || '';
                        if (delta) {
                            fullContent += delta;
                            onChunk?.(fullContent);
                        }
                    } catch {
                        // 忽略单条解析错误
                    }
                }
            }
        }
        if (buffer.trim().startsWith('data: ') && buffer.trim() !== 'data: [DONE]') {
            try {
                const chunkData = JSON.parse(buffer.trim().slice(6));
                const delta = chunkData.choices?.[0]?.delta?.content || chunkData.delta?.content || '';
                if (delta) {
                    fullContent += delta;
                    onChunk?.(fullContent);
                }
            } catch {
                // ignore
            }
        }
    } finally {
        reader.releaseLock();
    }
    return fullContent;
}

/**
 * 尝试将截断的 JSON 补全为可解析（先提取最外层再补尾括号），若仍失败返回 null
 */
function tryRepairTruncatedJson(content: string): string | null {
    const raw = extractOutermostJson(content).trim();
    let repaired = raw;
    const openBraces = (raw.match(/\{/g) || []).length;
    const closeBraces = (raw.match(/\}/g) || []).length;
    const openBrackets = (raw.match(/\[/g) || []).length;
    const closeBrackets = (raw.match(/\]/g) || []).length;
    for (let i = 0; i < openBrackets - closeBrackets; i++) repaired += ']';
    for (let i = 0; i < openBraces - closeBraces; i++) repaired += '}';
    try {
        JSON.parse(repaired);
        return repaired;
    } catch {
        return null;
    }
}

/**
 * 流式调用大模型解析 Skill，支持 onStreamChunk 展示“提示词流式输入”；若响应被截断则自动续写一次
 */
export async function callSkillToWorkflow(params: CallSkillToWorkflowParams): Promise<SkillToWorkflowResult> {
    const { skillText, apiKey, baseUrl, model, onStreamChunk } = params;
    const url = `${baseUrl.replace(/\/+$/, '')}/v1/chat/completions`;

    const body = {
        model,
        messages: [
            { role: 'system', content: SKILL_TO_WORKFLOW_SYSTEM_PROMPT },
            { role: 'user', content: skillText },
        ],
        max_tokens: 16384,
    };

    let content = await streamAndAccumulate(url, apiKey, body, onStreamChunk);

    const tryParse = (text: string): SkillToWorkflowResult | null => {
        try {
            return parseSkillToWorkflowResponse(text);
        } catch {
            return null;
        }
    };

    let result = tryParse(content);
    if (result) return result;

    const repaired = tryRepairTruncatedJson(content);
    if (repaired) {
        result = tryParse(repaired);
        if (result) return result;
    }

    // 截断：续写一次
    const continueBody = {
        model,
        messages: [
            { role: 'system', content: SKILL_TO_WORKFLOW_SYSTEM_PROMPT },
            { role: 'user', content: skillText },
            { role: 'assistant', content: content },
            { role: 'user', content: SKILL_TO_WORKFLOW_CONTINUE_PROMPT },
        ],
        max_tokens: 8192,
    };

    const continued = await streamAndAccumulate(url, apiKey, continueBody, (partial) => {
        onStreamChunk?.(content + partial);
    });
    content = content + continued;
    result = tryParse(content);
    if (result) return result;

    const repairedAgain = tryRepairTruncatedJson(content);
    if (repairedAgain) {
        result = tryParse(repairedAgain);
        if (result) return result;
    }

    throw new Error('返回格式无效：无法解析 JSON（可能被截断），请精简 Skill 内容后重试');
}

/**
 * 根据已有内容续写：发续写请求，流式追加到 existingContent，最后解析并返回结果
 */
export async function callSkillToWorkflowContinue(params: CallSkillToWorkflowContinueParams): Promise<SkillToWorkflowResult> {
    const { skillText, apiKey, baseUrl, model, existingContent, onStreamChunk } = params;
    const url = `${baseUrl.replace(/\/+$/, '')}/v1/chat/completions`;

    const continueBody = {
        model,
        messages: [
            { role: 'system', content: SKILL_TO_WORKFLOW_SYSTEM_PROMPT },
            { role: 'user', content: skillText },
            { role: 'assistant', content: existingContent },
            { role: 'user', content: SKILL_TO_WORKFLOW_CONTINUE_PROMPT },
        ],
        max_tokens: 8192,
    };

    const continued = await streamAndAccumulate(url, apiKey, continueBody, (partial) => {
        onStreamChunk?.(existingContent + partial);
    });
    const content = existingContent + continued;

    const tryParse = (text: string): SkillToWorkflowResult | null => {
        try {
            return parseSkillToWorkflowResponse(text);
        } catch {
            return null;
        }
    };

    let result = tryParse(content);
    if (result) return result;

    const repaired = tryRepairTruncatedJson(content);
    if (repaired) {
        result = tryParse(repaired);
        if (result) return result;
    }

    throw new Error('返回格式无效：续写后仍无法解析 JSON，可再次点击续写或精简 Skill 内容');
}
