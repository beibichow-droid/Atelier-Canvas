import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';
import {
    assembleCanvasChatAgentSystemPrompt,
    buildUserGoalBlock,
    collectCurrentTaskGenNodeIds,
    collectReliableSubmittedGenerationNodeIds,
    getConfirmedSubmittedGenerationNodeIds,
    harvestAgentFallbackPrompt,
    splitAssistantDesignPrompts,
    isAgentExecutionPlanPrompt,
    isUsableAnalyzedGenerationPrompt,
    executeAgentTool,
    inferHistoricalCharacterReferenceNodeIds,
    listCanvasAgentToolNames,
    selectCanvasAgentRoundTools,
    stripAgentReferenceMetadata,
    verifyAgentRunContext,
    findCanvasReferenceNodeIdForImageIndex,
    classifySplitTargetGroup,
    filterConnectRefsToOwnGroup,
    isTargetReferencePlanReady,
    normalizeReferenceConnectOrder,
    resolveWantedGenerationReferenceLinks,
    injectCanvasLegacyReferencePlan,
    type AgentRunContext,
} from '../../services/canvasChatAgent.service';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';
import type { AgentNodeIdContext } from '../canvasAgentNodeIdResolve';
import { createAgentNodeIdContext } from '../canvasAgentNodeIdResolve';
import { resolveChatAgentIntent } from '../chatAgentIntent';
import { resolveChatAgentReferencePlan } from '../chatAgentReferenceSemantics';
import { collectResolvedAxesFromBrief } from '../chatAgentAskQualify';

const caps = buildCanvasAgentCapabilities();

function mockState(): SafeCanvasAgentState {
    return {
        ok: true,
        version: 1,
        projectId: 'p1',
        updatedAt: 1,
        projectName: '测试项目',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: null,
        selectedNodeIds: [],
        nodes: [
            {
                id: 'n1',
                type: 'input-image',
                nodeName: '参考',
                x: 0,
                y: 0,
                width: 100,
                height: 100,
                hasMedia: true,
                isSelected: true,
                isInViewport: true,
            },
            {
                id: 'n2',
                type: 'gen-image',
                nodeName: '视口成品',
                x: 200,
                y: 0,
                width: 100,
                height: 100,
                hasOutput: true,
                isInViewport: true,
            },
        ],
        connections: [],
        visibleModels: [],
        availableWorkflows: [],
        projectIntelligence: {
            projectId: 'p1',
            currentPhase: { id: 'intake', label: '收集参考', reason: '新项目' },
            milestones: [],
            memories: [],
            lineage: [],
            assetAnchors: [],
            versionGroups: [],
            integrity: {
                generatedOutputCount: 0,
                indexedOutputCount: 0,
                unindexedOutputNodeIds: [],
                multipleCanonicalNodeIds: [],
                genericNameNodeIds: [],
                orphanReferenceNodeIds: [],
                technicalIdNameNodeIds: [],
                encodingAnomalyNodeIds: [],
                multiReferenceOutputNodeIds: [],
                namingSuggestions: [],
            },
            qualityChecks: [],
            nextStep: '先看参考',
            risks: [],
        },
    };
}

const genPrefs = { auto: true, mediaType: 'image' as const };

describe('canvas agent tool subsets', () => {
    it.each(['cancel', '', 'custom-reply', 'confirm-canonical'])('requires an explicit canonical choice before recording result approval (%s)', async choice => {
        const state = mockState();
        state.projectIntelligence.assetAnchors = [{ nodeId: 'n2', role: 'candidate_output' } as typeof state.projectIntelligence.assetAnchors[number]];
        const executeAction = vi.fn(async () => ({ ok: true, nodeId: 'n2' }));
        const result = await executeAgentTool({ getState: () => state, getCapabilities: () => caps, executeAction },
            'request_asset_decision', { nodeIds: ['n2'], decisionType: 'confirm_canonical' }, genPrefs,
            'test-only', 'https://example.invalid', async () => choice, 'approval-test');
        expect(result.ok).toBe(true);
        if (choice === 'confirm-canonical') {
            expect(executeAction).toHaveBeenCalledOnce();
            expect(result.summary).toContain('已确认唯一正稿');
        } else {
            expect(executeAction).not.toHaveBeenCalled();
            expect(JSON.parse(result.content).cancelled).toBe(true);
        }
    });

    it('hides execute_canvas_action in plan and observe modes', () => {
        expect(listCanvasAgentToolNames('plan')).not.toContain('execute_canvas_action');
        expect(listCanvasAgentToolNames('observe')).not.toContain('execute_canvas_action');
        expect(listCanvasAgentToolNames('plan')).toContain('ask_user_choice');
        expect(listCanvasAgentToolNames('plan', 'project')).toContain('upsert_creative_project_plan');
        expect(listCanvasAgentToolNames('plan', 'design_brief')).not.toContain('upsert_creative_project_plan');
        expect(listCanvasAgentToolNames('observe')).not.toContain('upsert_creative_project_plan');
        expect(listCanvasAgentToolNames('plan')).toContain('load_skill');
        expect(listCanvasAgentToolNames('plan')).toContain('report_memory_usage');
    });

    it('exposes write tools only in execute mode', () => {
        const names = listCanvasAgentToolNames('execute');
        expect(names).toContain('execute_canvas_action');
        expect(names).toContain('advance_creative_project_task');
        expect(names).toContain('load_skill');
        expect(names).toContain('report_memory_usage');
        expect(names).not.toContain('todowrite');
    });

    it('keeps skill-direction rounds to ask_user_choice only', () => {
        const askNames = selectCanvasAgentRoundTools({
            loopMode: 'execute',
            skillAskOnly: true,
            skillAlreadyBound: true,
        }).map((tool) => String(tool.function.name));
        expect(askNames).toEqual(['ask_user_choice']);

        const mutateNames = selectCanvasAgentRoundTools({
            loopMode: 'execute',
            mutationOnly: true,
            skillAlreadyBound: true,
            skillDirectionResolved: true,
        }).map((tool) => String(tool.function.name));
        expect(mutateNames).toEqual(['execute_canvas_action']);
        expect(mutateNames).not.toContain('analyze_canvas_images');
        expect(mutateNames).not.toContain('report_memory_usage');
        expect(mutateNames).not.toContain('load_skill');
    });
});

