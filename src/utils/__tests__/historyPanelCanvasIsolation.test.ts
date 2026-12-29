import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('生成历史打开时画布仍可流畅拖移', () => {
    it('画布舞台壳声明 contain:paint 隔离层，不挂在 canvas-world 上', () => {
        const stage = source('../../components/Canvas/CanvasStage.tsx');
        const css = source('../../index.css');
        expect(stage).toContain('data-canvas-container="true"');
        expect(css).toMatch(/\[data-canvas-container='true'\]\s*\{\s*contain:\s*paint;/);
        expect(css).not.toMatch(/\.canvas-world\s*\{[^}]*contain:\s*paint/);
    });

    it('历史侧栏自成一层，画布交互期不抢指针', () => {
        const css = source('../../index.css');
        expect(css).toMatch(/\.sketch-history-panel\s*\{[^}]*contain:\s*layout;/);
        expect(css).toContain('body.canvas-interacting .sketch-history-panel');
        expect(css).toContain('pointer-events: none !important');
    });

    it('历史卡片进视口才挂媒体，可见后立刻停观察，交互期不追加分页', () => {
        const panel = source('../../components/panels/HistoryPanel.tsx');
        expect(panel).toContain("rootMargin: '240px 0px'");
        expect(panel).toContain('threshold: 0');
        expect(panel).not.toContain('useAssetDownloadStatus');
        expect(panel).toContain('observer.disconnect()');
        expect(panel).toContain('!isCanvasViewInteracting()');
        expect(panel).toContain('transition-colors');
        expect(panel).not.toMatch(/cursor-pointer transition-all/);
    });
});
