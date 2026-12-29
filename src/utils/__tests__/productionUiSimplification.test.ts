import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('生产界面精简接线', () => {
    it('不恢复旧生产任务卡，保留当前生成结果入口', () => {
        const chat = source('../../components/panels/ChatPanel.tsx');
        expect(chat).not.toMatch(/function ChatAgent(?:ProductionRun|CreativeProject)Card|sketch-chat-agent-plan-task-status/);
        expect(chat).toContain('const generationReceipts = useMemo(');
        expect(chat).toContain('<MessageThumbRow attachments={unreferencedAttachments}');
    });

    it('参考气泡自己处理定位并阻止冒泡，生成卡片仍定位生成结果', () => {
        const chat = source('../../components/panels/ChatPanel.tsx');
        const chip = chat.match(/<button\s+key=\{index\}[\s\S]*?sketch-chat-agent-inline-ref[\s\S]*?<\/button>/)?.[0];
        expect(chip).toContain('type="button"');
        expect(chip).toContain('event.stopPropagation()');
        expect(chip).toContain('getCanvasAtMentionItems?.() || canvasItems');
        expect(chip).toContain('requestCanvasNodeFocus(targetId)');
        expect(chat).toContain('onClick={() => requestCanvasNodeFocus(receipt.nodeId)}');
    });

    it('移除生产框与记录、自动运行界面，但保留运行时和权限审批', () => {
        const overlays = source('../../app/AppFloatingOverlays.tsx');
        expect(overlays).not.toMatch(/<CanvasProduction(?:Zone|HistoryPanel|TriggerPanel|RecipePanel)\b/);
        expect(overlays).toContain('<CanvasProductionTriggerRuntime');
        expect(overlays).toContain('<CanvasAgentRuntimeApproval');
        const nav = source('../../components/Canvas/CanvasProductionCenterNav.tsx');
        expect(nav).not.toMatch(/任务记录|自动运行|常用流程/);
    });

    it('开始界面不再被旧任务状态替代，权限设置仍保留', () => {
        const panel = source('../../components/Canvas/CanvasProductionCenterPanel.tsx');
        expect(panel).toContain('<ProductionStartHome');
        expect(panel).not.toMatch(/production-zone-spin|production-center-run-hero|!run \?/);
        expect(panel).toContain('Local Skill 使用画布');
        expect(panel).toContain('productionRecipeRunRequested');
        expect(panel).toContain('canvasReferenceNodeIds: [...selectedNodeIds]');
        const chatHook = source('../../hooks/useChat.ts');
        expect(chatHook).toContain('preferLatestHistory: options?.canvasReferenceNodeIds === undefined');
        expect(chatHook).toContain('canvasReferenceNodeIds: isolatePetImageGen ? undefined : options?.canvasReferenceNodeIds');
        expect(panel).not.toMatch(/常用流程|useProductionRecipes|openProductionCenter\('recipes'\)/);
        expect(panel).toContain('value={goal}');
        expect(panel).toContain('onGoalChange(event.target.value)');
        expect(panel).toContain("event.key === 'Enter') onStart(goal)");
        expect(panel).toContain('disabled={!goal.trim()}');
    });

    it('生成卡片正文只读，使用精确引用解析并定位结果', () => {
        const chat = source('../../components/panels/ChatPanel.tsx');
        const cards = chat.slice(chat.indexOf('export function ChatAgentGenerationCard'), chat.indexOf('function messageHasOpenAgentChoice'));
        expect(cards).not.toMatch(/onSendChatMessage|生产历史|✓/);
        expect(cards).not.toMatch(/<textarea|contentEditable/);
        expect(cards).toContain('requestCanvasNodeFocus(receipt.nodeId)');
        expect(cards).toContain('receipt.prompt');
        expect(chat).toContain('splitGenerationPromptReferences(prompt, receipt, assets, canvasItems)');
        expect(chat).toContain("from '../../utils/chatAgentGenerationPresentation'");
        expect(chat).not.toMatch(/openProductionRecipePanel|saveProductionRecipeFromRun|saveProductionRecipeFromSkill|存为模板/);
    });
});