describe('assembleCanvasChatAgentSystemPrompt', () => {
    it('keeps user goal and omits full canvas JSON in plan mode', () => {
        const intent = resolveChatAgentIntent({
            userText: '帮我设计一个主题海报封面，主题是今晚十点必早睡',
            chatImageCount: 1,
        });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'plan',
            chatImageAssets: [{ assetId: 'local_chat_1', name: 'a.jpg', kind: 'image' }],
        });
        expect(prompt).toContain('【用户目标｜压缩时必须保留】');
        expect(prompt).toContain('今晚十点必早睡');
        expect(prompt).toContain('【需求理解】');
        expect(prompt).toContain('【读懂本轮需求】');
        expect(prompt).toContain('【本轮思考】');
        expect(prompt).toContain('不要补入未出现的设定');
        expect(prompt).toContain('计划');
        expect(prompt).not.toContain('"ok":true');
        expect(prompt).not.toContain('visibleModels');
        expect(prompt).toContain('本步不能写画布');
        expect(prompt.indexOf('你是 tuai')).toBeLessThan(prompt.indexOf('【用户目标'));
        expect(prompt.indexOf('Canvas capabilities')).toBeLessThan(prompt.indexOf('【用户目标'));
        expect(prompt.indexOf('【用户目标')).toBeLessThan(prompt.indexOf('【画布摘要'));
        expect(prompt).toContain('【控制循环｜每轮三段】');
        expect(prompt).toContain('选择工具');
    });

    it('asks about reference features when inquire gate is on and attachments exist', () => {
        const intent = resolveChatAgentIntent({
            userText: '参考这张做海报',
            chatImageCount: 1,
        });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            inquireGateActive: true,
            chatImageAssets: [{ assetId: 'local_chat_1', name: 'a.jpg', kind: 'image' }],
        });
        expect(prompt).toContain('问询');
        expect(prompt).toContain('规划');
        expect(prompt).toContain('禁止同一回合既 ask_user_choice 又 create/run');
        expect(prompt).toContain('用户已选择问询');
        expect(prompt).toContain('约束来源');
    });

    it('injects tagged reference-pool titles instead of messy filenames', () => {
        const intent = resolveChatAgentIntent({
            userText: '按这个风格再做两张',
            chatImageCount: 1,
        });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            chatImageAssets: [{ assetId: 'a1', name: '111.jpg', kind: 'image', source: 'this_turn' }],
            referencePool: [{
                id: 'a1',
                assetId: 'a1',
                refId: 'R1',
                title: '手绘贺岁猫',
                role: 'style',
                rank: 'secondary',
                usage: '作为百日宴邀请函的次要风格/版式参考',
                facts: '米色底红色针织帽',
            }],
        });
        expect(prompt).toContain('【参考池｜语义名给 Agent，文件名无效】');
        expect(prompt).toContain('R1 手绘贺岁猫');
        expect(prompt).toContain('手绘贺岁猫');
        expect(prompt).not.toContain('111.jpg');
        expect(prompt).toContain('【路径｜默认】');
        expect(prompt).toContain('【图片执行】');
        expect(prompt).not.toContain('【路径｜Skill】');
    });

    it('uses the one-clip video contract instead of a skill or storyboard SOP', () => {
        const intent = resolveChatAgentIntent({ userText: '让这张图动起来' });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
        });
        expect(intent.outputKind).toBe('video');
        expect(prompt).toContain('一段视频写短 prompt 后直接提交 gen-video');
        expect(prompt).toContain('【视频执行】');
        expect(prompt).toContain('一次提交 gen-video');
        expect(prompt).not.toContain('Phase');
        expect(prompt).not.toContain('【路径｜Skill】');
    });

    it('injects already-decided axes and reference locks without a topic bank', () => {
        const intent = resolveChatAgentIntent({
            userText: '做 3 张 1:1 的咖啡门店物料',
            chatImageCount: 1,
        });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            inquireGateActive: true,
            chatImageAssets: [{ assetId: 'local_chat_1', name: 'a.jpg', kind: 'image' }],
            resolvedAxes: collectResolvedAxesFromBrief({
                userText: '做 3 张 1:1 的咖啡门店物料',
                pixelFacts: '沿用咖啡棕、米白的色值与用途分工，不绑定此版面排版。',
            }),
        });
        expect(prompt).toContain('Already decided');
        expect(prompt).toContain('count = 3');
        expect(prompt).toContain('locks: palette');
        expect(prompt).toContain('releases: layout');
        expect(prompt).not.toContain('你可以问');
    });

    it('routes inquire questions through the bound Skill instead of a generic poster template', () => {
        const intent = resolveChatAgentIntent({
            userText: '帮我给这个猫头生成一个画面',
            chatImageCount: 1,
        });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            inquireGateActive: true,
            activeSkill: { id: 'cartoon-avatar', name: '卡通头像生成', content: '先理解角色特征，再给出 3 个画风方向。' },
            chatImageAssets: [{ assetId: 'local_chat_1', name: 'cat.png', kind: 'image' }],
        });
        expect(prompt).toContain('Skill 模式｜卡通头像生成');
        expect(prompt).toContain('choiceType=skill_direction');
        expect(prompt).toContain('先理解角色特征');
        expect(prompt).toContain('不要改成通用海报');
        expect(prompt).toContain('【路径｜Skill】');
        expect(prompt).toContain('【生成提示词｜Skill】');
        expect(prompt).not.toContain('【路径｜默认】');
        expect(prompt).not.toContain('【图片执行】');
        expect(prompt).not.toContain('【生成提示词｜像素事实合成】');
        expect(prompt).not.toContain('prompt 第一段必须直接定义目标成品');
    });

    it('asks for a skill direction immediately instead of another analysis loop', () => {
        const intent = resolveChatAgentIntent({
            userText: '设计一个封面海报，主题是今晚我是老公的',
            chatImageCount: 1,
        });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            activeSkill: { id: 'cover-poster', name: '封面海报', content: '先选方向再出图' },
            skillDirectionGateActive: true,
            chatImageAssets: [{ assetId: 'local_chat_1', name: 'a.jpg', kind: 'image' }],
        });
        expect(prompt).toContain('本轮唯一要做的事是 ask_user_choice');
        expect(prompt).toContain('Skill 正文已注入，不必 load_skill');
        expect(prompt).toContain('禁止再 analyze_canvas_images');
        expect(prompt).toContain('不必重复调用 analyze_canvas_images');
        expect(prompt).not.toContain('必须先读像素');
        expect(prompt).toContain('【路径｜Skill】');
        expect(prompt).not.toContain('【图片执行】');
        expect(prompt).not.toContain('【成品修订】');
    });

    it('lets Skill rewrite the prompt after a direction is chosen instead of dumping pixel analysis', () => {
        const intent = resolveChatAgentIntent({
            userText: '帮我设计一个海报',
            chatImageCount: 1,
        });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            activeSkill: { id: 'cover-poster', name: '封面海报', content: '先定主标题层级，再写副标题和留白，主视觉只占下半。' },
            skillDirectionChoice: { id: 'B', label: '展品列+信息栏+留白标题' },
            chatImageAssets: [{ assetId: 'local_chat_1', name: 'a.jpg', kind: 'image' }],
        });
        expect(prompt).toContain('【生成提示词｜Skill】');
        expect(prompt).toContain('展品列+信息栏+留白标题');
        expect(prompt).toContain('禁止把上一轮逐图分析原文贴进 prompt');
        expect(prompt).toContain('【成品修订】');
        expect(prompt).toContain('revisionOf={nodeId,imageRevision}');
        expect(prompt).not.toContain('【生成提示词｜像素事实合成】');
        expect(prompt).not.toContain('prompt 第一段必须直接定义目标成品');
    });

    it('pins a production turn to the captured spatial scope', () => {
        const intent = resolveChatAgentIntent({ userText: '基于选中素材生成两个方案' });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            productionScope: {
                kind: 'selection',
                projectId: 'p1',
                nodeIds: ['n1'],
                label: '当前选择 · 1 个节点',
                capturedStateVersion: 7,
            },
        });
        expect(prompt).toContain('【生产任务作用范围】');
        expect(prompt).toContain('当前选择 · 1 个节点');
        expect(prompt).toContain('gen_image');
        expect(prompt).toContain('范围节点：n1');
        expect(prompt).toContain('修改、删除范围外既有节点前必须先读取核实');
    });

    it('preserves confirmed choices in the goal block', () => {
        const intent = resolveChatAgentIntent({ userText: '选择 A' });
        const block = buildUserGoalBlock({
            intent,
            genPrefs,
            loopMode: 'execute',
            userChoices: [{ selectedId: 'A', label: 'A｜夜色下班封面' }],
        });
        expect(block).toContain('夜色下班封面');
        expect(block).toContain('不要重复征询');
        expect(block).toContain('仍可先 ask_user_choice 澄清一次');
    });

    it('uses illustration-safe fallback wording when the model omits the prompt', () => {
        const prompt = harvestAgentFallbackPrompt({
            userText: '为图2中的同一角色设计第二张竖版3:4角色插画',
        });
        expect(prompt).toContain('@2');
        expect(prompt).toContain('同一角色');
        expect(prompt).not.toContain('构图、媒介和风格只按');
        expect(prompt).not.toContain('不要改写成电影感厚涂');
        expect(prompt).not.toContain('高质量数字插画');
        expect(prompt).not.toContain('海报封面构图');
    });

    it('allows a new-reference multi-image request to use a compact batch instead of rejecting it', () => {
        const userText = '根据图一的画面帮我给图二角色设计类似海报，生成两张';
        const intent = resolveChatAgentIntent({ userText, chatImageCount: 2 });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            chatImageAssets: [
                { assetId: 'style', name: 'style.png', kind: 'image' },
                { assetId: 'character', name: 'character.png', kind: 'image' },
            ],
            referencePlan: resolveChatAgentReferencePlan(userText, 2),
        });
        expect(prompt).toContain('gen_image.references');
        expect(prompt).toContain('例如 references=[R1,R4] 时 @2 就是 R4');
        expect(prompt).not.toContain('禁止用 batch_actions 猜测临时节点 ID');
        expect(prompt).toContain('像素事实合成');
        expect(prompt).toContain('编号固定');
        expect(prompt).toContain('R编号固定对应本轮附件');
        expect(prompt).toContain('prompt 第一段必须直接定义目标成品');
        expect(prompt).toContain('复刻、创作还是设计');
        expect(prompt).toContain('每个参考整段只用一次');
        expect(prompt).toContain('不要把 @1 @2 并排放');
        expect(prompt).toContain('附件只留在对话里，不会自动进入画布');
        expect(prompt).toContain('不要创建 input-image，不要连线');
        expect(prompt).toContain('正向参考写入 gen_image.references');
        expect(prompt).toContain('未采用附件保持在对话上下文，不创建画布节点');
        expect(prompt).toContain('普通生成无需先调用 upsert_creative_project_plan');
        expect(prompt).toContain('upsert_creative_project_plan');
        expect(prompt).toContain('目标优先');
        expect(prompt).not.toContain('纯色底加大号块面标题');
        expect(prompt).not.toContain('发光粒子');
        expect(prompt).not.toContain('复制首张 promptPreview');
        expect(prompt).not.toContain('[图1｜style');
        expect(prompt).not.toContain('画面基准（第');
    });

    it('tells the model to connect by this-turn node ids instead of 参考图N names', () => {
        const userText = '参考图一风格，单独给图二图三图四各出一张';
        const intent = resolveChatAgentIntent({ userText, chatImageCount: 4 });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            chatImageAssets: [
                { assetId: 's', name: 'style.png', kind: 'image' },
                { assetId: 'a', name: 'a.png', kind: 'image' },
                { assetId: 'b', name: 'b.png', kind: 'image' },
                { assetId: 'c', name: 'c.png', kind: 'image' },
            ],
            referencePlan: resolveChatAgentReferencePlan(userText, 4),
            thisTurnReferenceNodes: [
                { imageIndex: 1, nodeId: 'n-style', name: 'style.png' },
                { imageIndex: 2, nodeId: 'n-a', name: 'a.png' },
                { imageIndex: 3, nodeId: 'n-b', name: 'b.png' },
                { imageIndex: 4, nodeId: 'n-c', name: 'c.png' },
            ],
        });
        expect(prompt).toContain('图1 = n-style（style）');
        expect(prompt).toContain('图4 = n-c（图4）');
        expect(prompt).toContain('禁止 find_canvas_nodes 按名称「参考图N」查找');
        expect(prompt).toContain('成品N 的 references 只列 图1 + 图(N+1)');
        expect(prompt).toContain('禁止连线');
        expect(prompt).not.toContain('不会自动进入画布');
    });

    it('lets the LLM freely route references while still requiring two split outputs', () => {
        const userText =
            '图一用于横版游戏UI设计，图二是角色，需要单独设计人物；人物材质和背景类似图三。UI和人物分开，最后是两张！';
        const intent = resolveChatAgentIntent({ userText, chatImageCount: 3 });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            chatImageAssets: [
                { assetId: 'ui', name: 'ui.png', kind: 'image' },
                { assetId: 'character', name: 'character.png', kind: 'image' },
                { assetId: 'material', name: 'material.png', kind: 'image' },
            ],
            referencePlan: resolveChatAgentReferencePlan(userText, 3),
        });
        expect(prompt).toContain('LLM 自由拆解 · 目标 2 个独立成品');
        expect(prompt).toContain('启发式 role 只是提示，不是硬路由');
        expect(prompt).not.toContain('成品 A 建议连接');
        expect(prompt).not.toContain('成品 B 建议连接');
        expect(prompt).not.toContain('不得改成另一套通用仪表盘');
        expect(prompt).toContain('先阅读附件再写选项或 prompt');
        expect(prompt).toContain('不必重复调用 analyze_canvas_images');
        expect(prompt).toContain('提交第一个后不要停止');
        expect(prompt).not.toContain('纯色底加大号块面标题');
        expect(prompt).not.toContain('圆滚角色');
    });

    it('treats similar-poster requests as replicate-plus-create and requires both refs connected', () => {
        const userText = '参考图一的这个画面帮我给图二设计一张类似的海报';
        const intent = resolveChatAgentIntent({ userText, chatImageCount: 2 });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            chatImageAssets: [
                { assetId: 'style', name: 'style.png', kind: 'image' },
                { assetId: 'character', name: 'character.png', kind: 'image' },
            ],
            referencePlan: resolveChatAgentReferencePlan(userText, 2),
        });
        expect(prompt).toContain('复刻、创作还是设计');
        expect(prompt).toContain('谁提供主体、谁提供视觉语言');
        expect(prompt).toContain('两张参考都必须写入同一个 gen_image.references');
        expect(prompt).toContain('不要连线');
    });

});

