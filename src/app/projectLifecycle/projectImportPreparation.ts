import type { CanvasNode, HistoryItem, ChatSession, Character, ViewState } from '../../types';
import type { CanvasDocumentCollections } from './clearCanvasDocument';

export type ImportProgress = (progress: number, status: string, type?: 'import' | 'export') => void;
export type PreparedProjectImport = CanvasDocumentCollections & {
    view?: ViewState; history?: HistoryItem[]; chatSessions?: ChatSession[];
    characterLibrary?: Character[]; projectName?: string; chatMode?: 'merge';
};
export function validateImportedProject(data: any): void {
    if (!data || typeof data !== 'object' || !Array.isArray(data.nodes)) {
        throw new Error('JSON 格式错误：项目文件必须包含 nodes 数组');
    }
    const ids = new Set<string>();
    for (const node of data.nodes) {
        if (!node || typeof node.id !== 'string' || !node.id || ids.has(node.id)) {
            throw new Error('JSON 格式错误：节点 ID 缺失或重复');
        }
        ids.add(node.id);
    }
    for (const key of ['connections', 'groups', 'canvasTextBoxes', 'canvasDoodleStrokes', 'history', 'chatSessions', 'characterLibrary']) {
        if (data[key] != null && !Array.isArray(data[key])) throw new Error(`JSON 格式错误：${key} 必须为数组`);
    }
    if (data.view != null && !['x', 'y', 'zoom'].every(key => Number.isFinite(data.view[key]))) {
        throw new Error('JSON 格式错误：画布视口无效');
    }
    if (data.view?.zoom <= 0) throw new Error('JSON 格式错误：画布缩放必须大于零');
    if (data.projectName != null && typeof data.projectName !== 'string') throw new Error('JSON 格式错误：项目名称必须为字符串');
}
export interface ImportPreparationPorts {
    assertCurrent(): void;
    hydrate(data: any): Promise<any>;
    processNode(node: CanvasNode, index: number): Promise<CanvasNode>;
    restoreHistory(history: HistoryItem[]): Promise<HistoryItem[]>;
    keepAllHistory(history: HistoryItem[]): boolean;
    historyLimit: number;
    yieldMain(): Promise<void>;
    progress?: ImportProgress;
}
/** No document setters here: a failed/stale preparation leaves the live canvas intact. */
export async function prepareProjectImport(input: unknown, ports: ImportPreparationPorts): Promise<PreparedProjectImport> {
    ports.assertCurrent(); validateImportedProject(input);
    const data = await ports.hydrate(input);
    ports.assertCurrent(); validateImportedProject(data);
    const nodes: CanvasNode[] = [], total = data.nodes.length;
    ports.progress?.(30, `正在处理 ${total} 个节点...`, 'import');
    for (let i = 0; i < total; i++) {
        ports.assertCurrent();
        nodes.push(await ports.processNode(data.nodes[i], i));
        ports.assertCurrent();
        if (i % 10 === 0 || i === total - 1) ports.progress?.(30 + i / total * 40, `处理节点 ${i + 1}/${total}`, 'import');
        if ((i + 1) % 20 === 0) { await ports.yieldMain(); ports.assertCurrent(); }
    }
    let history = data.history as HistoryItem[] | undefined;
    if (history) {
        ports.progress?.(87, '正在恢复历史记录素材...', 'import');
        if (!ports.keepAllHistory(history) && history.length > ports.historyLimit) history = history.slice(0, ports.historyLimit);
        history = await ports.restoreHistory(history);
        ports.assertCurrent();
    }
    return {
        nodes, connections: data.connections ?? [], groups: data.groups ?? [],
        canvasTextBoxes: data.canvasTextBoxes ?? [], canvasDoodleStrokes: data.canvasDoodleStrokes ?? [],
        view: data.view, history, chatSessions: data.chatSessions,
        characterLibrary: data.characterLibrary, projectName: data.projectName,
    };
}
