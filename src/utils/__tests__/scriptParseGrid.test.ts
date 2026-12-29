import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { concatAllPrompts, parseScriptParseResult } from '../scriptParse';
import { planScriptParseGrid, SCRIPT_PARSE_GRID_COLS, SCRIPT_PARSE_ORIGIN_GAP_X } from '../scriptParseGrid';

const source = {
    id: 'script-1',
    type: 'script-parse',
    x: 100,
    y: 40,
    width: 420,
    height: 520,
    prompt: '',
    settings: {},
    nodeName: '脚本解析',
} as CanvasNode;

describe('scriptParseGrid', () => {
    const result = concatAllPrompts(parseScriptParseResult(JSON.stringify({
        scriptTitle: '测试剧',
        rows: [
            { shotNo: 1, scene: '开场', shotSize: '全景', cameraMove: '固定', durationSec: 8 },
            { shotNo: 2, scene: '对峙', shotSize: '近景', cameraMove: '缓推', durationSec: 6 },
        ],
        assets: {
            characters: [{ name: '主角', desc: '黑衣' }],
            scenes: [{ name: '大厅' }],
            props: [],
        },
    })));

    it('lays out one gen-image cell per shot to the right of the script node', () => {
        let n = 0;
        const plan = planScriptParseGrid({
            sourceNode: source,
            result,
            mode: 'image',
            generateId: () => `n${++n}`,
            existingNodes: [source],
        });
        expect(plan.nodes).toHaveLength(2);
        expect(plan.nodes.every((node) => node.type === 'gen-image')).toBe(true);
        expect(plan.nodes[0].x).toBe(source.x + source.width + SCRIPT_PARSE_ORIGIN_GAP_X);
        expect(plan.groups[0].name).toContain('分镜图·');
        expect(plan.connections).toHaveLength(0);
        expect(plan.nodes[0].prompt).toContain('开场');
        expect(plan.nodes[0].settings?.scriptParseShotNo).toBe(1);
    });

    it('creates asset cards and video cells from dual-track prompts', () => {
        let n = 0;
        const assets = planScriptParseGrid({
            sourceNode: source,
            result,
            mode: 'assets',
            generateId: () => `a${++n}`,
            existingNodes: [source],
        });
        expect(assets.nodes).toHaveLength(2);
        expect(assets.nodes[0].prompt).toContain('四视图');
        n = 0;
        const videos = planScriptParseGrid({
            sourceNode: source,
            result,
            mode: 'video',
            generateId: () => `v${++n}`,
            existingNodes: [source],
        });
        expect(videos.nodes.every((node) => node.type === 'gen-video')).toBe(true);
        expect(videos.nodes[0].settings?.duration).toBe('8s');
        expect(videos.groups[0].name).toContain('分镜视频组·');
        expect(SCRIPT_PARSE_GRID_COLS).toBe(5);
        n = 0;
        const allDespiteEvent = planScriptParseGrid({
            sourceNode: source,
            result,
            mode: 'assets',
            generateId: () => `e${++n}`,
            existingNodes: [source],
            assetKey: { type: 'click' } as unknown as string,
        });
        expect(allDespiteEvent.nodes).toHaveLength(2);
    });

    it('auto-wires ready asset nodes onto shot generators', () => {
        const wired = {
            ...result,
            rows: result.rows.map((row) => ({
                ...row,
                refs: {
                    characters: [result.assets.characters[0].key],
                    scenes: [result.assets.scenes[0].key],
                    props: [],
                },
            })),
            assets: {
                characters: [{ ...result.assets.characters[0], nodeId: 'char-n', imageUrl: 'https://img/char.png' }],
                scenes: [{ ...result.assets.scenes[0], nodeId: 'scene-n', imageUrl: 'https://img/scene.png' }],
                props: [],
            },
        };
        const existing = [
            source,
            { id: 'char-n', type: 'gen-image' } as CanvasNode,
            { id: 'scene-n', type: 'gen-image' } as CanvasNode,
            {
                id: 'shot-img-1',
                type: 'gen-image',
                content: 'https://img/s1.png',
                settings: { scriptParseGridKind: 'image', scriptParseShotNo: 1 },
            } as CanvasNode,
        ];
        let n = 0;
        const images = planScriptParseGrid({
            sourceNode: source,
            result: wired,
            mode: 'image',
            generateId: () => `g${++n}`,
            existingNodes: existing,
        });
        expect(images.connections.some((c) => c.from === 'char-n' && c.referenceRole === 'character')).toBe(true);
        expect(images.connections.some((c) => c.from === 'scene-n' && c.referenceRole === 'scene')).toBe(true);
        expect(images.nodes[0].settings?.referenceImages).toEqual(['https://img/char.png', 'https://img/scene.png']);
        expect(images.nodes[0].prompt).toContain('@1');
        expect(images.nodes[0].prompt).toContain('@2');
        n = 0;
        const videos = planScriptParseGrid({
            sourceNode: source,
            result: wired,
            mode: 'video',
            generateId: () => `v${++n}`,
            existingNodes: existing,
        });
        expect(videos.connections.some((c) => c.from === 'shot-img-1' && c.referenceRole === 'primary')).toBe(true);
        expect((videos.nodes[0].settings?.referenceImages as string[]).includes('https://img/s1.png')).toBe(true);
    });

    it('wires @角色/@场景 from scene names even without explicit refs', () => {
        const parsed = concatAllPrompts(parseScriptParseResult(JSON.stringify({
            scriptTitle: '测试剧',
            rows: [{ shotNo: 1, scene: '主角站在大厅', shotSize: '全景', cameraMove: '固定', durationSec: 8 }],
            assets: {
                characters: [{ name: '主角', desc: '黑衣' }],
                scenes: [{ name: '大厅' }],
                props: [],
            },
        })));
        const wired = {
            ...parsed,
            assets: {
                characters: [{ ...parsed.assets.characters[0], nodeId: 'char-n', imageUrl: 'https://img/char.png' }],
                scenes: [{ ...parsed.assets.scenes[0], nodeId: 'scene-n', imageUrl: 'https://img/scene.png' }],
                props: [],
            },
        };
        const existing = [
            source,
            { id: 'char-n', type: 'gen-image' } as CanvasNode,
            { id: 'scene-n', type: 'gen-image' } as CanvasNode,
        ];
        let n = 0;
        const images = planScriptParseGrid({
            sourceNode: source,
            result: wired,
            mode: 'image',
            generateId: () => `g${++n}`,
            existingNodes: existing,
        });
        expect(images.connections.some((c) => c.from === 'char-n' && c.referenceRole === 'character')).toBe(true);
        expect(images.connections.some((c) => c.from === 'scene-n' && c.referenceRole === 'scene')).toBe(true);
        expect(images.nodes[0].prompt).toContain('@1');
        expect(images.nodes[0].prompt).toContain('@2');
        expect(images.nodes[0].prompt).toMatch(/@1|@2/);
    });
});