describe('verifyAgentRunContext generation submit', () => {
    const baseContext = (): AgentRunContext => ({
        startedAt: 1,
        initialStateVersion: 1,
        latestStateVersion: 1,
        loopMode: 'execute',
        userGoal: { originalText: '生成 4 张', summary: '生成 4 张', confirmedChoices: [] },
        toolCalls: [
            {
                toolCallId: 't1',
                tool: 'execute_canvas_action',
                action: 'run_generation',
                nodeIds: ['g1', 'g2'],
                ok: true,
                beforeRevision: 1,
                afterRevision: 2,
            },
        ],
        userChoices: [],
        errors: [],
        completion: { status: 'pending' },
    });

    it('treats idle gen nodes as submitted after send API (does not wait for images)', () => {
        const state = mockState();
        state.stateVersion = 2;
        state.nodes = [
            ...state.nodes,
            { id: 'g1', type: 'gen-image', x: 0, y: 0, width: 1, height: 1 },
            { id: 'g2', type: 'gen-image', x: 0, y: 0, width: 1, height: 1 },
        ];
        const result = verifyAgentRunContext(baseContext(), state);
        expect(result.status).toBe('verified');
        expect(result.message).toContain('已提交');
    });

    it('still fails when claimed generation node ids are missing from canvas', () => {
        const state = mockState();
        state.stateVersion = 2;
        const result = verifyAgentRunContext(baseContext(), state);
        expect(result.status).toBe('incomplete');
    });

});

