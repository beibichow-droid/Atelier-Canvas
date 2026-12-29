import { BufferGeometry, BufferGeometryLoader, Mesh, MeshStandardMaterial } from 'three';
import { booleanEditorMeshes } from './hd2dEditorCore';
export type BooleanOperand = { geometry: ReturnType<BufferGeometry['toJSON']>; matrix: number[]; materialIds: number[] };
export type BooleanTask = { a: BooleanOperand; b: BooleanOperand; operation: 'union' | 'subtract' | 'intersect' };
export async function processBooleanTask(task: BooleanTask) {
    const parse = (operand: BooleanOperand) => {
        const materials = operand.materialIds.map(id => { const material = new MeshStandardMaterial(); material.userData.slot = id; return material; });
        const mesh = new Mesh(new BufferGeometryLoader().parse(operand.geometry), materials); mesh.matrixAutoUpdate = false; mesh.matrix.fromArray(operand.matrix); mesh.updateMatrixWorld(true); return mesh;
    };
    const a = parse(task.a), b = parse(task.b);
    try {
        const result = await booleanEditorMeshes(a, b, task.operation);
        try { return { geometry: new BufferGeometry().copy(result.geometry).toJSON(), materials: (Array.isArray(result.material) ? result.material : [result.material]).map(material => Number(material.userData.slot)) }; }
        finally { result.geometry.dispose(); }
    } finally { for (const mesh of [a, b]) { mesh.geometry.dispose(); for (const material of mesh.material) material.dispose(); } }
}
if (typeof self !== 'undefined') self.onmessage = async (event: MessageEvent<BooleanTask>) => { try { self.postMessage({ result: await processBooleanTask(event.data) }); } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); } };
