import type { CanvasNode, Connection } from '../../types';
import { validateImportedProject, type PreparedProjectImport } from './projectImportPreparation';

/** Resource copying is upstream; this stage only prepares a complete publishable snapshot. */
export async function prepareFolderImport(
    source: { nodes: CanvasNode[]; connections: Connection[]; history: any[]; groups: any[] },
    metadata: any,
    ports: {
        assertCurrent(): void;
        hasBase64(value: any): boolean;
        hydrate(value: typeof source): Promise<{ data: typeof source }>;
        finalizeNodes(nodes: CanvasNode[]): Promise<CanvasNode[]>;
        progress?(percent: number, message: string): void;
    },
): Promise<PreparedProjectImport> {
    ports.assertCurrent(); validateImportedProject(source);
    let prepared = source;
    if (ports.hasBase64(source)) {
        ports.progress?.(85, '正在优化图片数据（Base64 → Blob URL）...');
        try { prepared = (await ports.hydrate(source)).data; }
        catch (error) {
            ports.assertCurrent();
            console.warn('[projectImport] Hydration 失败，保留原始素材:', error);
        }
    }
    ports.assertCurrent();
    const nodes = await ports.finalizeNodes(prepared.nodes ?? source.nodes);
    ports.assertCurrent();
    const history = prepared.history ?? source.history;
    const result: PreparedProjectImport = {
        nodes, connections: prepared.connections ?? source.connections, groups: prepared.groups ?? source.groups,
        history: history.length ? history : undefined,
        canvasTextBoxes: Array.isArray(metadata.canvasTextBoxes) ? metadata.canvasTextBoxes : [],
        canvasDoodleStrokes: Array.isArray(metadata.canvasDoodleStrokes) ? metadata.canvasDoodleStrokes : [],
        chatSessions: Array.isArray(metadata.chatSessions) ? metadata.chatSessions : undefined,
        chatMode: 'merge', projectName: typeof metadata.projectName === 'string' ? metadata.projectName : undefined,
    };
    validateImportedProject(result);
    return result;
}