describe('visible generation prompt sanitation', () => {
    it('removes internal reference-duty instructions from the node prompt', () => {
        const visible = stripAgentReferenceMetadata([
            '复古海报风格，保留角色外观。',
            '',
            '【参考图职责（硬性，不得互换）】',
            '- 当前附件图1：style；图1只负责 UI。',
            '- 当前附件图2：character；图2只负责角色。',
        ].join('\n'));
        expect(visible).toBe('复古海报风格，保留角色外观。');
    });

    it('removes 画面基准 boilerplate and does not keep it in the node prompt', () => {
        const visible = stripAgentReferenceMetadata([
            '3:4 竖版概念插画，精致奇幻半厚涂。',
            '',
            '画面基准（第1张参考）：延续该图实际可见的主色、构图框架。',
            '角色基准（第2张参考）：必须使用同一角色。',
        ].join('\n'));
        expect(visible).toBe('3:4 竖版概念插画，精致奇幻半厚涂。');
        expect(visible).not.toContain('画面基准');
        expect(visible).not.toContain('角色基准');
    });

    it('removes attachment-routing exclusions and model settings from visible prompts', () => {
        const visible = stripAgentReferenceMetadata(
            '粉色游戏角色展示UI，中央展示当前角色。避免把附件图1中的狼带入画面。模型：gpt-image-2；比例16:9；分辨率2K。',
        );
        expect(visible).toBe('粉色游戏角色展示UI，中央展示当前角色');
    });

});

describe('historical reference inheritance', () => {
    it('recovers the character node from the previous UI+character turn', () => {
        const state = mockState();
        state.nodes.push({
            id: 'character-node',
            type: 'input-image',
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            hasMedia: true,
        });
        const ids = inferHistoricalCharacterReferenceNodeIds(
            [
                {
                    id: 'u1',
                    role: 'user',
                    content: '参考图一的UI帮我给图二设计一个类似的符合图二这个角色的',
                    files: [
                        { name: 'ui.png', type: 'image/png', isImage: true },
                        { name: 'character.png', type: 'image/png', isImage: true },
                    ],
                },
                {
                    id: 'a1',
                    role: 'assistant',
                    content: '已提交',
                    toolSteps: [
                        { id: 's1', tool: 'execute_canvas_action', action: 'create_node', summary: 'ui', ok: true, targetNodeId: 'n1' },
                        { id: 's2', tool: 'execute_canvas_action', action: 'create_node', summary: 'character', ok: true, targetNodeId: 'character-node' },
                    ],
                },
            ],
            state,
        );
        expect(ids).toEqual(['character-node']);
    });

    it('isolates new attachments from old canvas nodes and old prompts', () => {
        const userText = '参考图一设计，给图二角色做两张同风格画面';
        const intent = resolveChatAgentIntent({ userText, chatImageCount: 2 });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            chatImageAssets: [
                { assetId: 'new-style', name: 'style.png', kind: 'image' },
                { assetId: 'new-character', name: 'character.png', kind: 'image' },
            ],
            referencePlan: resolveChatAgentReferencePlan(userText, 2),
        });
        expect(prompt).toContain('新附件隔离');
        expect(prompt).toContain('禁止复用旧 gen-image');
        expect(prompt).toContain('gen_image.references');
        expect(prompt).toContain('例如 references=[R1,R4] 时 @2 就是 R4');
    });

    it('lets the model read prior conversation instead of treating a follow-up as a fresh brief', () => {
        const userText = '帮我设计一张这种风格的，角色还是刚才的那个厨师';
        const intent = resolveChatAgentIntent({ userText, chatImageCount: 1 });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            hasPriorConversation: true,
            chatImageAssets: [{ assetId: 'style', name: 'style.png', kind: 'image' }],
        });
        expect(prompt).toContain('对话里已有的用户消息和助手回复就是需求原文');
        expect(prompt).toContain('先读完整对话');
        expect(prompt).toContain('由你读对话');
        expect(prompt).toContain('不能把对话当没发生过');
        expect(prompt).toContain('本轮判定（猜测，可忽略）');
        expect(prompt).not.toContain('【创意设计】先看参考图');
        expect(prompt).not.toContain('本轮是新的创作输入');
        expect(prompt).not.toContain('【读懂本轮需求】');
    });

    it('injects standing primary/secondary tags so a style follow-up cannot drop the subject', () => {
        const userText = '帮我按照这个风格设计两张看看';
        const intent = resolveChatAgentIntent({ userText, chatImageCount: 1 });
        const prompt = assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: mockState(),
            genPrefs,
            intent,
            loopMode: 'execute',
            hasPriorConversation: true,
            contextLog: [
                '- 主要任务：黑熊口红复古杂志海报',
                '- 主要参考：图2=主体/角色（黑熊）',
                '- 次要参考：图1=风格/版式',
            ].join('\n'),
            chatImageAssets: [{ assetId: 'style', name: 'style.png', kind: 'image' }],
        });
        expect(prompt).toContain('【主次需求｜跨轮必读】');
        expect(prompt).toContain('主要任务：黑熊口红复古杂志海报');
        expect(prompt).toContain('主要参考：图2=主体/角色（黑熊）');
        expect(prompt).toContain('新附件默认是次要参考');
    });
});

