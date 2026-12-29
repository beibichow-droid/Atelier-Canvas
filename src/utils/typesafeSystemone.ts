import { isJevChatModel } from '../features/apiAccess/providerModelGroup';

type ChatLikeMessage = {
    role?: string;
    type?: string;
    content?: unknown;
};

/** SoonStudio 上的 TypeSafe 适配器只接受这个路径，不接受 /v1/chat/completions。 */
export function resolveTypesafeSystemoneUrl(chatUrl: string): string {
    const parsed = new URL(chatUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === 'api.typesafe.ai' || host.endsWith('.typesafe.ai')) {
        parsed.pathname = '/v1/systemone';
        return parsed.toString();
    }
    const stripped = parsed.pathname
        .replace(/\/(?:v1\/)?(?:chat\/completions|responses)\/?$/i, '')
        .replace(/\/+$/, '');
    const prefix = /\/typesafe$/i.test(stripped) ? stripped : `${stripped}/typesafe`;
    parsed.pathname = `${prefix}/v1/systemone`;
    return parsed.toString();
}

function textOf(content: unknown): string {
    if (typeof content === 'string') return content.trim();
    if (!Array.isArray(content)) return '';
    return content
        .map((part) => {
            if (typeof part === 'string') return part;
            if (!part || typeof part !== 'object') return '';
            const row = part as { text?: unknown; content?: unknown };
            if (typeof row.text === 'string') return row.text;
            if (typeof row.content === 'string') return row.content;
            return '';
        })
        .filter(Boolean)
        .join('\n')
        .trim();
}

function readExplicitSystemone(text: string): { state: unknown; questions: Record<string, unknown> } | null {
    const trimmed = text.trim();
    if (!trimmed.startsWith('{')) return null;
    try {
        const parsed = JSON.parse(trimmed) as { state?: unknown; questions?: unknown };
        if (!parsed || typeof parsed !== 'object' || !parsed.questions || typeof parsed.questions !== 'object' || Array.isArray(parsed.questions)) {
            return null;
        }
        if (!('state' in parsed)) return null;
        return { state: parsed.state, questions: parsed.questions as Record<string, unknown> };
    } catch {
        return null;
    }
}

export function buildTypesafeSystemoneBody(model: string, messages: ChatLikeMessage[]): Record<string, unknown> {
    const rows = messages.filter((message) => message && (message.role || message.type === 'message'));
    const lastUser = [...rows].reverse().find((message) => (message.role || 'user') === 'user');
    const instruction = textOf(lastUser?.content);
    const explicit = readExplicitSystemone(instruction);
    if (explicit) return { model, state: explicit.state, questions: explicit.questions };

    const state = rows
        .map((message) => {
            const text = textOf(message.content);
            if (!text) return '';
            const role = message.role || 'user';
            return role === 'user' && message === lastUser ? '' : `${role}: ${text}`;
        })
        .filter(Boolean)
        .join('\n\n');

    return {
        model,
        state: state || instruction || ' ',
        questions: {
            decision: {
                type: 'noul',
                instructions: instruction || '根据 state 判断该陈述是否成立。',
            },
        },
    };
}

function percent(value: number): string {
    return `${Math.round(value * 1000) / 10}%`;
}

function formatAnswer(id: string, raw: unknown, only: boolean): string {
    if (!raw || typeof raw !== 'object') {
        const text = String(raw ?? '');
        return only ? text : `${id}：${text}`;
    }
    const answer = raw as Record<string, unknown>;
    const noul = typeof answer.noul === 'number'
        ? answer.noul
        : typeof answer.probability === 'number'
            ? answer.probability
            : undefined;
    if (noul != null) {
        const line = `${noul >= 0.5 ? '是' : '否'}（${percent(noul)}）`;
        return only ? line : `${id}：${line}`;
    }
    if (typeof answer.choice === 'string') {
        const confidence = typeof answer.confidence === 'number' ? `（${percent(answer.confidence)}）` : '';
        return only ? `${answer.choice}${confidence}` : `${id}：${answer.choice}${confidence}`;
    }
    if (typeof answer.score === 'number') {
        const confidence = typeof answer.confidence === 'number' ? `（${percent(answer.confidence)}）` : '';
        return only ? `${answer.score}${confidence}` : `${id}：${answer.score}${confidence}`;
    }
    const dumped = JSON.stringify(answer);
    return only ? dumped : `${id}：${dumped}`;
}

export function formatTypesafeSystemoneResult(data: unknown): string {
    if (!data || typeof data !== 'object') return '';
    const row = data as Record<string, unknown>;
    const answers = row.answers;
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return '';
    const entries = Object.entries(answers as Record<string, unknown>);
    if (!entries.length) return '';
    return entries.map(([id, value]) => formatAnswer(id, value, entries.length === 1)).join('\n');
}

export function systemoneResultToChatCompletion(data: unknown): Record<string, unknown> {
    return {
        choices: [{
            index: 0,
            message: { role: 'assistant', content: formatTypesafeSystemoneResult(data) },
            finish_reason: 'stop',
        }],
    };
}

/** 把 JEV 的 Chat Completions 请求改写成 TypeSafe systemone。其它模型返回 null。 */
export function rewriteJevChatRequest(url: string, init: RequestInit): { url: string; init: RequestInit } | null {
    if (!/\/(?:chat\/completions|responses)(?:\?|$)/i.test(url)) return null;
    if (/\/typesafe\/v1\/systemone(?:\?|$)/i.test(url)) return null;
    let body: Record<string, unknown>;
    try {
        body = JSON.parse(String(init.body || '')) as Record<string, unknown>;
    } catch {
        return null;
    }
    const model = typeof body.model === 'string' ? body.model : '';
    if (!isJevChatModel(model)) return null;
    const messages = Array.isArray(body.messages)
        ? body.messages as ChatLikeMessage[]
        : Array.isArray(body.input)
            ? body.input as ChatLikeMessage[]
            : [];
    return {
        url: resolveTypesafeSystemoneUrl(url),
        init: {
            ...init,
            body: JSON.stringify(buildTypesafeSystemoneBody(model, messages)),
        },
    };
}
