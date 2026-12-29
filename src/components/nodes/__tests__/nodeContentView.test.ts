import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { areNodeContentViewPropsEqual, toNodeContentGroupProps } from '../nodeContentView';
import type { CanvasNodeContentServices } from '../CanvasNodeContentServices';
import type { NodeContentViewProps } from '../nodeContentView';

const node = { id: 'n1', type: 'gen-image', x: 0, y: 0, width: 10, height: 10 } as NodeContentViewProps['node'];

function view(patch?: {
    services?: Partial<CanvasNodeContentServices>;
    scoped?: Partial<NodeContentViewProps>;
}): NodeContentViewProps {
    const generate = vi.fn();
    const contentServices = {
        document: { nodes: [], connections: [], documentSession: { id: 'doc' }, setNodes: vi.fn(), setConnections: vi.fn(), generateId: vi.fn() },
        generation: { apiConfigs: [], genNodeApiConfigs: [], apiStatus: {}, globalApiKey: 'k', generate },
        presentation: { isDark: true, isCompactMode: false, isCompactUiMode: false, view: { x: 1, y: 2, zoom: 3 } },
        interaction: { selectedNodeId: 'n1', compactRefCanvasPickTargetId: 'g1' },
        libraries: { promptLibrary: [], promptLibraryCollapsed: false, promptLibraryForm: { name: '', prompt: '' } },
        media: {},
        connections: {},
        storyboard: {},
        ...patch?.services,
    } as CanvasNodeContentServices;
    return {
        contentServices,
        node,
        promptLibraryEditorOpen: false,
        setPromptLibraryEditorOpen: vi.fn(),
        ...patch?.scoped,
    };
}

describe('NodeContent 按域取字段', () => {
    it('分组 flatten 读 presentation.view，忽略另一份 stale 域', () => {
        const live = { x: 8, y: 9, zoom: 2 };
        const props = toNodeContentGroupProps(
            view({ services: { presentation: { isDark: false, view: live } as CanvasNodeContentServices['presentation'] } }),
            null,
            vi.fn(),
        );
        expect(props.view).toBe(live);
        expect(props.isDark).toBe(false);
        expect(props.node).toBe(node);
    });
    it('memo 读内容域：同域引用保持相等，generation.apiConfigs 变了才失效', () => {
        const a = view();
        const b = view({
            services: {
                ...a.contentServices,
                generation: { ...a.contentServices.generation, apiConfigs: [{ id: 'next' }] } as CanvasNodeContentServices['generation'],
            },
        });
        expect(areNodeContentViewPropsEqual(a, { ...a })).toBe(true);
        expect(areNodeContentViewPropsEqual(a, b)).toBe(false);
    });
    it('入口收 contentServices，runtime 不再发布扁平 contentProps', () => {
        const nodeContent = readFileSync(resolve(__dirname, '../NodeContent.tsx'), 'utf8');
        const viewSource = readFileSync(resolve(__dirname, '../nodeContentView.ts'), 'utf8');
        const renderer = readFileSync(resolve(__dirname, '../../Canvas/CanvasNodeRenderer.tsx'), 'utf8');
        const runtime = readFileSync(resolve(__dirname, '../../Canvas/canvasNodeRuntime.ts'), 'utf8');
        expect(nodeContent).toContain('contentServices');
        expect(nodeContent).toContain('toNodeContentGroupProps');
        expect(renderer).toContain('contentServices={runtime.contentServices}');
        expect(renderer).not.toContain('contentProps');
        expect(runtime).not.toContain('contentProps');
        expect(runtime).not.toContain('flattenCanvasNodeContentServices');
        expect(viewSource).toContain('flattenCanvasNodeContentServices');
        expect(viewSource).not.toContain('createContext');
        expect(viewSource).not.toContain("from '../../App'");
    });
});