describe('generation submit acknowledgement', () => {
    it('does not count legacy analysis receipts for completed, running or failed images as new submissions', () => {
        const state = mockState();
        state.nodes = [
            { id: 'old', type: 'gen-image', x: 0, y: 0, width: 1, height: 1, hasOutput: true },
            { id: 'running', type: 'gen-video', x: 0, y: 0, width: 1, height: 1, isGenerating: true },
            { id: 'failed', type: 'gen-image', x: 0, y: 0, width: 1, height: 1, errorMsg: 'old failure' },
        ];
        expect([...collectReliableSubmittedGenerationNodeIds([{
            id: 'read', tool: 'analyze_canvas_images', ok: true, summary: '已查看 3 项内容',
            submittedNodeIds: ['old', 'running', 'failed'],
        }], state)]).toEqual([]);
    });

    it('does not count an idle B node merely claimed by batch_actions as submitted', () => {
        const state = mockState();
        state.nodes = [
            { id: 'gen-a', type: 'gen-image', x: 0, y: 0, width: 1, height: 1, hasOutput: true },
            { id: 'gen-b', type: 'gen-image', x: 0, y: 0, width: 1, height: 1 },
        ];
        const ids = collectReliableSubmittedGenerationNodeIds(
            [
                {
                    id: 'batch',
                    tool: 'execute_canvas_action',
                    action: 'batch_actions',
                    summary: 'batch',
                    ok: true,
                    submittedNodeIds: ['gen-a', 'gen-b'],
                },
            ],
            state,
        );
        expect([...ids]).toEqual(['gen-a']);
    });

    it('accepts a successful direct run even before the canvas status refreshes', () => {
        const state = mockState();
        state.nodes = [
            { id: 'gen-b', type: 'gen-image', x: 0, y: 0, width: 1, height: 1 },
        ];
        const ids = collectReliableSubmittedGenerationNodeIds(
            [
                {
                    id: 'run',
                    tool: 'execute_canvas_action',
                    action: 'run_generation',
                    summary: 'run',
                    ok: true,
                    submittedNodeIds: ['gen-b'],
                },
            ],
            state,
        );
        expect([...ids]).toEqual(['gen-b']);
    });

    it('does not treat an idle create_node gen-image as already submitted', () => {
        const state = mockState();
        state.nodes = [
            { id: 'gen-new', type: 'gen-image', x: 0, y: 0, width: 1, height: 1 },
        ];
        const ids = collectReliableSubmittedGenerationNodeIds(
            [
                {
                    id: 'create',
                    tool: 'execute_canvas_action',
                    action: 'create_node',
                    summary: 'create',
                    ok: true,
                    submittedNodeIds: ['gen-new'],
                },
            ],
            state,
        );
        expect([...ids]).toEqual([]);
    });

    it('recovers a batch-created B node from its real current-reference connections', () => {
        const state = mockState();
        state.nodes = [
            { id: 'r1', type: 'input-image', x: 0, y: 0, width: 1, height: 1, hasMedia: true },
            { id: 'r2', type: 'input-image', x: 0, y: 0, width: 1, height: 1, hasMedia: true },
            { id: 'r3', type: 'input-image', x: 0, y: 0, width: 1, height: 1, hasMedia: true },
            { id: 'gen-a', type: 'gen-image', nodeName: '成品A UI', x: 0, y: 0, width: 1, height: 1 },
            { id: 'gen-b', type: 'gen-image', nodeName: '成品B 独立角色', x: 0, y: 0, width: 1, height: 1 },
        ];
        state.connections = [
            { id: 'e1', from: 'r1', to: 'gen-a', referenceRole: 'style' },
            { id: 'e2', from: 'r2', to: 'gen-b', referenceRole: 'character' },
            { id: 'e3', from: 'r3', to: 'gen-b', referenceRole: 'supplementary' },
        ];
        const context = {
            createdNodeIds: ['r1', 'r2', 'r3', 'gen-a'],
            createdInputImageNodeIds: ['r1', 'r2', 'r3'],
            createdGenNodeIds: ['gen-a'],
            inputImageNodeIdByIndex: { 1: 'r1', 2: 'r2', 3: 'r3' },
            promptByNodeId: {},
            promptNodeIdsThisTurn: [],
        } as unknown as AgentNodeIdContext;
        const plan = resolveChatAgentReferencePlan(
            '图一做UI；图二是独立角色，背景材质参考图三。UI和人物分开输出两张。',
            3,
        );
        expect([...collectCurrentTaskGenNodeIds(state, context, plan)].sort()).toEqual([
            'gen-a',
            'gen-b',
        ]);
    });

    it('does not turn a target node id into a submitted task id', () => {
        expect(
            getConfirmedSubmittedGenerationNodeIds({
                ok: true,
                nodeId: 'g1',
            }),
        ).toEqual([]);
    });

    it('only accepts explicit, non-empty submitted node ids', () => {
        expect(
            getConfirmedSubmittedGenerationNodeIds({
                ok: true,
                submittedNodeIds: ['g1', '', 'g1', 'g2'],
            }),
        ).toEqual(['g1', 'g2']);
    });

    it('uses the current request as a safe prompt fallback when a newly connected gen node has no prompt', () => {
        expect(
            harvestAgentFallbackPrompt({
                userText: '根据图一的画面帮我给图二角色设计类似海报，2K即可',
            }),
        ).toContain('根据 @1 的画面');
    });

    it('refuses to copy the user request into the image prompt when references need analysis', () => {
        const userText = '参考图一的这个画面风格，帮我给图二的角色设计一个类似的，然后我希望那个白色垃圾袋上写疯狂星期六。';
        expect(
            harvestAgentFallbackPrompt({
                userText,
                referencePlan: resolveChatAgentReferencePlan(userText, 2),
            }),
        ).toBe('');
    });

    it('finds numbered canvas references for an explicit legacy-resume lookup', () => {
        const state = mockState();
        state.nodes = [
            { id: 'style-ref', type: 'input-image', nodeName: '参考图1-画风参考', x: 0, y: 0, width: 1, height: 1, hasMedia: true },
            { id: 'char-ref', type: 'input-image', nodeName: '参考图2-角色参考', x: 0, y: 10, width: 1, height: 1, hasMedia: true },
        ];
        expect(findCanvasReferenceNodeIdForImageIndex(state, 1)).toBe('style-ref');
        expect(findCanvasReferenceNodeIdForImageIndex(state, 2, new Set(['style-ref']))).toBe('char-ref');
    });

    it('does not treat an old same-name canvas node as this turn new attachment', () => {
        const state = mockState();
        state.nodes = [
            { id: 'old-ref', type: 'input-image', nodeName: '参考图1-旧素材', x: 0, y: 0, width: 1, height: 1, hasMedia: true },
            { id: 'gen-new', type: 'gen-image', nodeName: '本轮新成品', x: 20, y: 0, width: 1, height: 1 },
        ];
        state.connections = [{ id: 'old-edge', from: 'old-ref', to: 'gen-new' }];
        const newAttachmentPlan = resolveChatAgentReferencePlan('用我这次上传的图片重新设计', 1);
        const emptyContext: AgentNodeIdContext = {
            createdNodeIds: ['gen-new'],
            createdGenNodeIds: ['gen-new'],
            createdInputImageNodeIds: [],
            inputImageNodeIdByIndex: {},
            promptByNodeId: { 'gen-new': '重新设计一张新成品' },
            promptNodeIdsThisTurn: ['gen-new'],
        };
        expect(isTargetReferencePlanReady(state, 'gen-new', emptyContext, newAttachmentPlan)).toBe(false);
    });

    it('auto-connects all planned refs for a single-output poster, not only existing edges', () => {
        const planned = [
            { nodeId: 'ref-1', role: 'primary' as const },
            { nodeId: 'ref-2', role: 'primary' as const },
        ];
        expect(
            resolveWantedGenerationReferenceLinks({
                plannedLinks: planned,
                existingLinks: [],
                splitOutputs: false,
            }),
        ).toEqual(planned);
        expect(
            resolveWantedGenerationReferenceLinks({
                plannedLinks: planned,
                existingLinks: [],
                splitOutputs: true,
            }),
        ).toEqual([]);
    });

});

describe('normalizeReferenceConnectOrder', () => {
    const normalize = (payload: Record<string, unknown>, byIndex: Record<number, string> = {}): Record<string, unknown> => {
        const context: AgentNodeIdContext = {
            createdNodeIds: [],
            createdGenNodeIds: [],
            createdInputImageNodeIds: Object.values(byIndex),
            inputImageNodeIdByIndex: byIndex,
            promptByNodeId: {},
            promptNodeIdsThisTurn: [],
        };
        const state = mockState();
        return normalizeReferenceConnectOrder('connect_multi_refs', payload, context, state);
    };

    it('reorders fromNodes to attachment order when the model connected style-first', () => {
        // 模型先连海报（参考图2）再连黑猫（参考图1）：@1 会变成海报，与画布参考图1=黑猫错位
        const next = normalize(
            { to: 'gen-1', fromNodes: ['poster-node', 'cat-node'] },
            { 1: 'cat-node', 2: 'poster-node' },
        );
        expect(next).toEqual({ to: 'gen-1', fromNodes: ['cat-node', 'poster-node'] });
    });

    it('leaves already-ordered fromNodes untouched', () => {
        const payload = { to: 'gen-1', fromNodes: ['cat-node', 'poster-node'] };
        const next = normalize(payload, { 1: 'cat-node', 2: 'poster-node' });
        expect(next).toBe(payload);
    });

    it('keeps non-reference nodes in original order after known references', () => {
        const next = normalize(
            { to: 'gen-1', fromNodes: ['poster-node', 'helper-node', 'cat-node'] },
            { 1: 'cat-node', 2: 'poster-node' },
        );
        expect(next).toEqual({ to: 'gen-1', fromNodes: ['cat-node', 'poster-node', 'helper-node'] });
    });

    it('normalizes nested batch_actions connect rows', () => {
        const context: AgentNodeIdContext = {
            createdNodeIds: [],
            createdGenNodeIds: [],
            createdInputImageNodeIds: ['cat-node', 'poster-node'],
            inputImageNodeIdByIndex: { 1: 'cat-node', 2: 'poster-node' },
            promptByNodeId: {},
            promptNodeIdsThisTurn: [],
        };
        const batch = {
            actions: [
                { action: 'create_node', payload: { type: 'gen-image' } },
                { action: 'connect_multi_refs', payload: { to: 'gen-1', fromNodes: ['poster-node', 'cat-node'] } },
                { action: 'run_generation', payload: { nodeId: 'gen-1' } },
            ],
        };
        const next = normalizeReferenceConnectOrder('batch_actions', batch, context, mockState());
        const rows = (next as { actions: Array<Record<string, unknown>> }).actions;
        expect(rows[1]).toEqual({
            action: 'connect_multi_refs',
            payload: { to: 'gen-1', fromNodes: ['cat-node', 'poster-node'] },
        });
    });

});

