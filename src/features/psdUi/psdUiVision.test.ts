import { describe, expect, it } from 'vitest';
import { DEFAULT_PSD_UI_RULES, type PsdStructure, type PsdUiArtboard } from './psdUi';
import {
    applySuggestionsToOverrides,
    buildCompactLayerDigest,
    buildUnityUiVisionPrompt,
    clearAiOverrides,
    parseAiSuggestions,
} from './psdUiVision';

const ab: PsdUiArtboard = {
    id: 8227,
    name: 'y_英雄详情_天赋_芯片',
    bbox: [1700, 0, 2450, 1624],
    canvas: [750, 1624],
    scale: 1,
    preview: 'artboard_8227.png',
};

const structure: PsdStructure = {
    psd: 'hero.psd',
    canvas: [2450, 1624],
    dpi: 72,
    artboards: [ab],
    tree: [
        {
            id: 8227,
            name: 'y_英雄详情_天赋_芯片',
            kind: 'artboard',
            visible: true,
            bbox: [1700, 0, 2450, 1624],
            opacity: 1,
            children: [
                { id: 7965, name: 'Blackshade', kind: 'solidcolorfill', visible: true, bbox: [0, 0, 2450, 1624], opacity: 0.8, solidColor: '#000000CC' },
                { id: 7973, name: '底框', kind: 'group', visible: true, bbox: [1722, 185, 2440, 1383], opacity: 1, children: [] },
                { id: 8087, name: '隐藏草稿', kind: 'group', visible: false, bbox: [1750, 990, 2390, 1420], opacity: 1, children: [] },
            ],
        },
    ],
};

describe('psdUiVision', () => {
    it('builds compact artboard-local layer digest skipping hidden layers', () => {
        const { digest, validIds } = buildCompactLayerDigest(structure, ab);
        expect(digest).toContain('id=7965 [solidcolorfill] "Blackshade" (0,0 750x1624) color=#000000CC');
        expect(digest).toContain('id=7973 [group] "底框" (22,185 718x1198)');
        expect(digest).not.toContain('隐藏草稿');
        expect(validIds.has(7973)).toBe(true);
    });

    it('parses fenced LLM JSON with comments, #IDs, trailing commas, and rejects hallucinated IDs', () => {
        const { validIds } = buildCompactLayerDigest(structure, ab);
        const raw = [
            '<think>先分析一下 {底框} 和遮罩</think>',
            '以下是分析结果：',
            '```json',
            '{',
            '  "summary": "弹窗底框建议九宫格，遮罩免切图。",',
            '  "suggestions": [',
            '    // 主底框',
            '    {"layerId": "#7973", "action": "9s", "nineSlice": [40, 80, 40, 40], "name": "Bg_ChipDialog", "file": "Bg_ChipDialog.png", "anchor": "CENTER", "reason": "弹窗主底框"},',
            '    {"layerId": "id=7965", "action": "solid", "anchor": "stretch", "reason": "半透明黑色遮罩"},',
            '    {"layerId": 999999, "action": "skip", "reason": "不存在的幻觉ID"},',
            '  ]',
            '}',
            '```',
        ].join('\n');
        const res = parseAiSuggestions(raw, validIds);
        expect(res.summary).toContain('弹窗底框');
        expect(res.suggestions).toHaveLength(2);
        expect(res.suggestions[0]).toMatchObject({
            layerId: 7973,
            category: 'nineSlice',
            nineSlice: [40, 80, 40, 40],
            file: 'bg_chipdialog',
            anchor: 'center',
        });
        expect(res.suggestions[1]).toMatchObject({
            layerId: 7965,
            category: 'solid',
            action: 'solid',
            anchor: 'stretch',
        });
    });

    it('salvages completed suggestions even when LLM output is truncated mid-JSON', () => {
        const { validIds } = buildCompactLayerDigest(structure, ab);
        const truncated = [
            '```json',
            '{"summary": "已识别核心底框", "suggestions": [',
            '  {"layerId": 7973, "action": "9s", "nineSlice": "auto", "name": "Bg_Dialog", "reason": "圆角底框"},',
            '  {"layerId": 7965, "action": "sol',
        ].join('\n');
        const res = parseAiSuggestions(truncated, validIds);
        expect(res.summary).toBe('已识别核心底框');
        expect(res.suggestions).toHaveLength(1);
        expect(res.suggestions[0].layerId).toBe(7973);
    });

    it('applies selected AI suggestions and clears only AI entries on undo', () => {
        const { validIds } = buildCompactLayerDigest(structure, ab);
        const res = parseAiSuggestions(JSON.stringify({
            summary: 'ok',
            suggestions: [
                { layerId: 7973, action: '9s', nineSlice: 'auto', name: 'Bg_Dialog', reason: '九宫格' },
                { layerId: 7965, action: 'solid', reason: '纯色' },
            ],
        }), validIds);

        const initial = { '100': { name: 'ManualBtn', source: 'manual' as const } };
        const applied = applySuggestionsToOverrides(initial, res.suggestions, new Set([7973]));
        expect(applied['7973']).toMatchObject({ name: 'Bg_Dialog', nineSlice: 'auto', source: 'ai' });
        expect(applied['7965']).toBeUndefined();

        const undone = clearAiOverrides(applied);
        expect(undone['7973']).toBeUndefined();
        expect(undone['100']).toEqual({ name: 'ManualBtn', source: 'manual' });
    });

    it('includes Unity sizing rules in vision prompt', () => {
        const { digest } = buildCompactLayerDigest(structure, ab);
        const prompt = buildUnityUiVisionPrompt({
            plan: { psd: 'hero.psd', canvas: [2450, 1624], nodes: [], warnings: [] },
            artboard: ab,
            rules: DEFAULT_PSD_UI_RULES,
            layerDigest: digest,
            userInstruction: '只留一张卡片模板',
        });
        expect(prompt).toContain('750×1334');
        expect(prompt).toContain('4px压缩对齐：开启');
        expect(prompt).toContain('只留一张卡片模板');
    });
});
