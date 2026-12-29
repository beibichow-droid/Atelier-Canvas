import { beforeEach, describe, expect, it } from 'vitest';
import { buildChatConversationPromptLayers, buildChatConversationSystemPrompt } from '../../utils/chatConversationPrompt';
import {
    buildProjectMemoryPrompt,
    buildProjectMemoryPromptParts,
    confirmProjectMemoryCandidate,
    getProjectMemoryState,
    getProjectMemoryGraphPositions,
    getProjectMemoryGraphView,
    governProjectMemoryLifecycle,
    recordProjectMemoryUsage,
    removeProjectMemoryItem,
    removeProjectMemoryItems,
    subscribeProjectMemory,
    resetProjectMemoryStoreForTests,
    restoreProjectMemoryItem,
    purgeProjectMemoryItem,
    purgeProjectMemoryItems,
    mergeProjectMemoryStateSnapshots,
    retrieveProjectMemories,
    seedProjectMemoryFromAgent,
    setProjectMemoryEnabled,
    setProjectMemoryGraphPositions,
    setProjectMemoryGraphView,
    setProjectMemorySessionDisabled,
    upsertProjectMemoryCandidate,
    upsertProjectMemoryItem,
} from '../projectMemoryStore';

describe('projectMemoryStore', () => {
    beforeEach(() => resetProjectMemoryStoreForTests());

    it('deletes a batch atomically, excludes it from retrieval and restores original enabled state', () => {
        const a = upsertProjectMemoryItem({ scope: 'project', projectId: 'p', category: 'brand', content: '橙色海报' });
        const b = upsertProjectMemoryItem({ scope: 'project', projectId: 'p', category: 'rules', content: '不要水印', enabled: false });
        const c = upsertProjectMemoryItem({ scope: 'project', projectId: 'other', category: 'brand', content: '蓝色海报' });
        let commits = 0; const stop = subscribeProjectMemory(() => commits++);
        expect(removeProjectMemoryItems([a.id, a.id, b.id, 'missing'])).toBe(2);
        expect(commits).toBe(1);
        expect(removeProjectMemoryItems([a.id, b.id])).toBe(0);
        expect(commits).toBe(1);
        expect(getProjectMemoryState().items.find(item => item.id === c.id)).toBe(c);
        expect(retrieveProjectMemories({ projectId: 'p', query: '海报' })).toEqual([]);
        expect(restoreProjectMemoryItem(a.id)).toBe(true);
        expect(restoreProjectMemoryItem(b.id)).toBe(true);
        expect(getProjectMemoryState().items.find(item => item.id === b.id)?.enabled).toBe(false);
        stop();
    });

    it('purges a batch in one commit, preserving active memories and historical usage', () => {
        const a = upsertProjectMemoryItem({ scope: 'project', projectId: 'p', category: 'brand', content: '橙色海报' });
        const b = upsertProjectMemoryItem({ scope: 'project', projectId: 'p', category: 'rules', content: '不要水印' });
        const active = upsertProjectMemoryItem({ scope: 'project', projectId: 'p', category: 'brand', content: '保留角色' });
        recordProjectMemoryUsage({ items: [a, b], projectId: 'p', agent: 'canvas', runId: 'run' });
        removeProjectMemoryItems([a.id, b.id]);
        const usage = getProjectMemoryState().usageRecords;
        let commits = 0;
        const stop = subscribeProjectMemory(() => commits++);
        expect(purgeProjectMemoryItems([a.id, a.id, b.id, active.id, 'missing'])).toBe(2);
        expect(commits).toBe(1);
        expect(getProjectMemoryState().items).toEqual([active]);
        expect(getProjectMemoryState().usageRecords).toBe(usage);
        expect(restoreProjectMemoryItem(a.id)).toBe(false);
        expect(purgeProjectMemoryItems([a.id, active.id])).toBe(0);
        expect(commits).toBe(1);
        stop();
    });

    it('does not recreate deleted candidates when automatic sources refresh', () => {
        const input = { projectId: 'p', content: '不要水印', originKey: 'candidate:run:1' };
        const candidate = upsertProjectMemoryCandidate(input)!;
        removeProjectMemoryItems([candidate.id]);
        expect(upsertProjectMemoryCandidate(input)).toBeNull();
        expect(getProjectMemoryState().items).toHaveLength(1);
        restoreProjectMemoryItem(candidate.id);
        const state = getProjectMemoryState();
        expect(upsertProjectMemoryCandidate(input)?.id).toBe(candidate.id);
        expect(getProjectMemoryState()).toBe(state);
    });

    it('keeps purged template seeds and candidates deleted after reloading and automatic capture', () => {
        const evidence = [{ id: 'evidence-recipe-r1', type: 'recipe' as const, sourceId: 'r1', label: '角色海报模板' }];
        const seed = { projectId: 'p', evidence };
        const candidate = { projectId: 'p', category: 'progress' as const, originKey: 'candidate:recipe:r1', content: '项目已保存可复用生产模板角色海报', evidence };
        seedProjectMemoryFromAgent(seed);
        upsertProjectMemoryCandidate(candidate);
        const ids = getProjectMemoryState().items.map(item => item.id);
        removeProjectMemoryItems(ids);
        purgeProjectMemoryItems(ids);
        resetProjectMemoryStoreForTests(JSON.parse(JSON.stringify(getProjectMemoryState())));
        expect(seedProjectMemoryFromAgent(seed)).toBe(0);
        expect(upsertProjectMemoryCandidate(candidate)).toBeNull();
        expect(getProjectMemoryState().items).toHaveLength(0);
        expect(upsertProjectMemoryCandidate({ ...candidate, projectId: 'other' })).not.toBeNull();
        expect(upsertProjectMemoryCandidate({ ...candidate, originKey: 'candidate:recipe:new' })).not.toBeNull();
        expect(upsertProjectMemoryItem({ scope: 'project', projectId: 'p', category: 'progress', content: candidate.content })).not.toBeNull();
    });

    it('does not refill purged memories from stale SQLite or local recovery snapshots', () => {
        const candidate = upsertProjectMemoryCandidate({ projectId: 'p', content: '不要水印', originKey: 'candidate:recipe:r1' })!;
        const stale = getProjectMemoryState();
        removeProjectMemoryItem(candidate.id);
        purgeProjectMemoryItem(candidate.id);
        const current = getProjectMemoryState();
        for (const merged of [mergeProjectMemoryStateSnapshots(current, stale), mergeProjectMemoryStateSnapshots(stale, current)]) {
            expect(merged.items).toHaveLength(0);
            resetProjectMemoryStoreForTests(merged);
            expect(upsertProjectMemoryCandidate({ projectId: 'p', content: '不要水印', originKey: 'candidate:recipe:r1' })).toBeNull();
        }
    });

    it('keeps an automatic memory forgotten after its recycle-bin retention expires', () => {
        const input = { projectId: 'p', content: '不要水印' };
        const candidate = upsertProjectMemoryCandidate(input)!;
        removeProjectMemoryItem(candidate.id);
        const deadline = getProjectMemoryState().items[0].restoreUntil!;
        governProjectMemoryLifecycle(deadline + 1);
        resetProjectMemoryStoreForTests(JSON.parse(JSON.stringify(getProjectMemoryState())));
        expect(upsertProjectMemoryCandidate(input)).toBeNull();
        expect(getProjectMemoryState().items).toHaveLength(0);
    });

    it('removes references to purged memories from retained conflicting memories', () => {
        const first = upsertProjectMemoryCandidate({ projectId: 'p', content: '以后每次都要保留蓝色围巾' })!;
        confirmProjectMemoryCandidate(first.id);
        const opposite = upsertProjectMemoryCandidate({ projectId: 'p', content: '以后不要保留蓝色围巾' })!;
        confirmProjectMemoryCandidate(opposite.id);
        expect(getProjectMemoryState().items.find(item => item.id === first.id)?.supersededById).toBe(opposite.id);
        removeProjectMemoryItem(opposite.id);
        expect(purgeProjectMemoryItems([opposite.id])).toBe(1);
        const retained = getProjectMemoryState().items.find(item => item.id === first.id)!;
        expect(retained.supersededById).toBeUndefined();
        expect(retained.conflictWithIds ?? []).not.toContain(opposite.id);
    });

    it('injects only personal memories and never sends project-scope items', () => {
        upsertProjectMemoryItem({
            scope: 'project',
            projectId: 'project-a',
            category: 'brand',
            content: '主视觉统一使用珊瑚橙。',
        });
        upsertProjectMemoryItem({
            scope: 'project',
            projectId: 'project-b',
            category: 'brand',
            content: '另一个项目使用冷蓝色。',
        });
        upsertProjectMemoryItem({
            scope: 'personal',
            category: 'workflow',
            content: '生成前先给简短方案。',
        });

        const result = retrieveProjectMemories({ projectId: 'project-a', query: '主视觉方案', limit: 8 });
        expect(result.map((item) => item.content)).toEqual(['生成前先给简短方案。']);
        expect(buildProjectMemoryPrompt({ projectId: 'project-a', query: '主视觉方案' })).not.toContain('珊瑚橙');
    });

    it('always injects standing personal address preferences even when project memories fill the window', () => {
        for (let index = 0; index < 8; index += 1) {
            upsertProjectMemoryItem({
                scope: 'project',
                projectId: 'project-a',
                category: 'brand',
                content: `项目视觉锚点${index}：主色珊瑚橙。`,
            });
        }
        upsertProjectMemoryItem({
            scope: 'personal',
            category: 'user',
            content: '你需要喊我主人',
        });
        const result = retrieveProjectMemories({ projectId: 'project-a', query: '你应该喊我什么？', limit: 8 });
        expect(result.map((item) => item.content)).toContain('你需要喊我主人');
        const prompt = buildProjectMemoryPrompt({ projectId: 'project-a', query: '你应该喊我什么？', limit: 8 });
        expect(prompt).toContain('【个人身份与长期偏好｜必须遵守】');
        expect(prompt).toContain('你需要喊我主人');
        expect(prompt).toContain('不要再询问已经写明的内容');
        const chatPrompt = buildChatConversationSystemPrompt({ projectId: 'project-a', query: '你应该喊我什么？' });
        const layers = buildChatConversationPromptLayers({ projectId: 'project-a', query: '你应该喊我什么？' });
        expect(chatPrompt).toContain('多模态AI助手');
        expect(chatPrompt).toContain('你需要喊我主人');
        expect(layers.stable).toContain('多模态AI助手');
        expect(layers.stable).toContain('你需要喊我主人');
        expect(layers.stable).not.toContain('【相关个人记忆');
        expect(chatPrompt).not.toContain('report_memory_usage');
        const firstParts = buildProjectMemoryPromptParts(
            { projectId: 'project-a', query: '你应该喊我什么？', limit: 8 },
            { includeUsageTool: false },
        );
        const secondParts = buildProjectMemoryPromptParts(
            { projectId: 'project-a', query: '海报主色是什么？', limit: 8 },
            { includeUsageTool: false },
        );
        expect(firstParts.standing).toBe(secondParts.standing);
        expect(firstParts.standing).toContain('你需要喊我主人');
        expect(chatPrompt.indexOf(firstParts.standing)).toBeLessThan(
            chatPrompt.indexOf('【相关个人记忆') === -1
                ? chatPrompt.length
                : chatPrompt.indexOf('【相关个人记忆'),
        );
    });

    it('seeds stable agent memories and does not overwrite a user-edited seed', () => {
        const project = {
            id: 'creative-1',
            name: '角色海报',
            goal: '制作三张统一风格的角色海报',
            phase: 'producing' as const,
            tasks: [],
            styleBible: {
                summary: '高冲击二维动漫编辑海报',
                visualLanguage: '粗黑描边与高对比排版',
                palette: '红黑白',
                composition: '',
                materials: '',
                atmosphere: '',
                mustKeep: ['角色脸部特征'],
                avoid: ['写实摄影感'],
                referenceNodeIds: ['node-1'],
            },
            createdAt: 10,
            updatedAt: 20,
        };
        expect(seedProjectMemoryFromAgent({ projectId: 'project-a', project })).toBeGreaterThan(0);
        expect(seedProjectMemoryFromAgent({ projectId: 'project-a', project })).toBe(0);

        const brand = getProjectMemoryState().items.find((item) => item.originKey === 'agent:project-a:brand');
        expect(brand?.evidence[0]?.sourceId).toBe('node-1');
        upsertProjectMemoryItem({
            id: brand?.id,
            scope: 'project',
            projectId: 'project-a',
            category: 'brand',
            content: '用户手动修正后的品牌记忆。',
            origin: 'agent',
            originKey: brand?.originKey,
            markUserEdited: true,
        });
        seedProjectMemoryFromAgent({
            projectId: 'project-a',
            project: { ...project, styleBible: { ...project.styleBible, summary: '不应覆盖用户编辑' }, updatedAt: 30 },
        });
        expect(getProjectMemoryState().items.find((item) => item.id === brand?.id)?.content)
            .toBe('用户手动修正后的品牌记忆。');
    });

    it('drops inline base64 from evidence thumbs and labels', () => {
        upsertProjectMemoryItem({
            scope: 'project',
            projectId: 'project-a',
            category: 'assets',
            content: '主视觉参考图',
            evidence: [
                {
                    id: 'evidence-history-b64',
                    type: 'history',
                    sourceId: 'hist-1',
                    label: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAA',
                    thumbnailUrl: `data:image/png;base64,${'A'.repeat(3000)}`,
                },
            ],
        });
        const evidence = getProjectMemoryState().items.find((item) => item.projectId === 'project-a')?.evidence[0];
        expect(evidence?.thumbnailUrl).toBeUndefined();
        expect(evidence?.label).toBe('hist-1');
    });

    it('keeps every numbered chat attachment as distinct visual evidence', () => {
        seedProjectMemoryFromAgent({
            projectId: 'project-a',
            evidence: [
                {
                    id: 'evidence-chat-msg-1-1',
                    type: 'chat',
                    sourceId: 'msg-1',
                    sessionId: 'chat-session-1',
                    label: '@1 第一张参考图',
                    thumbnailUrl: 'https://example.com/one.png',
                },
                {
                    id: 'evidence-chat-msg-1-3',
                    type: 'chat',
                    sourceId: 'msg-1',
                    label: '@3 第三张参考图',
                    thumbnailUrl: 'https://example.com/three.png',
                },
            ],
        });

        const chatSeeds = getProjectMemoryState().items.filter((item) => (
            item.projectId === 'project-a' && item.evidence[0]?.type === 'chat'
        ));
        expect(chatSeeds).toHaveLength(2);
        expect(chatSeeds.map((item) => item.evidence[0]?.label)).toEqual([
            '@1 第一张参考图',
            '@3 第三张参考图',
        ]);
        expect(chatSeeds[1]?.evidence[0]?.thumbnailUrl).toBe('https://example.com/three.png');
        expect(chatSeeds[0]?.evidence[0]?.sessionId).toBe('chat-session-1');
    });

    it('removes memories from agent context when the master switch is off', () => {
        upsertProjectMemoryItem({
            scope: 'personal',
            category: 'corrections',
            content: '所有成品保持透明背景。',
        });
        expect(buildProjectMemoryPrompt({ projectId: 'project-a', query: '透明背景' })).toContain('透明背景');
        setProjectMemoryEnabled(false);
        expect(buildProjectMemoryPrompt({ projectId: 'project-a', query: '透明背景' })).toBe('');
    });

    it('can disable memory injection for one chat session only', () => {
        upsertProjectMemoryItem({
            scope: 'personal',
            category: 'corrections',
            content: '标题固定使用珊瑚橙。',
        });
        setProjectMemorySessionDisabled('chat-a', true);
        expect(buildProjectMemoryPrompt({ projectId: 'project-a', sessionId: 'chat-a', query: '标题' })).toBe('');
        expect(buildProjectMemoryPrompt({ projectId: 'project-a', sessionId: 'chat-b', query: '标题' })).toContain('珊瑚橙');
        setProjectMemorySessionDisabled('chat-a', false);
        expect(buildProjectMemoryPrompt({ projectId: 'project-a', sessionId: 'chat-a', query: '标题' })).toContain('珊瑚橙');
    });

    it('persists graph positions and viewport in the same memory snapshot', () => {
        setProjectMemoryGraphPositions('project:project-a:scatter', {
            'memory:m-1': { x: 120, y: -80 },
        });
        setProjectMemoryGraphView('project:project-a:scatter', { x: 45, y: 90, zoom: .72 });
        expect(getProjectMemoryGraphPositions('project:project-a:scatter')['memory:m-1']).toEqual({ x: 120, y: -80 });
        expect(getProjectMemoryGraphView('project:project-a:scatter')).toEqual({ x: 45, y: 90, zoom: .72 });
    });

    it('merges a newer recovery snapshot with SQLite rows instead of replacing memories', () => {
        const localItem = upsertProjectMemoryItem({
            id: 'shared', scope: 'project', projectId: 'project-a', category: 'brand', content: '本地最新版本',
        })!;
        const local = { ...getProjectMemoryState(), updatedAt: 200, items: [{ ...localItem, updatedAt: 200 }] };
        resetProjectMemoryStoreForTests();
        const sqliteShared = upsertProjectMemoryItem({
            id: 'shared', scope: 'project', projectId: 'project-a', category: 'brand', content: 'SQLite 旧版本',
        })!;
        const sqliteOnly = upsertProjectMemoryItem({
            id: 'sqlite-only', scope: 'project', projectId: 'project-a', category: 'progress', content: 'SQLite 独有证据',
        })!;
        const sqlite = {
            ...getProjectMemoryState(),
            updatedAt: 100,
            items: [{ ...sqliteShared, updatedAt: 100 }, { ...sqliteOnly, updatedAt: 100 }],
        };
        const merged = mergeProjectMemoryStateSnapshots(local, sqlite);
        expect(merged.items.find((item) => item.id === 'shared')?.content).toBe('本地最新版本');
        expect(merged.items.find((item) => item.id === 'sqlite-only')?.content).toBe('SQLite 独有证据');
    });

    it('keeps auto extracted candidates out of retrieval until confirmed and merges duplicates', () => {
        const first = upsertProjectMemoryCandidate({
            projectId: 'project-a',
            content: '以后都要保留角色的蓝色围巾',
            evidence: [{ id: 'chat-1', type: 'chat', sourceId: 'msg-1', label: '第一次确认' }],
        });
        const duplicate = upsertProjectMemoryCandidate({
            projectId: 'project-a',
            content: '以后都要保留角色的蓝色围巾。',
            evidence: [{ id: 'chat-2', type: 'chat', sourceId: 'msg-2', label: '再次确认' }],
        });
        expect(duplicate?.id).toBe(first?.id);
        expect(duplicate?.evidence).toHaveLength(2);
        expect(retrieveProjectMemories({ projectId: 'project-a', query: '蓝色围巾' })).toHaveLength(0);
        confirmProjectMemoryCandidate(first!.id);
        expect(retrieveProjectMemories({ projectId: 'project-a', query: '蓝色围巾' })).toHaveLength(0);
    });

    it('records only explicitly reported usage once per run', () => {
        const memory = upsertProjectMemoryItem({
            scope: 'personal',
            category: 'corrections',
            content: '海报统一保留蓝色围巾。',
        })!;
        expect(buildProjectMemoryPrompt({ projectId: 'project-a', query: '海报' })).toContain(`memoryId=${memory.id}`);

        const first = recordProjectMemoryUsage({
            items: [memory],
            projectId: 'project-a',
            query: '继续制作海报',
            agent: 'canvas',
            runId: 'run-1',
            reason: '用于保持角色身份一致',
        });
        const duplicate = recordProjectMemoryUsage({
            items: [memory],
            projectId: 'project-a',
            agent: 'canvas',
            runId: 'run-1',
        });

        expect(first).toHaveLength(1);
        expect(duplicate).toHaveLength(0);
        expect(getProjectMemoryState().items.find((item) => item.id === memory.id)?.useCount).toBe(1);
        expect(getProjectMemoryState().usageRecords[0]?.reason).toBe('用于保持角色身份一致');
    });

    it('merges same-polarity paraphrases but keeps opposite rules as conflicts', () => {
        const first = upsertProjectMemoryCandidate({
            projectId: 'project-a',
            content: '以后每次都要保留蓝色围巾',
        })!;
        const paraphrase = upsertProjectMemoryCandidate({
            projectId: 'project-a',
            content: '始终保持蓝色围巾',
        });
        expect(paraphrase?.id).toBe(first.id);
        confirmProjectMemoryCandidate(first.id);

        const opposite = upsertProjectMemoryCandidate({
            projectId: 'project-a',
            content: '以后不要保留蓝色围巾',
        });
        expect(opposite?.id).not.toBe(first.id);
        expect(opposite?.status).toBe('conflict');
        expect(opposite?.conflictWithIds).toContain(first.id);
        confirmProjectMemoryCandidate(opposite!.id);
        expect(getProjectMemoryState().items.find((item) => item.id === first.id)?.status).toBe('superseded');
        expect(getProjectMemoryState().items.find((item) => item.id === first.id)?.supersededById).toBe(opposite?.id);
    });

    it('soft deletes memories, keeps them out of retrieval, and restores them within 30 days', () => {
        const memory = upsertProjectMemoryItem({
            scope: 'personal',
            category: 'corrections',
            content: '角色必须保留蓝色眼睛。',
        })!;
        expect(removeProjectMemoryItem(memory.id)).toBe(true);
        const deleted = getProjectMemoryState().items.find((item) => item.id === memory.id);
        expect(deleted?.status).toBe('deleted');
        expect(deleted?.restoreUntil).toBeGreaterThan(deleted?.deletedAt ?? 0);
        expect(retrieveProjectMemories({ projectId: 'project-a', query: '蓝色眼睛' })).toHaveLength(0);
        expect(restoreProjectMemoryItem(memory.id)).toBe(true);
        expect(getProjectMemoryState().items.find((item) => item.id === memory.id)?.status).toBe('active');
        expect(retrieveProjectMemories({ projectId: 'project-a', query: '蓝色眼睛' }).map((item) => item.id)).toContain(memory.id);
    });

    it('permanently purges a recycle-bin memory and refuses to purge active items', () => {
        const memory = upsertProjectMemoryItem({
            scope: 'project',
            projectId: 'project-a',
            category: 'brand',
            content: '角色必须保留蓝色眼睛。',
        })!;
        expect(purgeProjectMemoryItem(memory.id)).toBe(false);
        expect(removeProjectMemoryItem(memory.id)).toBe(true);
        expect(purgeProjectMemoryItem(memory.id)).toBe(true);
        expect(getProjectMemoryState().items.find((item) => item.id === memory.id)).toBeUndefined();
        expect(restoreProjectMemoryItem(memory.id)).toBe(false);
    });

    it('keeps a deleted candidate in the recycle bin even after its candidate expiry', () => {
        const candidate = upsertProjectMemoryCandidate({
            projectId: 'project-a',
            content: '以后保留橙色标题。',
        })!;
        candidate.expiresAt = Date.now() - 1;
        expect(removeProjectMemoryItem(candidate.id)).toBe(true);
        governProjectMemoryLifecycle(Date.now());
        const deleted = getProjectMemoryState().items.find((item) => item.id === candidate.id);
        expect(deleted?.status).toBe('deleted');
        expect(deleted?.restoreUntil).toBeGreaterThan(Date.now());
    });

    it('updates event candidates by origin instead of creating duplicates', () => {
        const first = upsertProjectMemoryCandidate({
            projectId: 'project-a',
            category: 'progress',
            originKey: 'candidate:recipe:recipe-1',
            content: '已保存模板“角色海报”。',
        })!;
        const updated = upsertProjectMemoryCandidate({
            projectId: 'project-a',
            category: 'progress',
            originKey: 'candidate:recipe:recipe-1',
            content: '已保存模板“角色海报”，包含三个步骤。',
        })!;
        expect(updated.id).toBe(first.id);
        expect(updated.content).toContain('三个步骤');
    });

    it('expires unconfirmed candidates and excludes them from retrieval', () => {
        const candidate = upsertProjectMemoryCandidate({
            projectId: 'project-a',
            content: '以后保持海报为暖橙色',
        })!;
        governProjectMemoryLifecycle(candidate.expiresAt! + 1);
        const expired = getProjectMemoryState().items.find((item) => item.id === candidate.id);
        expect(expired?.status).toBe('expired');
        expect(expired?.enabled).toBe(false);
        expect(retrieveProjectMemories({ projectId: 'project-a', query: '暖橙色' })).toHaveLength(0);
    });

    it('ranks repeatedly adopted matching memories above newer unused entries', () => {
        const now = Date.now();
        resetProjectMemoryStoreForTests({
            items: [
                {
                    id: 'adopted-poster',
                    scope: 'personal',
                    projectId: null,
                    category: 'projects',
                    content: '海报构图采用三分留白',
                    evidence: [],
                    pinned: false,
                    enabled: true,
                    status: 'active',
                    origin: 'manual',
                    useCount: 5,
                    lastUsedAt: now,
                    createdAt: now - 60 * 24 * 60 * 60 * 1000,
                    updatedAt: now - 60 * 24 * 60 * 60 * 1000,
                },
                {
                    id: 'unused-poster',
                    scope: 'personal',
                    projectId: null,
                    category: 'projects',
                    content: '海报构图采用居中对称',
                    evidence: [],
                    pinned: false,
                    enabled: true,
                    status: 'active',
                    origin: 'manual',
                    useCount: 0,
                    createdAt: now,
                    updatedAt: now,
                },
            ],
        });
        const ranked = retrieveProjectMemories({ projectId: 'project-a', query: '海报构图' });
        expect(ranked.map((item) => item.id).indexOf('adopted-poster')).toBeLessThan(
            ranked.map((item) => item.id).indexOf('unused-poster'),
        );
    });
});