describe('split-output reference ownership (UI vs character)', () => {
    const splitPlan = {
        current: [
            { imageIndex: 1, role: 'style' as const, note: '图1用于独立 UI 成品' },
            { imageIndex: 2, role: 'character' as const, note: '图2用于角色成品' },
            { imageIndex: 3, role: 'supplementary' as const, note: '图3用于角色成品背景/材质' },
        ],
        needsPreviousCharacter: false,
        singleOutputByDefault: false,
        reason: '拆分',
    };

    function refState(connections: Array<{ from: string; to: string; referenceRole?: string }>): SafeCanvasAgentState {
        return {
            ...mockState(),
            nodes: [
                ...mockState().nodes,
                { id: 'ref-1', type: 'input-image', nodeName: '参考图1', x: 0, y: 0, width: 100, height: 100, hasMedia: true },
                { id: 'ref-2', type: 'input-image', nodeName: '参考图2', x: 0, y: 0, width: 100, height: 100, hasMedia: true },
                { id: 'ref-3', type: 'input-image', nodeName: '参考图3', x: 0, y: 0, width: 100, height: 100, hasMedia: true },
                { id: 'gen-1', type: 'gen-image', nodeName: '角色成品', x: 0, y: 0, width: 100, height: 100 },
            ],
            connections: connections.map((c) => ({ id: `c-${c.from}-${c.to}`, ...c })),
        };
    }

    function splitContext(promptByNodeId: Record<string, string>): AgentNodeIdContext {
        return {
            createdNodeIds: ['ref-1', 'ref-2', 'ref-3', 'gen-1'],
            createdGenNodeIds: ['gen-1'],
            createdInputImageNodeIds: ['ref-1', 'ref-2', 'ref-3'],
            inputImageNodeIdByIndex: { 1: 'ref-1', 2: 'ref-2', 3: 'ref-3' },
            promptByNodeId,
            promptNodeIdsThisTurn: Object.keys(promptByNodeId),
        };
    }

    it('classifies split targets by prompt content', () => {
        expect(classifySplitTargetGroup('设计一张原创游戏角色资料卡UI，绿幕背景悬浮卡片式界面，不出现人物头像')).toBe('ui');
        expect(classifySplitTargetGroup('生成第二张独立人物参考图，角色幽灵骑士，背景与材质参考蓝色3D展示画面')).toBe('character');
        expect(classifySplitTargetGroup('')).toBeNull();
        expect(classifySplitTargetGroup('普通描述没有明确分组')).toBeNull();
    });

    it('character node is ready with only character+supplementary refs (no UI ref required)', () => {
        // 角色节点只连了图2+图3（图1 是 UI 参考，本就不该连）：修复前会卡 reference_plan_incomplete
        const state = refState([
            { from: 'ref-2', to: 'gen-1', referenceRole: 'character' },
            { from: 'ref-3', to: 'gen-1', referenceRole: 'supplementary' },
        ]);
        const context = splitContext({ 'gen-1': '生成第二张独立人物参考图，角色幽灵骑士；@2 角色特征；@3 蓝色3D背景与材质' });
        expect(
            isTargetReferencePlanReady(state, 'gen-1', context, splitPlan),
        ).toBe(true);
    });

    it('UI node is ready with only the style ref connected', () => {
        const state = refState([
            { from: 'ref-1', to: 'gen-1', referenceRole: 'style' },
        ]);
        const context = splitContext({ 'gen-1': '设计原创角色资料卡UI，绿幕背景，@1 界面布局，不出现人物' });
        expect(
            isTargetReferencePlanReady(state, 'gen-1', context, splitPlan),
        ).toBe(true);
    });

    it('character node stays not-ready when its own refs are missing', () => {
        const state = refState([{ from: 'ref-2', to: 'gen-1', referenceRole: 'character' }]);
        const context = splitContext({ 'gen-1': '角色成品：@2 角色特征；@3 背景材质' });
        expect(
            isTargetReferencePlanReady(state, 'gen-1', context, splitPlan),
        ).toBe(false);
    });

    it('filters character/supplementary refs out of a UI target connect call', () => {
        const state = refState([]);
        const context = splitContext({ 'gen-ui': '设计原创角色资料卡UI，绿幕背景卡片式界面，不出现人物头像' });
        const payload = { to: 'gen-ui', fromNodes: ['ref-1', 'ref-2', 'ref-3'] };
        const filtered = filterConnectRefsToOwnGroup('connect_multi_refs', payload, context, state, splitPlan);
        expect(filtered).toEqual({ to: 'gen-ui', fromNodes: ['ref-1'] });
    });

    it('keeps character+supplementary refs for a character target and drops the UI ref', () => {
        const state = refState([]);
        const context = splitContext({ 'gen-char': '生成第二张独立人物参考图，角色幽灵骑士，蓝色3D背景与材质' });
        const payload = { to: 'gen-char', fromNodes: ['ref-1', 'ref-2', 'ref-3'] };
        const filtered = filterConnectRefsToOwnGroup('connect_multi_refs', payload, context, state, splitPlan);
        expect(filtered).toEqual({ to: 'gen-char', fromNodes: ['ref-2', 'ref-3'] });
    });

    it('does not filter when the target prompt is ambiguous (UI vs character tie)', () => {
        const state = refState([]);
        const context = splitContext({ 'gen-x': '这里既说UI又说角色，难以判断分组' });
        const payload = { to: 'gen-x', fromNodes: ['ref-1', 'ref-2', 'ref-3'] };
        expect(
            filterConnectRefsToOwnGroup('connect_multi_refs', payload, context, state, splitPlan),
        ).toBe(payload);
    });

    it('filters nested batch connect rows by target group', () => {
        const state = refState([]);
        const context = splitContext({ 'gen-ui': '绿幕卡片式UI界面设计' });
        const batch = {
            actions: [
                { action: 'create_node', payload: { type: 'gen-image' } },
                { action: 'connect_multi_refs', payload: { to: 'gen-ui', fromNodes: ['ref-1', 'ref-2'] } },
            ],
        };
        const next = filterConnectRefsToOwnGroup('batch_actions', batch, context, state, splitPlan);
        const rows = (next as { actions: Array<Record<string, unknown>> }).actions;
        expect(rows[1]).toEqual({
            action: 'connect_multi_refs',
            payload: { to: 'gen-ui', fromNodes: ['ref-1'] },
        });
    });

});

