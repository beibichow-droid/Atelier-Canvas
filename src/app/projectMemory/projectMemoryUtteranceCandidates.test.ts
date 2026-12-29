import { expect, it } from 'vitest';
import { extractProjectMemoryUtteranceCandidates } from './projectMemoryUtteranceCandidates';
import type { ChatMessage } from '../../types';

function user(id: string, content: string, files: ChatMessage['files'] = []): ChatMessage {
    return { id, role: 'user', content, files };
}

it('extracts standing-instruction sentences and keeps @N image evidence identity', () => {
    const candidates = extractProjectMemoryUtteranceCandidates([
        user('m1', '随便聊聊天气'),
        user('m2', '记住以后海报都用珊瑚橙。必须保留蓝色围巾。必须保留@2 的构图。', [
            { name: 'a.png', type: 'image/png', isImage: true, url: 'https://test/a' },
            { name: 'b.png', type: 'image/png', isImage: true, url: 'https://test/b' },
        ]),
    ], 'chat-1');
    expect(candidates.map((item) => item.content)).toEqual([
        '记住以后海报都用珊瑚橙',
        '必须保留蓝色围巾',
        '必须保留@2 的构图',
    ]);
    expect(candidates[0].evidence.id).toBe('evidence-chat-m2-1');
    expect(candidates[2].evidence).toMatchObject({
        id: 'evidence-chat-m2-2',
        sessionId: 'chat-1',
        label: 'b',
        thumbnailUrl: 'https://test/b',
    });
});

it('ignores short, long, assistant, and non-standing sentences', () => {
    const candidates = extractProjectMemoryUtteranceCandidates([
        { id: 'a', role: 'assistant', content: '记住以后都用红色' },
        user('u1', '记住'),
        user('u2', `记住以后必须${'x'.repeat(240)}`),
        user('u3', '今天出一张图'),
    ]);
    expect(candidates).toEqual([]);
});
