import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canvasNodeInvalidationSources } from '../canvasNodeInvalidationSources';
import type { CanvasNodeRendererRuntime } from '../canvasNodeRuntime';

describe('节点失效内容域', () => {
    it('只读 contentServices 四域，不把扁平 contentProps 当源', () => {
        const generation = { apiConfigs: [] } as CanvasNodeRendererRuntime['contentServices']['generation'];
        const presentation = { isDark: true } as CanvasNodeRendererRuntime['contentServices']['presentation'];
        const interaction = { connectingSource: 'a' } as CanvasNodeRendererRuntime['contentServices']['interaction'];
        const media = { isDownloading: true } as CanvasNodeRendererRuntime['contentServices']['media'];
        const sources = canvasNodeInvalidationSources({
            contentServices: { generation, presentation, interaction, media } as CanvasNodeRendererRuntime['contentServices'],
        } as CanvasNodeRendererRuntime);
        expect(sources.generation).toBe(generation);
        expect(sources.presentation).toBe(presentation);
        expect(sources.interaction).toBe(interaction);
        expect(sources.media).toBe(media);
        expect(sources.presentation.isDark).toBe(true);
        expect(sources.media.isDownloading).toBe(true);
        expect(sources.interaction.connectingSource).toBe('a');
    });
    it('运行时保留内容域，失效策略与夹具不再事后改扁平 props', () => {
        const runtime = readFileSync(resolve(__dirname, '../canvasNodeRuntime.ts'), 'utf8');
        const invalidation = readFileSync(resolve(__dirname, '../useCanvasNodeInvalidation.ts'), 'utf8');
        const fixture = readFileSync(resolve(__dirname, '../../../../tests/browser/node-invalidation.tsx'), 'utf8');
        expect(runtime).toContain('contentServices');
        expect(runtime).not.toContain('contentProps');
        expect(runtime).not.toContain('flattenCanvasNodeContentServices');
        expect(invalidation).toContain('canvasNodeInvalidationSources');
        expect(invalidation).not.toContain('contentProps');
        expect(fixture).toContain('patchCanvasNodeContentServices');
        expect(fixture).not.toContain('contentProps');
        expect(runtime).not.toContain('createContext');
        expect(invalidation).not.toContain('createContext');
    });
});