describe('injectCanvasLegacyReferencePlan', () => {
    it('模式切换后仍使用启动时选择，不误用旧编号参考，也不截掉第五张', () => {
        const state = mockState();
        const ids = ['role', 'pet', 'poster', 'detail', 'logo'];
        state.nodes = [
            { ...state.nodes[0], id: 'old', nodeName: '参考图1' },
            ...ids.map((id) => ({ ...state.nodes[0], id, nodeName: id })),
        ];
        state.selectedNodeIds = ['old'];
        const plan = resolveChatAgentReferencePlan('使用所选参考制作海报', 0);
        injectCanvasLegacyReferencePlan({ plan, state, generationIntent: true, chatImageCount: 0, canvasReferenceNodeIds: ids });
        expect(plan.current.map((item) => item.nodeId)).toEqual(ids);
        expect(isTargetReferencePlanReady(state, 'result', undefined, plan)).toBe(false);
        state.connections = ids.map((from) => ({ from, to: 'result' }));
        expect(isTargetReferencePlanReady(state, 'result', undefined, plan)).toBe(true);
    });
    it('injects canvas reference nodes when no attachments and generation intent', () => {
        const state = mockState();
        state.nodes = [
            { ...state.nodes[0], id: 'r1', nodeName: '参考图1' },
            { ...state.nodes[0], id: 'r2', nodeName: '参考图2' },
        ];
        const plan = resolveChatAgentReferencePlan('重新设计一下', 0);
        const count = injectCanvasLegacyReferencePlan({
            plan,
            state,
            generationIntent: true,
            chatImageCount: 0,
        });
        expect(count).toBe(2);
        expect(plan.current.map((i) => i.imageIndex)).toEqual([1, 2]);
        expect(plan.current[0]).toMatchObject({ role: 'primary', nodeId: 'r1' });
        expect(plan.current[1]).toMatchObject({ nodeId: 'r2' });
        expect(plan.reason).toContain('历史参考');
    });

    it('does not inject when attachments exist, plan already has refs, or not generation intent', () => {
        const state = mockState();
        state.nodes = [{ ...state.nodes[0], id: 'r1', nodeName: '参考图1' }];
        const planWithAttachment = resolveChatAgentReferencePlan('按这个设计', 1);
        expect(
            injectCanvasLegacyReferencePlan({ plan: planWithAttachment, state, generationIntent: true, chatImageCount: 1 }),
        ).toBe(0);
        const planWithExisting: ReturnType<typeof resolveChatAgentReferencePlan> = {
            current: [{ imageIndex: 1, role: 'primary', note: 'x' }],
            needsPreviousCharacter: false,
            singleOutputByDefault: true,
            reason: '已有',
        };
        expect(
            injectCanvasLegacyReferencePlan({ plan: planWithExisting, state, generationIntent: true, chatImageCount: 0 }),
        ).toBe(0);
        const planNoIntent = resolveChatAgentReferencePlan('这张图里有什么', 0);
        expect(
            injectCanvasLegacyReferencePlan({ plan: planNoIntent, state, generationIntent: false, chatImageCount: 0 }),
        ).toBe(0);
    });

    it('skips nodes without numbered names and dedupes duplicate indices', () => {
        const state = mockState();
        state.nodes = [
            { ...state.nodes[0], id: 'plain', nodeName: '参考' },
            { ...state.nodes[0], id: 'r1a', nodeName: '参考图1' },
            { ...state.nodes[0], id: 'r1b', nodeName: '参考图1-副本' },
            { ...state.nodes[0], id: 'r3', nodeName: '参考图3' },
        ];
        const plan = resolveChatAgentReferencePlan('继续优化', 0);
        const count = injectCanvasLegacyReferencePlan({
            plan,
            state,
            generationIntent: true,
            chatImageCount: 0,
        });
        expect(count).toBe(2);
        expect(plan.current.map((i) => i.imageIndex)).toEqual([1, 3]);
        expect(plan.current.map((i) => i.nodeId)).toEqual(['r1a', 'r3']);
    });

    it('falls back to unnamed canvas images with media when no 参考图N names exist', () => {
        const state = mockState();
        state.nodes = [
            { ...state.nodes[0], id: 'role', nodeName: 'role_male_01', hasMedia: true },
            { ...state.nodes[0], id: 'pet', nodeName: 'pet_3201', hasMedia: true },
            { ...state.nodes[0], id: 'poster', nodeName: 'AdXray海报', type: 'preview', hasMedia: true },
            { ...state.nodes[0], id: 'empty', nodeName: '空槽', hasMedia: false },
        ];
        const plan = resolveChatAgentReferencePlan('按画布素材做三张海报', 0);
        const count = injectCanvasLegacyReferencePlan({
            plan,
            state,
            generationIntent: true,
            chatImageCount: 0,
        });
        expect(count).toBe(3);
        expect(plan.current.map((i) => i.nodeId)).toEqual(['role', 'pet', 'poster']);
        expect(plan.current.map((i) => i.imageIndex)).toEqual([1, 2, 3]);
    });

    it('prefers selected unnamed canvas images over the rest', () => {
        const state = mockState();
        state.selectedNodeIds = ['pet', 'poster'];
        state.nodes = [
            { ...state.nodes[0], id: 'role', nodeName: 'role_male_01', hasMedia: true },
            { ...state.nodes[0], id: 'pet', nodeName: 'pet_3201', hasMedia: true },
            { ...state.nodes[0], id: 'poster', nodeName: '风格海报', hasMedia: true },
        ];
        const plan = resolveChatAgentReferencePlan('用选中素材生成', 0);
        const count = injectCanvasLegacyReferencePlan({
            plan,
            state,
            generationIntent: true,
            chatImageCount: 0,
        });
        expect(count).toBe(2);
        expect(plan.current.map((i) => i.nodeId)).toEqual(['pet', 'poster']);
    });

});

