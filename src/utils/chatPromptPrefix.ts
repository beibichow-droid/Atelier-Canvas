/**
 * Chat / Agent / Local Skill 的 system prompt 分层。
 *
 * 第三方网关若对相同前缀做隐式 KV / prompt cache，前缀必须字节级稳定。
 * 人设、工具说明、钉住的 SKILL、站立个人记忆放前面；
 * 本轮目标、按问题取回的记忆、画布快照放后面。
 * 回读历史仍走 messages，不放进这段前缀。
 */

export type PromptBlock = string | false | null | undefined;

export function joinPromptBlocks(blocks: PromptBlock[], separator = '\n'): string {
    return blocks.filter((block): block is string => typeof block === 'string' && block !== '').join(separator);
}

/** 稳定前缀在前，本轮/本轮次会变的内容在后。 */
export function joinPromptLayers(
    stable: PromptBlock[],
    turn: PromptBlock[] = [],
    round: PromptBlock[] = [],
    separator = '\n',
): string {
    return joinPromptBlocks([...stable, ...turn, ...round], separator);
}
