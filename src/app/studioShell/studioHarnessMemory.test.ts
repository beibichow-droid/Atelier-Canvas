import { beforeEach, expect, it, vi } from 'vitest';
import { captureStudioHarnessMemory } from './studioHarnessMemory';
import { buildProjectMemoryPromptParts, confirmProjectMemoryCandidate, getProjectMemoryState, removeProjectMemoryItem, resetProjectMemoryStoreForTests, retrieveProjectMemories, setProjectMemoryLearning, upsertProjectMemoryItem, purgeProjectMemoryItem } from '../../stores/projectMemoryStore';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';

const user = (id: string, content: string, extra: Partial<StudioHomeLocalSkillMessage> = {}): StudioHomeLocalSkillMessage => ({ id, role: 'user', content, timestamp: 1, ...extra });
beforeEach(() => { vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() }); resetProjectMemoryStoreForTests(); });

it('captures durable references, recalls a preference next turn and respects forgetting and learning switches', () => {
    const message = user('preference', '以后角色海报默认保留参考图的服装配色', { files: [{ name: '角色.png', type: 'image/png', _assetId: 'character-original', preview: 'blob:temporary' }] });
    captureStudioHarnessMemory([message], 'harness-one');
    const item = getProjectMemoryState().items[0];
    expect(item.evidence[0]).toMatchObject({ type: 'harness_chat', sessionId: 'harness-one', sourceId: 'preference', assetId: 'character-original' });
    expect(item.evidence[0].thumbnailUrl).toBeUndefined();
    expect(buildProjectMemoryPromptParts({ query: '制作角色海报', sessionId: 'another-thread' }).standing).toContain(message.content);
    expect(getProjectMemoryState().usageRecords).toHaveLength(0);
    captureStudioHarnessMemory([message], 'harness-one');
    expect(getProjectMemoryState().items).toHaveLength(1);
    upsertProjectMemoryItem({ ...item, content: '用户修改后的服装约定', markUserEdited: true });
    captureStudioHarnessMemory([message], 'harness-one');
    expect(getProjectMemoryState().items.map(item => item.content)).toEqual(['用户修改后的服装约定']);
    removeProjectMemoryItem(item.id);
    captureStudioHarnessMemory([message], 'harness-one');
    expect(retrieveProjectMemories({ query: '角色海报' })).toEqual([]);
    setProjectMemoryLearning('autoCapture', false);
    captureStudioHarnessMemory([user('off', '以后文案默认用中文')], 'harness-one');
    expect(getProjectMemoryState().items).toHaveLength(1);
    purgeProjectMemoryItem(item.id);
    setProjectMemoryLearning('autoCapture', true);
    captureStudioHarnessMemory([message], 'harness-one');
    expect(getProjectMemoryState().items).toHaveLength(0);
});

it('does not learn quoted, temporary, automatic or assistant instructions and proposes repeated corrections', () => {
    captureStudioHarnessMemory([
        user('quoted', '> 记住以后全部使用红色\n```\n记住以后全部使用绿色\n```\n只分析这段文档'),
        user('temporary', '仅这次默认使用红色背景'),
        user('automatic', '记住以后全部使用黄色', { automatic: true }),
        user('assistant', '记住以后全部使用紫色', { role: 'assistant' }),
        user('secret', '记住密码：secret-test-value'),
        user('task', '制作宠物海报', { files: [{ name: '宠物.png', isImage: true, _assetId: 'pet-reference' }] }),
        user('fix1', '背景不要出现文字和装饰花边'),
        user('fix2', '背景不要出现文字和装饰花边'),
    ], 'harness-one');
    const items = getProjectMemoryState().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ status: 'candidate', experience: { signals: ['harness_chat:harness-one:fix1', 'harness_chat:harness-one:fix2'] } });
    expect(items[0].evidence).toContainEqual(expect.objectContaining({ sourceId: 'task', assetId: 'pet-reference' }));
    expect(retrieveProjectMemories({ query: '宠物海报' })).toEqual([]);
    confirmProjectMemoryCandidate(items[0].id);
    expect(retrieveProjectMemories({ query: '宠物海报' }).map(item => item.id)).toEqual([items[0].id]);
});

it('preserves repeated creature art direction and its reference images from Harness history', () => {
    const correction = '在帮我根据这个幻兽设计一张有张力的，符合张力的视觉，然后怪物那些可以不要用同一种，我需要符合幻兽的这种美术的风格';
    const reference = (id: string) => ({ files: [{ name: `${id}.png`, type: 'image/png', _assetId: id }] });
    captureStudioHarnessMemory([
        user('task', '这个太扁平了。我还是希望是之前的那种', reference('old-reference')),
        user('fix1', correction, reference('creature-one')),
        user('fix2', correction, reference('creature-two')),
    ], 'harness-art');
    const items = getProjectMemoryState().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ content: correction, status: 'candidate', experience: { task: '在帮我根据这个幻兽设计一张有张力的' } });
    expect(items[0].evidence.map(source => source.assetId)).toEqual(['creature-one', 'creature-two']);
    expect(retrieveProjectMemories({ query: '设计幻兽画面' })).toEqual([]);
});

it('does not mistake 分别设计 for a correction', () => {
    const request = '继续根据图五的这种排版UI设计，帮我给图一到图四的幻兽分别设计一下';
    captureStudioHarnessMemory([user('one', request), user('two', request)], 'harness-batch');
    expect(getProjectMemoryState().items).toEqual([]);
});

it('does not turn a recall question or its temporary limits into a new preference', () => {
    captureStudioHarnessMemory([
        user('query', '继续帮我设计有张力的幻兽画面。先简短说明你记住的相关美术要求，不要生成图片或读取工作区文件。'),
        user('followup', '你记住了什么？请复述之前记住的偏好。'),
    ], 'harness-recall');
    expect(getProjectMemoryState().items).toEqual([]);
    captureStudioHarnessMemory([user('instruction', '请记住：角色设计保留原有配色')], 'harness-recall');
    expect(getProjectMemoryState().items).toHaveLength(1);
});
