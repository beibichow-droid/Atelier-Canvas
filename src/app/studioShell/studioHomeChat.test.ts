import { describe, expect, it } from 'vitest';
import { CODEX_CHAT_PREFIX } from '../../utils/codexChat';
import { filterModelsBySelectedChatChannel } from '../../utils/genModelChannel';
import { apiConfigManager } from '../../config/api.manager';
import { resetProjectMemoryStoreForTests, upsertProjectMemoryItem } from '../../stores/projectMemoryStore';
import { listStudioHomeChatModels } from './studioHomeChat';
import {
    STUDIO_HOME_CHAT_LS_KEY,
    STUDIO_HOME_CHAT_MODEL_LS_KEY,
    STUDIO_HOME_CHAT_SYSTEM,
    STUDIO_HOME_REASONING_LS_KEY,
    STUDIO_HOME_PLATFORM_GROUP_LS_KEY,
    buildStudioHomeApiMessages,
    buildStudioHomeChatSystemContent,
    persistableMessages,
    persistablePreview,
    usesCanvasChatStorage,
} from './studioHomeChatMessages';
import { STUDIO_HOME_LOCAL_SKILL_LS_KEY, persistableLocalSkillMessages } from './studioHomeLocalSkillMessages';
import { STUDIO_HOME_THREADS_LS_KEY, localSkillThreadId } from './studioHomeThreads';

