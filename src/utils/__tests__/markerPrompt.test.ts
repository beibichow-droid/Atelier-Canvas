import { describe, expect, it } from 'vitest';
import {
    buildMarkerPrompt,
    isMarkerPlaceholderLabel,
    resolveMarkerInstruction,
} from '../markerMask';
import type { ImageMarker } from '../../types';

function marker(partial: Partial<ImageMarker>): ImageMarker {
    return {
        id: 'm1',
        x: 20,
        y: 30,
        label: '未分析',
        color: '#3b82f6',
        createdAt: 1,
        activeLevel: 'detail',
        mainLabel: '图片',
        partLabel: '部件',
        detailLabel: '未分析',
        isAnalyzing: false,
        ...partial,
    };
}

describe('marker prompt', () => {
    it('把 detailLabel 当作用户提示词，即使 label 仍是未分析', () => {
        const m = marker({ detailLabel: '把眼睛改成绿色' });
        expect(isMarkerPlaceholderLabel(m.label)).toBe(true);
        expect(resolveMarkerInstruction(m)).toBe('把眼睛改成绿色');
        const prompt = buildMarkerPrompt([m], 1000, 800);
        expect(prompt).toContain('把眼睛改成绿色');
        expect(prompt).not.toMatch(/细节: 未分析/);
    });

    it('只有打点没有自定义文案时仍生成局部修改指令', () => {
        const prompt = buildMarkerPrompt([marker({})], 1000, 800);
        expect(prompt.trim()).not.toBe('');
        expect(prompt).toContain('请根据蒙版白色区域进行局部修改');
    });

    it('分析中的标记不进入提示词', () => {
        const prompt = buildMarkerPrompt([marker({ isAnalyzing: true, detailLabel: 'x' })], 1000, 800);
        expect(prompt).toBe('');
    });
});
