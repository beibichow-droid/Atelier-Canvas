/**
 * 分镜图表：从文本/JSON 解析提示词并分发到宫格
 */

export const STORYBOARD_CHART_MAX_GRID = 12;
export const STORYBOARD_CHART_MAX_TOTAL_GRID = 64;

export type StoryboardChartShot = Record<string, unknown>;

export type StoryboardChartJson = {
    layout_specification?: string;
    total_shots?: number;
    shots?: StoryboardChartShot[];
};

export type StoryboardChartCell = {
    id: string;
    prompt: string;
    refs?: number[];
    linkNodeId?: string;
};

export type StoryboardChartGridMode = 'grid' | 'rows-cols';

export type StoryboardChartParseResult =
    | { kind: 'json'; data: StoryboardChartJson }
    | { kind: 'prompt_array'; prompts: string[] };

/** 清洗单段内容：去掉 #、*、【】、-- 等格式符号，保留画面构思/提示词等完整正文 */
export function cleanStoryboardSegmentPrompt(text: string): string {
    let cleaned = text.trim();
    if (!cleaned) return '';

    const prefixes = [
        /^Here is the prompt:?\s*/i,
        /^好的[，,]?这是提示词[：:]\s*/i,
        /^以下是提示词[：:]\s*/i,
        /^Prompt[：:]\s*/i,
    ];
    for (const prefix of prefixes) {
        cleaned = cleaned.replace(prefix, '');
    }

    cleaned = cleaned.replace(/```[\s\S]*?```/g, '');
    cleaned = cleaned.replace(/`([^`]+)`/g, '$1');
    cleaned = cleaned.replace(/^#{1,6}\s*/gm, '');
    cleaned = cleaned.replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1');
    cleaned = cleaned.replace(/\*{1,3}/g, '');
    cleaned = cleaned.replace(/[【】]/g, '');
    cleaned = cleaned.replace(/^\[([^\]]*)\]\s*$/gm, '$1');
    cleaned = cleaned.replace(/^-{2,}\s*$/gm, '');
    cleaned = cleaned.replace(/\?\?/g, '');
    cleaned = cleaned.replace(/\r\n/g, '\n');
    cleaned = cleaned.replace(/[ \t]+/g, ' ');
    cleaned = cleaned.replace(/ *\n */g, '\n');
    cleaned = cleaned.replace(/\n{3,}/g, '\n\n');
    cleaned = cleaned.trim();

    return cleaned || text.trim();
}

/** 将 LLM 返回的对象字段合并为单格完整文本（画面构思 + 提示词等） */
export function mergeStoryboardSegmentFields(shot: StoryboardChartShot): string {
    const title = String(shot.title || shot.name || shot.图名 || shot.shot_title || '').trim();
    let visualConcept = String(
        shot.画面构思 || shot.visual_concept || shot.composition || shot.构图 || shot.构图描述 || '',
    ).trim();
    const descriptionZh = String(shot.description_zh || shot.description || '').trim();
    let promptZh = String(
        shot.中文提示词 || shot.prompt_zh || shot.prompt || '',
    ).trim();
    const promptEn = String(
        shot.英文提示词 || shot.prompt_en || shot.description_en || '',
    ).trim();
    const fallback = String(shot.content || shot.text || '').trim();

    if (!visualConcept && descriptionZh && promptZh) {
        visualConcept = descriptionZh;
    } else if (!visualConcept && descriptionZh && !promptZh) {
        visualConcept = descriptionZh;
    } else if (!promptZh && descriptionZh && visualConcept && descriptionZh !== visualConcept) {
        promptZh = descriptionZh;
    } else if (!visualConcept && !promptZh && descriptionZh) {
        promptZh = descriptionZh;
    }

    const lines: string[] = [];
    if (title) lines.push(title);
    if (visualConcept) {
        lines.push(visualConcept.startsWith('画面构思') ? visualConcept : `画面构思：${visualConcept}`);
    }
    if (promptZh && promptZh !== visualConcept) {
        lines.push(promptZh.startsWith('中文提示词') ? promptZh : `中文提示词：${promptZh}`);
    }
    if (promptEn) {
        lines.push(promptEn.startsWith('英文提示词') ? promptEn : `英文提示词：${promptEn}`);
    }
    if (lines.length === 0 && fallback) {
        lines.push(fallback);
    }

    return cleanStoryboardSegmentPrompt(lines.join('\n'));
}

/** 尝试从文本中解析分镜图表 JSON 或提示词字符串数组 */
export function tryParseStoryboardChartInput(text: string): StoryboardChartParseResult | null {
    const trimmed = text.trim();
    if (!trimmed) return null;

    const stripped = trimmed.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
    const candidates = [stripped];
    const objectMatch = stripped.match(/\{[\s\S]*\}/);
    if (objectMatch) candidates.push(objectMatch[0]);
    const arrayMatch = stripped.match(/\[[\s\S]*\]/);
    if (arrayMatch) candidates.push(arrayMatch[0]);

    for (const candidate of candidates) {
        try {
            const parsed = JSON.parse(candidate) as unknown;
            if (Array.isArray(parsed)) {
                const prompts = parsed
                    .map((item) => {
                        if (typeof item === 'string') return cleanStoryboardSegmentPrompt(item);
                        if (item && typeof item === 'object') {
                            return mergeStoryboardSegmentFields(item as StoryboardChartShot);
                        }
                        return '';
                    })
                    .filter(Boolean);
                if (prompts.length > 0) {
                    return { kind: 'prompt_array', prompts };
                }
            }
            if (parsed && typeof parsed === 'object') {
                const data = parsed as StoryboardChartJson;
                if (Array.isArray(data.shots) && data.shots.length > 0) {
                    return { kind: 'json', data };
                }
                const promptsField = (data as { prompts?: unknown }).prompts;
                if (Array.isArray(promptsField) && promptsField.length > 0) {
                    const prompts = promptsField
                        .map((p) => (typeof p === 'string' ? cleanStoryboardSegmentPrompt(p) : ''))
                        .filter(Boolean);
                    if (prompts.length > 0) {
                        return { kind: 'prompt_array', prompts };
                    }
                }
            }
        } catch {
            // try next candidate
        }
    }
    return null;
}

export function buildPlainTextSegmentSystemPrompt(totalCells: number): string {
    return `你是一个分镜图表分段助手。用户会提供中文或英文策划文档，通常按「图1」「图2」「Shot 1」等分块。每一块往往包含多段信息，例如：
