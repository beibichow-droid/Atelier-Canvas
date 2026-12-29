import { expect, it, vi } from 'vitest';

vi.mock('../utils/codexChat', async original => ({
    ...await original<object>(),
    loadCodexChatCatalog: async () => ({ models: [{ model: 'gpt-6.1-sol', inputModalities: ['text', 'image'], defaultReasoningEffort: 'low' }] }),
    invokeCodexChat: vi.fn(async () => ({ text: '看到了两个画面', reasoning: '' })),
}));
vi.mock('./codexChat.service', async original => ({
    ...await original<object>(),
    videoInputs: vi.fn(async () => [{ type: 'text', text: '【1.0 秒】' }, { type: 'image', url: 'data:image/jpeg;base64,AA==' }]),
}));

import { invokeCodexChat } from '../utils/codexChat';
import { videoInputs } from './codexChat.service';
import { completeCodexAgentTurn } from './codexAgentCompletion';

it('sends an Agent video reference through the shared frame converter', async () => {
    await completeCodexAgentTurn({ modelName: 'codex-chat:gpt-6.1-sol', tools: [], messages: [
        { role: 'user', content: [{ type: 'text', text: '分析视频' }, { type: 'video_url', video_url: { url: 'blob:clip' } }] },
    ] });
    expect(videoInputs).toHaveBeenCalledWith(expect.objectContaining({ isVideo: true, url: 'blob:clip' }), expect.any(Number), undefined);
    expect(invokeCodexChat).toHaveBeenCalledWith(expect.objectContaining({ input: expect.arrayContaining([
        { type: 'text', text: '【1.0 秒】' }, { type: 'image', url: 'data:image/jpeg;base64,AA==' },
    ]) }), expect.any(Function), undefined);
});
