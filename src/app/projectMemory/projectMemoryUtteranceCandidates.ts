import type { ChatMessage } from '../../types';
import type { ProjectMemoryEvidence } from '../../stores/projectMemoryStore';
import { projectMemoryChatEvidence, type MemoryChatSource } from '../../utils/projectMemoryChatEvidence';

export const PROJECT_MEMORY_UTTERANCE_PATTERN =
    /记住(?!的|了|过|什么|哪些|啥|吗)|以后|长期|始终|不要再|必须保留|必须避免|我的偏好|我(?:更|比较|一直)?(?:喜欢|偏好|习惯)|默认(?:都|用|使用|采用|保留|输出|生成|保持|选择|不要|不|中文)|固定(?:使用|为)/;

export type ProjectMemoryUtteranceCandidate = {
    content: string;
    evidence: ProjectMemoryEvidence;
    sources: ProjectMemoryEvidence[];
};

/** Pull standing-instruction sentences from recent user chat. Does not write the store. */
export function extractProjectMemoryUtteranceCandidates(
    messages: ChatMessage[],
    sessionId?: string,
    sourceType: MemoryChatSource = 'chat',
): ProjectMemoryUtteranceCandidate[] {
    const result: ProjectMemoryUtteranceCandidate[] = [];
    const recent = messages.filter((message) => message.role === 'user').slice(-8);
    for (const message of recent) {
        const candidates = String(message.content || '')
            .replace(/```[\s\S]*?```/g, '')
            .split('\n').filter(line => !/^\s*>/.test(line)).join('\n')
            .split(/[。！？!?\n]+/)
            .map((part) => part.trim())
            .filter((part) => part.length >= 6 && part.length <= 240)
            .filter((part) => PROJECT_MEMORY_UTTERANCE_PATTERN.test(part))
            .filter(part => !/这次|本次|暂时|临时|先这样|比如|例如|假如|如果|[“”「」"]|不要记住|不用记住|忘记|(?:api[_ -]?key|password|密码|密钥)\s*[:：=]|\bsk-[\w-]{12,}/i.test(part));
        for (const content of candidates.slice(0, 4)) {
            const sources = projectMemoryChatEvidence(message, sessionId, sourceType, content);
            result.push({
                content,
                evidence: sources[0], sources,
            });
        }
    }
    return result;
}