- 图名/标题（如「图2：生活场景带入图」）
- 画面构思 / 构图描述 / Visual Concept
- 中文提示词 / Prompt
- 英文提示词（如有）

你的任务：
1. 按图1、图2…或 Shot 1、Shot 2…的阅读顺序，将每一张图/每一个分镜的【完整内容】分为一段
2. 每段必须合并该图块内的全部有用信息：画面构思 + 中文提示词 + 英文提示词等，严禁只提取提示词而丢掉画面构思
3. 去掉 Markdown 装饰符号（#、*、【】、行首 --、###、??），但保留「画面构思」「中文提示词」「英文提示词」等字段名
4. 可保留简短图名标题（如「图2：生活场景带入图」）作为该段第一行
5. 每段内部用换行分隔各子项，格式示例：
图2：生活场景带入图
画面构思：中景镜头，温馨的客厅场景...
中文提示词：Medium shot, warm living room scene... --ar 3:4
6. 若某块只有画面构思或只有提示词，也要完整保留；若无图号则按自然段落分段
7. 最多输出 ${totalCells} 段；不足则返回实际数量，超出则只保留前 ${totalCells} 段

你必须且仅返回一个 JSON 数组，每个元素是一个字符串（该图的完整合并文本，含画面构思与提示词）。不要返回 markdown 代码块或其他说明文字。`;
}

export function parsePlainTextSegmentResponse(content: string): string[] {
    const trimmed = content.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
    const arrayMatch = trimmed.match(/\[[\s\S]*\]/);
    if (!arrayMatch) {
        throw new Error('模型未返回有效的 JSON 数组');
    }
    const parsed = JSON.parse(arrayMatch[0]) as unknown;
    if (!Array.isArray(parsed)) {
        throw new Error('模型返回格式无效，需要 JSON 数组');
    }
    const prompts = parsed
        .map((item) => {
            if (typeof item === 'string') return cleanStoryboardSegmentPrompt(item);
            if (item && typeof item === 'object') {
                return mergeStoryboardSegmentFields(item as StoryboardChartShot);
            }
            return '';
        })
        .filter(Boolean);
    if (prompts.length === 0) {
        throw new Error('未能从文本中分段出有效提示词');
    }
    return prompts;
}

function resolveGridLayout(params: {
    parsed?: StoryboardChartJson;
    promptCount?: number;
    currentRows: number;
    currentCols: number;
    totalShots?: number;
    gridMode?: StoryboardChartGridMode;
}): { total: number; rows: number; cols: number } {
    const { parsed, promptCount, currentRows, currentCols, totalShots, gridMode } = params;
    const isGridMode = gridMode === 'grid' || totalShots != null;

    if (isGridMode) {
        const shotsLen = parsed?.shots?.length ?? promptCount ?? 0;
        const total = Math.max(
            1,
            Math.min(
                STORYBOARD_CHART_MAX_TOTAL_GRID,
                totalShots ?? parsed?.total_shots ?? (shotsLen || currentRows * currentCols),
            ),
        );
        return { total, rows: Math.ceil(total / 3), cols: 3 };
    }

    let rows = currentRows;
    let cols = currentCols;
    const layoutSpec = parsed?.layout_specification;
    if (layoutSpec && /^\d+x\d+$/i.test(layoutSpec)) {
        const [r, c] = layoutSpec.split('x').map(Number);
        if (r >= 1 && r <= STORYBOARD_CHART_MAX_GRID && c >= 1 && c <= STORYBOARD_CHART_MAX_GRID) {
            rows = r;
            cols = c;
        }
    }
    return { total: rows * cols, rows, cols };
}

function formatJsonShotCellPrompt(shot: StoryboardChartShot, index: number): string {
    const merged = mergeStoryboardSegmentFields(shot);
    if (merged) return merged;

    const rawPrompt = String(
        shot.prompt || shot.description_zh || shot.description_en || shot.description || '',
    ).trim();
    return JSON.stringify(
        {
            shot_number: shot.shot_number ?? index + 1,
            shot_size: shot.shot_size || '',
            description_zh: shot.description_zh || '',
            description_en: shot.description_en || '',
            prompt: rawPrompt,
        },
        null,
        2,
    );
}

/** 将 JSON shots 或纯文本分段写入宫格 cells，并返回节点 settings 更新字段 */
export function buildStoryboardChartCellsUpdate(params: {
    existingCells: StoryboardChartCell[];
    parsed?: StoryboardChartJson;
    plainPrompts?: string[];
    currentRows: number;
    currentCols: number;
    totalShots?: number;
    gridMode?: StoryboardChartGridMode;
    jsonDataOverride?: string;
}): Record<string, unknown> {
    const {
        existingCells,
        parsed,
        plainPrompts,
        currentRows,
        currentCols,
        totalShots,
        gridMode,
        jsonDataOverride,
    } = params;

    const shots = parsed?.shots ?? [];
    const isPlainMode = Boolean(plainPrompts?.length);
    const { total, rows, cols } = resolveGridLayout({
        parsed,
        promptCount: plainPrompts?.length ?? shots.length,
        currentRows,
        currentCols,
        totalShots,
        gridMode,
    });

    const newCells: StoryboardChartCell[] = [];
    for (let i = 0; i < total; i++) {
        const prev = existingCells[i] || { id: `c-${i}`, prompt: '' };
        let promptText = '';

        if (isPlainMode) {
            const segment = plainPrompts?.[i];
            promptText = segment ? cleanStoryboardSegmentPrompt(segment) : '';
        } else {
            const shot = shots[i];
            if (shot) {
                promptText = formatJsonShotCellPrompt(shot, i);
            }
        }

        newCells.push({
            id: prev.id || `c-${i}`,
            prompt: promptText,
            refs: prev.refs,
            linkNodeId: prev.linkNodeId,
        });
    }

    let jsonDataStr = jsonDataOverride ?? '';
    if (!jsonDataStr) {
        if (isPlainMode && plainPrompts) {
            jsonDataStr = JSON.stringify(
                {
                    source_type: 'plain_text',
                    total_prompts: plainPrompts.length,
                    prompts: plainPrompts.map(cleanStoryboardSegmentPrompt),
                },
                null,
                2,
            );
        } else if (parsed) {
            jsonDataStr = JSON.stringify(parsed, null, 2);
        }
    }

    const updatePayload: Record<string, unknown> = {
        cells: newCells,
        jsonData: jsonDataStr,
        rows,
        cols,
    };

    const isGridMode = gridMode === 'grid' || totalShots != null;
    if (isGridMode) {
        updatePayload.totalGrids = total;
        updatePayload.gridMode = 'grid';
    }

    return updatePayload;
}
