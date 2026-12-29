import { describe, expect, it } from 'vitest';
import {
    buildChatAgentMemoryFiles,
    buildChatAgentMemoryFilesPrompt,
    memoryFileAnchorLabel,
    replaceMemoryFileAnchors,
    replaceMemoryFileNodeMentions,
    resolveMemoryFileAnchor,
} from '../chatAgentMemoryFiles';
import type { ChatAgentCreativeProject } from '../chatAgentCreativeProject';

const project: ChatAgentCreativeProject = {
    version: 1,
    name: '周六海报',
    goal: '基于主体猫设计一张竖版插画海报',
    phase: 'producing',
    styleBible: {
        summary: '儿童绘本蜡笔质感',
        visualLanguage: '稚拙手绘轮廓',
        palette: '暖黄色背景、黑白主体、橙色标题',
        mustKeep: ['主体黑猫', '文字“疯狂星期六”'],
        avoid: ['写实摄影感'],
        referenceNodeIds: ['node-cat', 'node-style'],
    },
    tasks: [{
        id: 'poster',
        title: '生成候选海报',
        category: 'image',
        description: '生成一张供用户审阅',
        quantity: 1,
        priority: 'high',
        status: 'approved',
        dependsOn: [],
        generationNodeIds: [],
    }],
    updatedAt: 123,
};

const contextLog = [
    '# 会话上下文日志（AI 启动必读）',
    '- 需求：参考两张图继续做竖版海报',
    '- 主体/角色锚点：图2 → node node-cat',
    '- 风格/画面锚点：图1 → node node-style',
    '- 最近成品：node result-1（候选图）',
    '- 已确认：保留疯狂星期六',
].join('\n');

describe('chatAgentMemoryFiles', () => {
    it('明确记忆正文在上下文内，不要求读取磁盘同名文件', () => {
        const prompt = buildChatAgentMemoryFilesPrompt({ project, contextLog });
        expect(prompt).toContain('不是磁盘路径');
        expect(prompt).toContain('禁止为回读这些虚拟记忆调用 read_file');
        expect(prompt).toContain('真实 Local Skill 文件仍按其实际路径读取');
    });
    it('projects persistent state into project.md and creative-definition.md', () => {
        const files = buildChatAgentMemoryFiles({ project, contextLog });
        expect(files.map((file) => file.name)).toEqual(['creative-definition.md', 'project.md']);
        expect(files.every((file) => file.ready)).toBe(true);

        const definition = files[0].markdown;
        expect(definition).toContain('# 创意定义');
        expect(definition).toContain('儿童绘本蜡笔质感');
        expect(definition).toContain('主体黑猫');
        expect(definition).toContain('写实摄影感');
        expect(definition).toContain('node-cat');
        expect(definition).toContain('主体/角色');

        const projectFile = files[1].markdown;
        expect(projectFile).toContain('# 项目');
        expect(projectFile).toContain('基于主体猫设计一张竖版插画海报');
        expect(projectFile).toContain('生成候选海报');
        expect(projectFile).toContain('node result-1');
    });

    it('builds an authoritative reread prompt with explicit precedence', () => {
        const prompt = buildChatAgentMemoryFilesPrompt({ project, contextLog });
        expect(prompt).toContain('每轮启动必须回读');
        expect(prompt).toContain('----- project.md -----');
        expect(prompt).toContain('----- creative-definition.md -----');
        expect(prompt).toContain('主要任务与主要参考 > 本轮用户增量');
        expect(prompt).toContain('不是要求机械复刻的固定提示词模板');
    });

    it('keeps both file entries visible while memory is still pending', () => {
        const files = buildChatAgentMemoryFiles({});
        expect(files).toHaveLength(2);
        expect(files.every((file) => !file.ready && file.markdown === '')).toBe(true);
        expect(buildChatAgentMemoryFilesPrompt({})).toBe('');
    });

    it('replaces wrapped node ids with resolved reference titles', () => {
        const html = '<li>主体/角色：图2 （image.png） → node local_chat_1_image</li>';
        const pool = [{
            id: 'ref-2',
            assetId: 'local_chat_1_image',
            refId: 'R2',
            title: '抽象画面',
        }];
        const out = replaceMemoryFileAnchors(html, (match) => {
            const item = resolveMemoryFileAnchor(pool, match);
            return `[${memoryFileAnchorLabel(item?.title, match.fileName, match.imageIndex)}]`;
        });
        expect(out).toBe('<li>主体/角色：[抽象画面]</li>');
        expect(memoryFileAnchorLabel('image', 'image.png', 1)).toBe('图1');
    });

    it('replaces latest-output node ids with titles and keeps reference chips', () => {
        const html = '<li>最近成品：node de648（角色场景设计｜白色蓬松｜node local_chat_1（角色/主体）+node local_chat_2（风格））</li>';
        const out = replaceMemoryFileNodeMentions(html, (mention) => `[${mention.title || mention.role || mention.nodeId}]`);
        expect(out).toBe('<li>最近成品：[角色场景设计] 白色蓬松 [角色/主体]+[风格]</li>');
        expect(out).not.toContain('node de648');
        expect(out).not.toContain('local_chat_');
    });
});