describe('studioHomeChatMessages', () => {
    it('keeps home chat off the canvas session storage keys', () => {
        expect(usesCanvasChatStorage(STUDIO_HOME_CHAT_LS_KEY)).toBe(false);
        expect(usesCanvasChatStorage(STUDIO_HOME_CHAT_MODEL_LS_KEY)).toBe(false);
        expect(usesCanvasChatStorage('qiaodoumayi_chat_sessions')).toBe(true);
        expect(usesCanvasChatStorage(STUDIO_HOME_LOCAL_SKILL_LS_KEY)).toBe(false);
        expect(usesCanvasChatStorage(STUDIO_HOME_THREADS_LS_KEY)).toBe(false);
        expect(usesCanvasChatStorage(STUDIO_HOME_REASONING_LS_KEY)).toBe(false);
        expect(usesCanvasChatStorage(STUDIO_HOME_PLATFORM_GROUP_LS_KEY)).toBe(false);
        expect(localSkillThreadId('E:/work/demo')).toBe(localSkillThreadId('e:/work/demo/'));
    });

    it('drops blob previews so home attachments are not treated as canvas chat media', () => {
        expect(persistablePreview('blob:http://localhost/1')).toBeUndefined();
        expect(persistablePreview('https://cdn.example/a.png')).toBe('https://cdn.example/a.png');
        expect(persistableMessages([
            {
                id: 'u1',
                role: 'user',
                content: '看这张',
                files: [{ name: 'a.png', preview: 'blob:http://localhost/1', isImage: true }],
                timestamp: 1,
            },
        ])[0].files).toEqual([{ name: 'a.png', isImage: true, isVideo: undefined, preview: undefined }]);
    });

    it('builds a standalone Chat payload that does not mention the canvas', () => {
        const messages = buildStudioHomeApiMessages({
            history: [
                { id: 'u1', role: 'user', content: '你好', timestamp: 1 },
                { id: 'a1', role: 'assistant', content: '在', timestamp: 2 },
            ],
            text: '继续',
            extraText: '【附件 note.md】\n大纲',
            imageUrls: ['https://example.com/ref.png'],
        });
        expect(messages[0]).toEqual({
            role: 'system',
            content: STUDIO_HOME_CHAT_SYSTEM,
        });
        expect(STUDIO_HOME_CHAT_SYSTEM).toContain('不要假设当前有画布');
        expect(messages[1]).toEqual({ role: 'user', content: '你好' });
        expect(messages[2]).toEqual({ role: 'assistant', content: '在' });
        expect(messages[3]).toEqual({
            role: 'user',
            content: [
                { type: 'text', text: '继续\n\n【附件 note.md】\n大纲' },
                { type: 'image_url', image_url: { url: 'https://example.com/ref.png' } },
            ],
        });
    });

    it('sends a video the same way canvas chat does, as a media part', () => {
        const messages = buildStudioHomeApiMessages({
            history: [],
            text: '看这段',
            mediaParts: [{ type: 'image_url', image_url: { url: 'https://cdn.example/videos/a.mp4' } }],
        });
        expect(messages[1]).toEqual({
            role: 'user',
            content: [
                { type: 'text', text: '看这段' },
                { type: 'image_url', image_url: { url: 'https://cdn.example/videos/a.mp4' } },
            ],
        });
    });

    it('keeps canvas personal memory out of the homepage model context', () => {
        resetProjectMemoryStoreForTests();
        upsertProjectMemoryItem({
            scope: 'personal',
            category: 'user',
            content: '你需要喊我主人',
        });
        const system = buildStudioHomeChatSystemContent('你应该喊我什么？');
        expect(system.startsWith(STUDIO_HOME_CHAT_SYSTEM)).toBe(true);
        expect(system).not.toContain('【个人身份与长期偏好｜必须遵守】');
        expect(system).not.toContain('你需要喊我主人');
        expect(system).not.toContain('report_memory_usage');
        const messages = buildStudioHomeApiMessages({
            history: [],
            text: '你应该喊我什么？',
            systemContent: system,
        });
        expect(messages[0]?.content).not.toContain('你需要喊我主人');
        resetProjectMemoryStoreForTests();
    });

    it('reads back only the selected history window', () => {
        const history = [0, 1, 2, 3].map((index) => ({
            id: `m${index}`,
            role: index % 2 === 0 ? 'user' as const : 'assistant' as const,
            content: `第${index}条`,
            timestamp: index,
        }));
        const messages = buildStudioHomeApiMessages({ history, text: '现在', historyLimit: 3 });
        expect(messages.slice(1).map((message) => message.content)).toEqual(['第1条', '第2条', '第3条', '现在']);
    });

    it('keeps local-skill extras without mixing into canvas session payloads', () => {
        const [persisted] = persistableLocalSkillMessages([
            {
                id: 'a1',
                role: 'assistant',
                content: '改好了',
                timestamp: 1,
                statusDetail: '',
                localSkillEdits: [{
                    undoId: 'u1',
                    path: 'E:/demo/a.ts',
                    relPath: 'a.ts',
                    created: false,
                    added: 2,
                    removed: 1,
                    preview: '+ok',
                }],
                toolSteps: [{ id: 't1', tool: 'read_file', summary: '读取 a.ts', ok: true, status: 'done' }],
            },
        ]);
        expect(persisted.localSkillEdits?.[0].relPath).toBe('a.ts');
        expect(persisted.toolSteps?.[0].tool).toBe('read_file');
        expect(usesCanvasChatStorage(STUDIO_HOME_LOCAL_SKILL_LS_KEY)).toBe(false);
    });
});

describe('studioHomeChat models', () => {
    it('keeps the Bot picker aligned with the canvas shared gateway catalog', () => {
        const canvas = apiConfigManager.getConfigsByType('Chat').filter(model => model.enabled !== false);
        const bots = filterModelsBySelectedChatChannel(listStudioHomeChatModels(), 'platform');
        expect(bots).toEqual(filterModelsBySelectedChatChannel(canvas, 'platform'));
        expect(bots.map(model => model.id)).toEqual(expect.arrayContaining(['kimi-k3', 'kimi-k3.1-pro', 'deepseek-v4.1-flash']));
    });

    it('includes Codex models in the home picker channel', () => {
        expect(listStudioHomeChatModels().some((model) => model.id.startsWith(CODEX_CHAT_PREFIX))).toBe(true);
    });
});
