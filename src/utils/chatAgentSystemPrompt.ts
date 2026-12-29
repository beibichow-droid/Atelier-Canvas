import { joinPromptLayers, type PromptBlock } from './chatPromptPrefix';

export type CanvasChatAgentPromptLayers = {
    /** 跨轮尽量不变：人设、权限、工具说明、站立记忆、Skill 目录。 */
    stable: PromptBlock[];
    /** 本轮用户消息内稳定、跨轮会变：目标、规则、附件、项目文件。 */
    turn: PromptBlock[];
    /** 工具轮次会变：画布摘要、指代提示。 */
    round: PromptBlock[];
};

/**
 * Agent system 分层：把会变的画布快照和本轮目标放到后段，
 * 让人设/工具说明成为可复用前缀（网关若有隐式 KV cache 才能命中）。
 */
export function composeCanvasChatAgentSystemPrompt(layers: CanvasChatAgentPromptLayers): string {
    return joinPromptLayers(layers.stable, layers.turn, layers.round);
}
