import type { CanvasNode, Connection } from '../../../types';
import type { FocusEditAnalysis, FocusEditLevel } from '../../../types/focusEdit';
import { createGenerationDocumentSession } from '../../generation/generationDocumentSession';
import { createFocusEditSession } from '../focusEditSession';
import { createFocusEditActions } from '../createFocusEditActions';
import type { FocusEditPorts } from '../focusEditPorts';

export const deferred = <T,>() => { let resolve!: (value: T) => void, reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
export const analysis = (mark = 'mark', activeLevel: FocusEditLevel = 'detail'): FocusEditAnalysis => ({
    _markId: mark, nodeId: 'source', clickX: .2, clickY: .3, activeLevel,
    levels: Object.fromEntries(['detail', 'part', 'overall'].map(level => [level, { label_name: level, label_desc: level, box_2d: [0, 0, .5, .5] }])) as FocusEditAnalysis['levels'],
});
export const initialNodes = (): CanvasNode[] => [
    { id: 'source', type: 'input-image', content: 'data:image/png;base64,YQ==', x: 0, y: 0, width: 100, height: 100 },
    { id: 'target', type: 'gen-image', prompt: '原提示词', settings: { custom: true }, x: 200, y: 0, width: 100, height: 100 },
    { id: 'other', type: 'gen-image', prompt: '另一个目标', x: 400, y: 0, width: 100, height: 100 },
];
export function createFocusFixture() {
    const document = createGenerationDocumentSession(); document.commit('project', false);
    const session = createFocusEditSession(), errors: string[] = [], opened: unknown[] = [];
    let edges: Connection[] = [], queue = false;
    const queued: (() => void)[] = [];
    const ports: FocusEditPorts = {
        document, nodes: initialNodes(), active: true, apiConfigs: [], globalApiKey: 'fixture-only', modelId: 'test', platformGroup: 'Default',
        setNodes(update) { const apply = () => { ports.nodes = typeof update === 'function' ? update(ports.nodes) : update; }; if (queue) queued.push(apply); else apply(); },
        setConnections(update) { const apply = () => { edges = typeof update === 'function' ? update(edges) : update; }; if (queue) queued.push(apply); else apply(); },
        cancelPicking() {}, notify(message) { errors.push(message); }, openPrompt(id, mode) { opened.push([id, mode]); }, generateId: () => 'edge',
        io: { resolveImage: async source => source.content || null, recognize: async () => analysis(), crop: async () => 'thumb' },
    };
    const actions = createFocusEditActions(session, () => ports);
    return { session, ports, actions, errors, opened, get edges() { return edges; },
        target: () => ports.nodes.find(node => node.id === 'target')!, queue: () => { queue = true; },
        flush: () => { queue = false; queued.splice(0).forEach(apply => apply()); } };
}

