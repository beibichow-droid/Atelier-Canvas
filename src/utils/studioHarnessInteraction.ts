export type HarnessPlanStep = { text: string; status: 'pending' | 'running' | 'done' };
export type HarnessQuestion = {
    id: string;
    question: string;
    header?: string;
    options: Array<{ label: string; description?: string }>;
    multiSelect: boolean;
};
export type HarnessAnswer = { id: string; selected: string[]; custom?: string };
export type HarnessQuestionRequest = { id: string; questions: HarnessQuestion[] };

export function normalizeHarnessPlan(input: unknown, todo = false): HarnessPlanStep[] {
    if (!Array.isArray(input) || input.length > 100) throw new Error('任务列表应为数组，最多 100 项');
    const seen = new Set<string>();
    return input.map(value => {
        const row = value && typeof value === 'object' ? value as Record<string, unknown> : {};
        if (todo && Object.keys(row).some(key => !['content', 'status'].includes(key))) throw new Error('任务条目仅接受 content 和 status');
        const text = String(todo ? row.content || '' : row.text || '').trim();
        const status = todo ? ({ pending: 'pending', in_progress: 'running', completed: 'done' } as Record<string, HarnessPlanStep['status']>)[String(row.status)] : row.status;
        if (!text || text.length > 1000 || !['pending', 'running', 'done'].includes(String(status))) throw new Error('任务缺少有效描述或状态');
        if (seen.has(text)) throw new Error(`任务描述重复：${text}`);
        seen.add(text);
        return { text, status: status as HarnessPlanStep['status'] };
    });
}

export function normalizeHarnessQuestions(value: unknown): HarnessQuestion[] {
    if (!Array.isArray(value) || !value.length || value.length > 3) throw new Error('每次提出 1 至 3 个问题');
    const ids = new Set<string>();
    return value.map(item => {
        const row = item && typeof item === 'object' ? item as Record<string, unknown> : {};
        const id = String(row.id || '').trim(), question = String(row.question || '').trim();
        if (!id || ids.has(id) || !question || question.length > 2000) throw new Error('问题需有唯一 id 和明确正文');
        ids.add(id);
        const options = (Array.isArray(row.options) ? row.options : []).map(item => {
            const option = item as Record<string, unknown>;
            const label = String(option?.label || '').trim();
            if (!label) throw new Error('选项缺少名称');
            return { label, description: option.description ? String(option.description).slice(0, 500) : undefined };
        });
        if (options.length > 8 || new Set(options.map(option => option.label)).size !== options.length) throw new Error('选项最多 8 个，名称不可重复');
        return { id, question, header: row.header ? String(row.header).slice(0, 30) : undefined, options, multiSelect: row.multi_select === true };
    });
}

export function validateHarnessAnswers(questions: HarnessQuestion[], answers: HarnessAnswer[]): HarnessAnswer[] {
    if (answers.length !== questions.length) throw new Error('请回答所有问题');
    return questions.map(question => {
        const answer = answers.find(item => item.id === question.id);
        const selected = [...new Set(answer?.selected || [])];
        const custom = answer?.custom?.trim();
        if ((!custom && !selected.length) || (!question.multiSelect && selected.length > 1) || selected.some(label => !question.options.some(option => option.label === label))) throw new Error(`请填写有效答案：${question.question}`);
        return { id: question.id, selected, ...(custom ? { custom: custom.slice(0, 4000) } : {}) };
    });
}
