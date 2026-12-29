import type { ApiConfig } from '../../config/api.types';
import type { Director3DPersistedState } from '../director3d/director3dPersistence';
import { streamDirectorChat, type DirectorChatMessage } from '../director3d/directorChatTransport';
import { applyPrevisAgentReply, buildPrevisSceneContext, PREVIS_SYSTEM_PROMPT, type PrevisAgentResult } from './previsAgentProtocol';

export type PrevisChatTurn = { role: 'user' | 'assistant'; content: string };
export type PrevisAgentProgress = { stage: 'connecting' | 'thinking' | 'generating' | 'applying'; receivedChars?: number; reasoning?: string };

/** 只带最近几轮文字，场景状态每次重新注入，避免旧快照误导模型。 */
const HISTORY_TURNS = 8;

export function buildPrevisMessages(history: PrevisChatTurn[], prompt: string, scene: Director3DPersistedState): DirectorChatMessage[] {
    const recent = history.filter(turn => turn.content.trim()).slice(-HISTORY_TURNS);
    return [
        { role: 'system', content: PREVIS_SYSTEM_PROMPT },
        ...recent.map(turn => ({ role: turn.role, content: turn.content.slice(0, 2000) })),
        { role: 'user', content: `${prompt.trim()}\n\n<editor_state>${buildPrevisSceneContext(scene)}</editor_state>` },
    ];
}

/** 发送一轮对话并把回复整批校验成新场景；调用方决定是否落盘。 */
export async function requestPrevisAgentTurn(options: {
    config: ApiConfig;
    globalApiKey: string;
    platformGroup?: string;
    history: PrevisChatTurn[];
    prompt: string;
    scene: Director3DPersistedState;
    signal: AbortSignal;
    onProgress?: (progress: PrevisAgentProgress) => void;
}): Promise<PrevisAgentResult & { content: string }> {
    const { signal } = options;
    const report = (progress: PrevisAgentProgress) => { if (!signal.aborted) options.onProgress?.(progress); };
    report({ stage: 'connecting' });
    const { content, truncated } = await streamDirectorChat(options.config, buildPrevisMessages(options.history, options.prompt, options.scene),
        options.globalApiKey, signal, {
            platformGroup: options.platformGroup, temperature: 0.3,
            onContent: text => report({ stage: 'generating', receivedChars: text.length }),
            onReasoning: reasoning => report({ stage: 'thinking', ...(reasoning ? { reasoning } : {}) }),
        });
    signal.throwIfAborted();
    if (truncated) throw new Error('回复被截断，请把要求拆成几步再试');
    report({ stage: 'applying' });
    return { ...applyPrevisAgentReply(content, options.scene), content };
}
