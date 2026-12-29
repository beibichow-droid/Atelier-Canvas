import { describe, expect, it } from 'vitest';
import {
    collectResolvedAxesFromBrief,
    deriveContractAxes,
    formatAskRejectionInstruction,
    formatConstraintSourceRule,
    qualifyCanvasAgentAsk,
    renderAlreadyDecidedBlock,
    renderReferenceContractBlock,
} from '../chatAgentAskQualify';

describe('chatAgentAskQualify', () => {
    it('refuses questions without rationale or about a pinned axis', () => {
        const resolved = collectResolvedAxesFromBrief({
            userText: '做 3 张 1:1 的咖啡门店物料',
        });
        expect(resolved.map((item) => item.axis)).toEqual(expect.arrayContaining(['count', 'ratio']));
        const decision = qualifyCanvasAgentAsk({
            resolvedAxes: resolved,
            questions: [
                { question: '要几张？', rationale: '', axis: 'count' },
                { question: '要几张？', rationale: '决定生成次数', axis: 'count' },
                { question: '锁哪一层风格？', rationale: '答案会改变每张提示词里锁的轴', axis: 'style-lock' },
            ],
        });
        expect(decision.rejected.map((item) => item.reason)).toEqual(['no-rationale', 'axis-resolved']);
        expect(decision.accepted.map((item) => item.axis)).toEqual(['style-lock']);
        expect(decision.accepted[0]?.options?.some((item) => item.label === '其他…')).toBeFalsy();
        expect(formatAskRejectionInstruction(decision.rejected)).toContain('Do not ask');
        expect(formatAskRejectionInstruction(decision.rejected, { inquire: true })).toContain('ask_user_choice');
        expect(formatAskRejectionInstruction(decision.rejected, { inquire: true })).toContain('已在内部定稿');
    });

    it('renders already-decided with sources and splits lock/release in one sentence', () => {
        const axes = collectResolvedAxesFromBrief({
            userText: '用店里那套颜色做 3 张',
            pixelFacts: '沿用咖啡棕、米白的色值与用途分工，不绑定此版面排版。',
        });
        const block = renderAlreadyDecidedBlock(axes);
        expect(block).toContain('count = 3');
        expect(block).toContain('from the request');
        expect(deriveContractAxes('沿用咖啡棕、米白的色值与用途分工，不绑定此版面排版。')).toEqual({
            locks: ['palette'],
            releases: ['layout'],
        });
        expect(deriveContractAxes('必须保持字号层级；标题可沿用优雅衬线气质')).toEqual({
            locks: ['typography'],
            releases: [],
        });
        expect(renderReferenceContractBlock(axes)).toContain('locks: palette');
        expect(renderReferenceContractBlock(axes)).toContain('releases: layout');
        expect(formatConstraintSourceRule()).toContain('inferred');
    });

    it('lets inquire show a question even without rationale', () => {
        const decision = qualifyCanvasAgentAsk({
            requireRationale: false,
            questions: [{ question: '三种邀请函分别偏哪一种气质？', axis: 'variant-direction' }],
        });
        expect(decision.accepted).toHaveLength(1);
        expect(decision.rejected).toHaveLength(0);
    });

    it('lets a vague brief ask, and refuses re-asking a specific brief', () => {
        const vague = collectResolvedAxesFromBrief({ userText: '帮我做一套咖啡品牌视觉' });
        expect(vague.map((item) => item.axis)).not.toEqual(expect.arrayContaining(['count', 'ratio']));
        expect(qualifyCanvasAgentAsk({
            resolvedAxes: vague,
            questions: [{
                question: '这套视觉先落在哪一类物料上？',
                rationale: '交付物种类会改变后面每张的职责和画幅',
                axis: 'deliverable-kind',
            }],
        }).accepted).toHaveLength(1);

        const specific = collectResolvedAxesFromBrief({ userText: '做 3 张 1:1 的咖啡门店物料' });
        expect(qualifyCanvasAgentAsk({
            resolvedAxes: specific,
            questions: [
                { question: '要几张？', rationale: '决定生成次数', axis: 'count' },
                { question: '什么比例？', rationale: '决定画幅', axis: 'ratio' },
            ],
        }).accepted).toHaveLength(0);
    });

    it('pins user-set ratio and skips platform unless the user mentioned it', () => {
        const axes = collectResolvedAxesFromBrief({
            userText: '给这台折叠屏做一套电商详情页',
            prefsRatio: '9:16',
        });
        expect(axes.map((item) => item.axis)).toEqual(expect.arrayContaining(['ratio', 'platform']));
        expect(axes.find((item) => item.axis === 'ratio')?.value).toBe('9:16');
        expect(qualifyCanvasAgentAsk({
            requireRationale: false,
            resolvedAxes: axes,
            questions: [
                { question: '这套详情页用什么画幅？', axis: 'ratio' },
                { question: '主要投放淘宝还是天猫？', axis: 'platform' },
                { question: '这台折叠屏首屏先打铰链工艺还是哈苏影像？', axis: 'selling-point' },
            ],
        }).accepted.map((item) => item.axis)).toEqual(['selling-point']);
    });

    it('rejects canned 详情页 scripts and keeps a product-specific professional question', () => {
        const canned = qualifyCanvasAgentAsk({
            requireRationale: false,
            questions: [
                { question: '详情页的模块与张数怎么定？', axis: 'pages' },
                { question: '画面里的文案怎么处理？', axis: 'copy' },
            ],
        });
        expect(canned.accepted).toHaveLength(0);
        expect(canned.rejected.map((item) => item.reason)).toEqual(['generic-script', 'generic-script']);
        expect(formatAskRejectionInstruction(canned.rejected)).toContain('canned scripts');

        const grounded = qualifyCanvasAgentAsk({
            requireRationale: false,
            questions: [{
                question: '这台一加旗舰的首屏用圆形影像模组特写，还是整机 3/4 侧面？',
                axis: 'hero-shot',
            }],
        });
        expect(grounded.accepted).toHaveLength(1);
    });

    it('does not lock style from 极简/高端 so inquire can still show a choice card', () => {
        const vibe = collectResolvedAxesFromBrief({
            userText: '帮我在设计一套极简的那种 白色的那种',
        });
        expect(vibe.map((item) => item.axis)).not.toEqual(expect.arrayContaining(['style']));
        expect(qualifyCanvasAgentAsk({
            requireRationale: false,
            resolvedAxes: vibe,
            questions: [{
                question: '白色极简这套详情页走纯白留白还是浅灰材质光影？',
                axis: 'style',
            }],
        }).accepted).toHaveLength(1);

        const consistent = collectResolvedAxesFromBrief({
            userText: '给这个产品设计一套电商详情页，我需要风格一致，高端的那种',
        });
        expect(consistent.map((item) => item.axis)).toEqual(expect.arrayContaining(['consistency']));
        expect(consistent.map((item) => item.axis)).not.toEqual(expect.arrayContaining(['style']));
    });
});
