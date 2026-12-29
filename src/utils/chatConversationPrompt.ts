import { SKILL_CREATOR_SYSTEM_PROMPT } from '../config/skillCreatorPrompt';
import { buildProjectMemoryPromptParts } from '../stores/projectMemoryStore';
import { joinPromptBlocks } from './chatPromptPrefix';

export const DEFAULT_CHAT_SYSTEM_PROMPT =
    '你是一名多模态AI助手，需要结合整个对话的上下文进行连续回答。';

export type ChatConversationPromptInput = {
    projectId?: string | null;
    sessionId?: string | null;
    query?: string;
    basePrompt?: string;
};

export type ChatConversationPromptLayers = {
    stable: string;
    related: string;
};

function assembleConversationPromptLayers(
    stableLead: string,
    input: ChatConversationPromptInput,
): ChatConversationPromptLayers {
    const parts = buildProjectMemoryPromptParts(
        {
            projectId: input.projectId,
            sessionId: input.sessionId,
            query: input.query,
            limit: 8,
        },
        { includeUsageTool: false },
    );
    return {
        stable: joinPromptBlocks([stableLead, parts.standing], '\n\n'),
        related: parts.related,
    };
}

/** 普通 Chat：人设 + 站立个人记忆在前，按问题取回的个人记忆在后。 */
export function buildChatConversationPromptLayers(input: ChatConversationPromptInput): ChatConversationPromptLayers {
    return assembleConversationPromptLayers(
        input.basePrompt || DEFAULT_CHAT_SYSTEM_PROMPT,
        input,
    );
}

export function buildChatConversationSystemPrompt(input: ChatConversationPromptInput): string {
    const layers = buildChatConversationPromptLayers(input);
    return joinPromptBlocks([layers.stable, layers.related], '\n\n');
}

/** Skill 制作模式：Skill 说明书在前，按问题取回的记忆在后。 */
export function buildSkillConversationPromptLayers(input: ChatConversationPromptInput): ChatConversationPromptLayers {
    return assembleConversationPromptLayers(SKILL_CREATOR_SYSTEM_PROMPT, input);
}

export function buildSkillConversationSystemPrompt(input: ChatConversationPromptInput): string {
    const layers = buildSkillConversationPromptLayers(input);
    return joinPromptBlocks([layers.stable, layers.related], '\n\n');
}
