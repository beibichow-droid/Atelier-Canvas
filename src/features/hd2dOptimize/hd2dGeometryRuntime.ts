import type { GeometryTask, processGeometryTask } from './hd2dGeometry.worker';
import { BufferGeometry, BufferGeometryLoader, Mesh } from 'three';
import type { UvCommand, UvTaskResult } from './hd2dGeometry.worker';
export function runGeometryTask(task: GeometryTask, signal: AbortSignal): Promise<ReturnType<typeof processGeometryTask>> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./hd2dGeometry.worker.ts', import.meta.url), { type: 'module' });
        const cleanup = () => { worker.terminate(); signal.removeEventListener('abort', abort); };
        const abort = () => { cleanup(); reject(new DOMException('已停止网格处理', 'AbortError')); };
        signal.addEventListener('abort', abort, { once: true });
        worker.onmessage = event => { cleanup(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data.result); };
        worker.onerror = () => { cleanup(); reject(new Error('网格处理失败，请减少选择范围后重试。')); };
        try { worker.postMessage(task); } catch (error) { cleanup(); reject(error); }
    });
}
export async function runUvTask(geometry: BufferGeometry, command: UvCommand, signal: AbortSignal): Promise<UvTaskResult> {
    const plain = new BufferGeometry().copy(geometry);
    try { return await runGeometryTask({ mode: 'uv', geometry: plain.toJSON(), command }, signal) as UvTaskResult; }
    finally { plain.dispose(); }
}
export async function runBooleanTask(a: Mesh, b: Mesh, operation: 'union' | 'subtract' | 'intersect', signal: AbortSignal): Promise<Mesh> {
    signal.throwIfAborted(); const materials = [a, b].flatMap(mesh => Array.isArray(mesh.material) ? mesh.material : [mesh.material]); let offset = 0;
    const operand = (mesh: Mesh) => { mesh.updateWorldMatrix(true, false); const count = Array.isArray(mesh.material) ? mesh.material.length : 1, materialIds = Array.from({ length: count }, () => offset++), geometry = new BufferGeometry().copy(mesh.geometry); try { return { geometry: geometry.toJSON(), matrix: mesh.matrixWorld.toArray(), materialIds }; } finally { geometry.dispose(); } };
    const task = { a: operand(a), b: operand(b), operation };
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./hd2dBoolean.worker.ts', import.meta.url), { type: 'module' });
        const cleanup = () => { worker.terminate(); signal.removeEventListener('abort', abort); };
        const abort = () => { cleanup(); reject(new DOMException('已停止布尔运算', 'AbortError')); }; signal.addEventListener('abort', abort, { once: true });
        worker.onerror = () => { cleanup(); reject(new Error('布尔计算失败，请检查闭合网格。')); };
        worker.onmessage = event => { cleanup(); if (event.data.error) { reject(new Error(event.data.error)); return; } const result = event.data.result; if (result.materials.some((id: number) => !materials[id])) { reject(new Error('布尔材质映射无效，未更改模型。')); return; } const mesh = new Mesh(new BufferGeometryLoader().parse(result.geometry), result.materials.map((id: number) => materials[id].clone())); mesh.name = '布尔结果'; resolve(mesh); };
        try { worker.postMessage(task); } catch (error) { cleanup(); reject(error); }
    });
}
