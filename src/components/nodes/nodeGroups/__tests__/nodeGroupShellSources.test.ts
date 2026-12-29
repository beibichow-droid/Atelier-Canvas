import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nodeGroupShellSources } from '../nodeGroupShellSources';
import type { CanvasNodeContentServices } from '../../CanvasNodeContentServices';

describe('分组壳展示/选中域', () => {
    it('只读 presentation / interaction，忽略其它域', () => {
        const presentation = { isDark: true, view: { x: 2, y: 3, zoom: 1.1 } } as CanvasNodeContentServices['presentation'];
        const interaction = { selectedNodeId: 'live', selectedNodeIds: new Set(['live']) } as CanvasNodeContentServices['interaction'];
        const sources = nodeGroupShellSources({
            presentation,
            interaction,
            document: { nodes: [] },
        } as CanvasNodeContentServices);
        expect(sources.presentation).toBe(presentation);
        expect(sources.interaction).toBe(interaction);
        expect(sources.presentation.view.zoom).toBe(1.1);
        expect(sources.interaction.selectedNodeId).toBe('live');
    });
    it('五组节点都按域取 isDark，不进 Context', () => {
        const groups = [
            'CoreNodesGroup.tsx',
            'MediaEditNodesGroup.tsx',
            'StoryboardNodesGroup.tsx',
            'LegacyGenNodesGroup.tsx',
            'IntegrationNodesGroup.tsx',
        ].map((name) => readFileSync(resolve(__dirname, `../${name}`), 'utf8'));
        const source = readFileSync(resolve(__dirname, '../nodeGroupShellSources.ts'), 'utf8');
        for (const group of groups) {
            expect(group).toContain('nodeGroupShellSources');
            expect(group).toContain('presentation.isDark');
            expect(group).not.toContain('isDark={props.isDark}');
        }
        const integration = groups[4];
        expect(integration).toContain('presentation.view');
        expect(integration).toContain('interaction.selectedNodeId');
        expect(integration).not.toContain('view={props.view}');
        expect(integration).toContain('setSelectedNodeId={props.setSelectedNodeId}');
        expect(source).not.toContain('createContext');
        expect(source).not.toContain("from '../../../App'");
        expect(source).not.toContain('setNodes');
    });
    it('核心分组文档域读 contentServices.document，不经 flatten 袋', () => {
        const core = readFileSync(resolve(__dirname, '../CoreNodesGroup.tsx'), 'utf8');
        expect(core).toContain('const { document } = contentServices');
        expect(core).toContain('document.documentSession');
        expect(core).toContain('document.setNodes');
        expect(core).toContain('document.updateNode');
        expect(core).not.toContain('documentSession={props.documentSession}');
        expect(core).not.toContain('setNodes={props.setNodes}');
        expect(core).not.toContain('updateNode={props.updateNode}');
        expect(core).not.toContain('createContext');
        expect(core).not.toContain("from '../../../App'");
    });
    it('媒体分组文档域读 contentServices.document，不经 flatten 袋', () => {
        const media = readFileSync(resolve(__dirname, '../MediaEditNodesGroup.tsx'), 'utf8');
        expect(media).toContain('const { document } = contentServices');
        expect(media).toContain('document.updateNode');
        expect(media).toContain('document.setNodes');
        expect(media).toContain('document.generateId');
        expect(media).toContain('document.setHistory');
        expect(media).toContain('document.dataVersion');
        expect(media).not.toContain('updateNode={props.updateNode}');
        expect(media).not.toContain('setNodes={props.setNodes}');
        expect(media).not.toContain('generateId={props.generateId}');
        expect(media).not.toContain('setHistory={props.setHistory}');
        expect(media).not.toContain('nodes={props.nodes}');
        expect(media).toContain('getConnectedInputImages={props.getConnectedInputImages}');
        expect(media).not.toContain('createContext');
        expect(media).not.toContain("from '../../../App'");
    });
});