describe('成品提示词隔离', () => {
    afterEach(() => vi.unstubAllGlobals());
    it.each([true, false])('参考连线成功=%s 时，仅全部成功才提交生成', async (connectSucceeds) => {
        vi.stubGlobal('window', { setTimeout });
        const state = mockState();
        const ids = ['role', 'pet', 'style'];
        const prompt = '暖黄色竖版海报，棕发蓝眼少年抱着绿尾精灵，粗黑描边、白色贴纸边缘，左上角标题“这岛有幻兽”，右下角黄色圆形装饰，不出现账号。';
        state.nodes = [
            ...ids.map((id) => ({ ...state.nodes[0], id })),
            { ...state.nodes[0], id: 'result', type: 'gen-image', hasMedia: false, promptPreview: prompt },
        ];
        const plan = resolveChatAgentReferencePlan('按所选素材制作一张海报', 0);
        injectCanvasLegacyReferencePlan({ plan, state, generationIntent: true, chatImageCount: 0, canvasReferenceNodeIds: ids });
        const context = createAgentNodeIdContext();
        context.createdGenNodeIds.push('result');
        context.promptByNodeId.result = prompt;
        const executeAction = vi.fn(async (message: { action: string; payload: Record<string, unknown> }) => {
            if (message.action === 'connect_nodes') {
                if (!connectSucceeds) return { ok: false, error: '测试连线失败' };
                state.connections.push({ from: String(message.payload.from), to: String(message.payload.to) });
            }
            return { ok: true, nodeId: 'result', ...(message.action === 'run_generation' ? { submittedNodeIds: ['result'] } : {}) };
        });
        const runtime = {
            loopMode: 'execute', referencePlan: plan, userText: '按所选素材制作一张海报', referenceAnalysisComplete: () => true,
        } as NonNullable<Parameters<typeof executeAgentTool>[12]>;
        const result = await executeAgentTool(
            { getState: () => state, getCapabilities: () => caps, executeAction },
            'execute_canvas_action', { action: 'run_generation', payload: { nodeId: 'result' } },
            genPrefs, '', '', undefined, 'test-submit', undefined, context, undefined, undefined, runtime,
        );
        const calls = executeAction.mock.calls.map(([message]) => message);
        if (!connectSucceeds) {
            expect(result.ok).toBe(false);
            expect(result.content).toContain('reference_plan_incomplete');
            expect(calls.some((message) => message.action === 'run_generation')).toBe(false);
            return;
        }
        expect(result.ok).toBe(true);
        expect(state.connections.map((line) => line.from)).toEqual(ids);
        expect(calls.at(-1)).toMatchObject({ action: 'run_generation', payload: { nodeId: 'result', prompt } });
        expect(calls.filter((message) => message.action === 'run_generation')).toHaveLength(1);
    });
    it('实际工具入口拒绝计划提示词，不调用画布提交', async () => {
        const executeAction = vi.fn();
        const result = await executeAgentTool(
            { getState: mockState, getCapabilities: () => caps, executeAction },
            'execute_canvas_action',
            { action: 'run_generation', payload: { nodeId: 'result', prompt: '计划：先创建三张成品节点，再接入参考，写入提示词并提交生成。' } },
            genPrefs, '', '',
        );
        expect(result.ok).toBe(false);
        expect(result.content).toContain('generation_prompt_template_boilerplate');
        expect(executeAction).not.toHaveBeenCalled();
    });
    it('blocks gen_image until the Skill direction is chosen', async () => {
        const executeAction = vi.fn();
        const runtime = {
            loopMode: 'execute',
            userText: '帮我设计一个海报',
            skillDirectionGateActive: true,
            skillDirectionResolved: false,
            hasResolvedChoice: false,
        } as NonNullable<Parameters<typeof executeAgentTool>[12]>;
        const result = await executeAgentTool(
            { getState: mockState, getCapabilities: () => caps, executeAction },
            'execute_canvas_action',
            { action: 'gen_image', payload: { prompt: '3:4竖版封面，主标题放上方留白。' } },
            genPrefs, '', '', undefined, 'skill-early-gen', undefined, undefined, undefined, undefined, runtime,
        );
        expect(result.ok).toBe(false);
        expect(result.content).toContain('skill_direction_required');
        expect(executeAction).not.toHaveBeenCalled();
    });
    it('无附件或参考计划为空也不能把执行计划提交绘画', () => {
        const text = '计划：复用海报风格、少年角色和精灵三份参考，先创建三张成品节点，再统一接入参考、写入完整画面提示并提交生成。';
        expect(isAgentExecutionPlanPrompt(text)).toBe(true);
        expect(isUsableAnalyzedGenerationPrompt(text)).toBe(false);
        expect(harvestAgentFallbackPrompt({ assistantText: text })).toBe('');
        expect(isUsableAnalyzedGenerationPrompt('暖黄色竖版海报，棕发少年抱着绿色精灵，粗黑描边，底部白色纸片印着“这岛有幻兽”。')).toBe(true);
        const dump = '图1名称：黑猫\n建议职责：主要-主体\n主要任务：画布桌宠海报';
        expect(isUsableAnalyzedGenerationPrompt(dump, '帮我设计一个海报', undefined, dump, { skillBound: true })).toBe(false);
        expect(isUsableAnalyzedGenerationPrompt(
            '3:4竖版封面，主标题放上方留白，主视觉只占下半，奶油黄底。',
            '帮我设计一个海报',
            undefined,
            dump,
            { skillBound: true },
        )).toBe(true);
    });
    it('run_generation 缺 prompt 时从助手编号设计稿回填并发送', async () => {
        vi.stubGlobal('window', { setTimeout });
        const state = mockState();
        const prompt = '竖版潮玩海报，金色天马主体，电弧飞溅，粗黑描边，底部标题雷电天马。';
        state.nodes = [
            { ...state.nodes[0], id: 'ref', type: 'input-image', hasMedia: true },
            { ...state.nodes[0], id: 'g2', type: 'gen-image', hasMedia: false },
        ];
        state.connections = [{ from: 'ref', to: 'g2' }];
        const context = createAgentNodeIdContext();
        context.createdGenNodeIds.push('g1', 'g2', 'g3');
        const executeAction = vi.fn(async (message: { action: string; payload: Record<string, unknown> }) => {
            if (message.action === 'update_node' && message.payload.prompt) {
                const node = state.nodes.find((n) => n.id === message.payload.nodeId);
                if (node) node.promptPreview = String(message.payload.prompt);
            }
            return {
                ok: true,
                nodeId: 'g2',
                ...(message.action === 'run_generation' ? { submittedNodeIds: ['g2'] } : {}),
            };
        });
        const runtime = {
            loopMode: 'execute',
            userText: '做三张海报',
            assistantText: `1. 飞碟磁怪海报\n竖版潮玩，磁怪飞碟主体，粗黑描边。\n\n2. ${prompt}\n\n3. 蝎兽海报\n竖版潮玩，圣装蝎兽主体，金属甲壳。`,
            referenceAnalysisComplete: () => true,
        } as NonNullable<Parameters<typeof executeAgentTool>[12]>;
        const result = await executeAgentTool(
            { getState: () => state, getCapabilities: () => caps, executeAction },
            'execute_canvas_action',
            { action: 'run_generation', payload: { nodeId: 'g2' } },
            genPrefs, '', '', undefined, 'test-harvest-run', undefined, context, undefined, undefined, runtime,
        );
        expect(result.ok).toBe(true);
        const update = executeAction.mock.calls.map(([message]) => message)
            .find((message) => message.action === 'update_node');
        expect(String(update?.payload.prompt || '')).toContain('金色天马');
        expect(executeAction.mock.calls.some(([message]) => message.action === 'run_generation')).toBe(true);
    });

    it('splits numbered assistant designs into per-node prompts', () => {
        const sections = splitAssistantDesignPrompts(
            '1. 飞碟磁怪海报\n竖版潮玩，磁怪飞碟主体，粗黑描边。\n\n2. 雷电天马海报\n竖版潮玩，金色天马主体，电弧飞溅。',
        );
        expect(sections).toHaveLength(2);
        expect(sections[0]).toContain('磁怪飞碟');
        expect(sections[1]).toContain('金色天马');
        const context = { createdGenNodeIds: ['a', 'b'], promptByNodeId: {}, promptNodeIdsThisTurn: [] } as AgentNodeIdContext;
        expect(harvestAgentFallbackPrompt({
            nodeId: 'b',
            nodeIdContext: context,
            assistantText: sections.map((part, index) => `${index + 1}. ${part}`).join('\n\n'),
            allowUserTextFallback: false,
        })).toContain('金色天马');
    });

    it('当前节点缺少提示词时不借用另一张或整批说明', () => {
        const prompt = '暖黄色海报，少年站在左侧，精灵站在右侧，底部标题“启程”。';
        const context = { promptByNodeId: { first: prompt }, promptNodeIdsThisTurn: ['first'] } as AgentNodeIdContext;
        expect(harvestAgentFallbackPrompt({ nodeId: 'second', nodeIdContext: context, assistantText: prompt, allowUserTextFallback: false })).toBe('');
        expect(harvestAgentFallbackPrompt({ nodeId: 'first', nodeIdContext: context })).toBe(prompt);
    });
});
