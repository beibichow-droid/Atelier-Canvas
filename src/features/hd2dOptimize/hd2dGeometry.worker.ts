import { BufferGeometryLoader, Matrix4 } from 'three';
import { analyzeHd2dGeometry, editHd2dGeometry, selectHd2dFaces, splitHd2dGeometry, type Hd2dMeshCommand, type Hd2dFaceSelection } from './hd2dMesh';
import { analyzeUv, cleanupUv, packUvIslands, projectUv, transformUv, type UvReport, type UvTransform } from './hd2dUv';
export type UvCommand = { type: 'analyze' } | { type: 'transform'; options: UvTransform } | { type: 'project'; projection: 'box' | 'xy' | 'xz' | 'yz'; projectionMatrix?: number[] } | { type: 'pack' | 'cleanup' | 'suggest'; textureSize: number };
export interface UvCandidate { id: 'cleanup' | 'box' | 'pixel'; label: string; geometry: ReturnType<import('three').BufferGeometry['toJSON']>; report: UvReport; score: number; note?: string }
export interface UvTaskResult { geometry?: ReturnType<import('three').BufferGeometry['toJSON']>; report?: UvReport; candidates?: UvCandidate[]; steps?: { name: string; applied: boolean; reason?: string }[] }
export type GeometryTask = { geometry: ReturnType<import('three').BufferGeometry['toJSON']> } & (
    { mode: 'edit'; faces: number[]; command: Hd2dMeshCommand } | { mode: 'analyze' } | { mode: 'split' } | { mode: 'select'; faces: number[]; selection: Hd2dFaceSelection; angle?: number } | { mode: 'uv'; command: UvCommand }
);
export function processGeometryTask(task: GeometryTask) {
    const geometry = new BufferGeometryLoader().parse(task.geometry);
    try {
        if (task.mode === 'uv') {
            const command = task.command;
            if (command.type === 'analyze') return { report: analyzeUv(geometry) } as UvTaskResult;
            if (command.type === 'suggest') {
                const candidates: UvCandidate[] = [];
                for (const id of ['cleanup', 'box', 'pixel'] as const) {
                    const candidate = id === 'cleanup' ? cleanupUv(geometry, { textureSize: command.textureSize }).geometry : id === 'box' ? projectUv(geometry) : geometry.clone();
                    try { const report = analyzeUv(candidate), score = (report.overlapComplete ? 0 : 1_000_000_000) + report.degenerateFaces.length * 8 + report.overlapFaces.length * 8 + report.outsideFaces.length * 4 + report.skewFaces.length;
                        candidates.push({ id, label: id === 'cleanup' ? '保留布局 · 像素安全整理' : id === 'box' ? '重建布局 · 盒式投影' : '保留 UV · 颜色像素化', geometry: candidate.toJSON(), report, score, note: id === 'pixel' ? '仅处理颜色贴图，保留现有 UV 缺陷。' : undefined });
                    } finally { candidate.dispose(); }
                }
                return { candidates: candidates.sort((a, b) => a.score - b.score) } as UvTaskResult;
            }
            const cleanup = command.type === 'cleanup' ? cleanupUv(geometry, { textureSize: command.textureSize }) : undefined;
            if (command.type === 'project' && command.projectionMatrix && command.projectionMatrix.length !== 16) throw new Error('投影矩阵需要 16 个数值。');
            const result = cleanup?.geometry ?? (command.type === 'transform' ? transformUv(geometry, command.options) : command.type === 'project' ? projectUv(geometry, command.projection, command.projectionMatrix ? new Matrix4().fromArray(command.projectionMatrix) : undefined) : packUvIslands(geometry, { textureSize: command.type === 'pack' ? command.textureSize : 1024 }));
            try { return { geometry: result.toJSON(), report: cleanup?.report ?? analyzeUv(result), steps: cleanup?.steps } as UvTaskResult; } finally { result.dispose(); }
        }
        if (task.mode === 'analyze') return analyzeHd2dGeometry(geometry);
        if (task.mode === 'select') return selectHd2dFaces(geometry, task.faces, task.selection, task.angle);
        const results = task.mode === 'split' ? splitHd2dGeometry(geometry) : [editHd2dGeometry(geometry, task.faces, task.command)];
        return results.map(result => { const json = result.toJSON(); result.dispose(); return json; });
    } finally { geometry.dispose(); }
}
if (typeof self !== 'undefined') self.onmessage = (event: MessageEvent<GeometryTask>) => { try { self.postMessage({ result: processGeometryTask(event.data) }); } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); } };
