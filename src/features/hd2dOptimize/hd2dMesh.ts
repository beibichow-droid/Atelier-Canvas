import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Matrix4, ShapeUtils, Vector2, Vector3, type InterleavedBufferAttribute } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Face IDs always refer to consecutive index triplets; non-indexed meshes use consecutive vertex triplets.
type Attribute = BufferAttribute | InterleavedBufferAttribute;
type Edge = { vertices: [number, number]; faces: number[]; directed: [number, number][] };
type Topology = { indices: number[]; canonical: number[]; edges: Map<string, Edge>; neighbors: Set<number>[]; faceNeighbors: Set<number>[]; points: Vector3[]; normals: Vector3[]; areas: number[]; tolerance: number };
export type Hd2dFaceSelection = 'grow' | 'shrink' | 'connected' | 'material' | 'normal' | 'boundary' | 'nonmanifold' | 'degenerate';
export type Hd2dMeshCommand =
    | { type: 'delete' | 'flip' | 'normals' | 'subdivide' | 'removeDegenerate' | 'fillHoles' }
    | { type: 'weld'; tolerance?: number }
    | { type: 'smooth'; strength?: number; iterations?: number; lockBoundary?: boolean }
    | { type: 'flatten'; axis: 'x' | 'y' | 'z' }
    | { type: 'inflate'; distance: number }
    | { type: 'extrude'; distance: number }
    | { type: 'inset'; amount: number }
    | { type: 'bevel'; amount: number; distance: number }
    | { type: 'cut'; normal: [number, number, number]; constant: number; keep?: 'positive' | 'negative' | 'both' }
    | { type: 'bridge'; loopA: number[]; loopB: number[] }
    | { type: 'revolve'; axis: 'x' | 'y' | 'z'; angle: number; segments: number; origin?: [number, number, number] }
    | { type: 'transform'; matrix: number[]; proportionalRadius?: number; vertices?: number[] };
export type Hd2dGeometryAnalysis = {
    vertices: number; triangles: number; components: number; bounds: { min: number[]; max: number[] }; size: number[];
    diagonal: number; area: number; volume: number | null; boundaryEdges: [number, number][];
    nonManifoldEdges: [number, number][]; inconsistentEdges: [number, number][]; degenerateFaces: number[]; problemVertices: number[];
};

const edgeKey = (a: number, b: number) => a < b ? `${a}:${b}` : `${b}:${a}`;
const finite = (value: number, name: string) => { if (!Number.isFinite(value)) throw new Error(`${name}必须是有限数值`); return value; };
const point = (attribute: Attribute, index: number) => new Vector3(attribute.getX(index), attribute.getY(index), attribute.getZ(index));
function triangleIndices(geometry: BufferGeometry) {
    const position = geometry.getAttribute('position');
    if (!position || position.itemSize !== 3) throw new Error('模型缺少三维顶点坐标');
    const count = geometry.index?.count ?? position.count;
    if (count % 3) throw new Error('仅支持三角形网格，请先转换模型拓扑');
    const indices = Array.from({ length: count }, (_, i) => geometry.index?.getX(i) ?? i);
    if (indices.some(index => !Number.isInteger(index) || index < 0 || index >= position.count)) throw new Error('模型包含无效顶点索引');
    for (let i = 0; i < position.count; i++) if (![position.getX(i), position.getY(i), position.getZ(i)].every(Number.isFinite)) throw new Error('模型包含无效顶点坐标');
    return indices;
}
function topology(geometry: BufferGeometry): Topology {
    const indices = triangleIndices(geometry), position = geometry.getAttribute('position');
    const points = Array.from({ length: position.count }, (_, i) => point(position, i));
    const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const p of points) { min.min(p); max.max(p); }
    const tolerance = Math.max((points.length ? max.sub(min).length() : 1) * 1e-7, 1e-10);
    const cells = new Map<string, number>(), canonical = points.map((p, i) => {
        const key = [p.x, p.y, p.z].map(v => Math.round(v / tolerance)).join(':');
        const existing = cells.get(key); if (existing !== undefined) return existing; cells.set(key, i); return i;
    });
    const edges = new Map<string, Edge>(), neighbors = points.map(() => new Set<number>()), faceNeighbors = Array.from({ length: indices.length / 3 }, () => new Set<number>());
    const normals: Vector3[] = [], areas: number[] = [];
    for (let offset = 0; offset < indices.length; offset += 3) {
        const face = offset / 3, vertices = indices.slice(offset, offset + 3), [a, b, c] = vertices.map(v => points[v]);
        const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)); areas.push(normal.length() * .5); normals.push(normal.normalize());
        for (let j = 0; j < 3; j++) {
            const from = vertices[j], to = vertices[(j + 1) % 3], ca = canonical[from], cb = canonical[to];
            if (ca === cb) continue;
            const key = edgeKey(ca, cb), edge = edges.get(key) || { vertices: [from, to] as [number, number], faces: [], directed: [] };
            edge.faces.push(face); edge.directed.push([ca, cb]); edges.set(key, edge); neighbors[ca].add(cb); neighbors[cb].add(ca);
        }
    }
    for (const edge of edges.values()) for (const a of edge.faces) for (const b of edge.faces) if (a !== b) faceNeighbors[a].add(b);
    return { indices, canonical, edges, neighbors, faceNeighbors, points, normals, areas, tolerance };
}
function faceComponents(t: Topology, allowed?: Set<number>) {
    const remaining = new Set(allowed ?? t.faceNeighbors.map((_, i) => i)), result: number[][] = [];
    while (remaining.size) {
        const queue = [remaining.values().next().value as number]; remaining.delete(queue[0]);
        for (let i = 0; i < queue.length; i++) for (const next of t.faceNeighbors[queue[i]]) if (remaining.delete(next)) queue.push(next);
        result.push(queue);
    }
    return result;
}
function selection(t: Topology, faces: readonly number[]) {
    const result = new Set(faces);
    if ([...result].some(face => !Number.isInteger(face) || face < 0 || face >= t.faceNeighbors.length)) throw new Error('选区已变化，请重新选择面');
    return result;
}
function faceMaterials(geometry: BufferGeometry, faceCount: number) {
    const materials = new Array<number>(faceCount).fill(0);
    for (const group of geometry.groups) for (let offset = group.start; offset < Math.min(group.start + group.count, faceCount * 3); offset += 3) materials[Math.floor(offset / 3)] = group.materialIndex ?? 0;
    return materials;
}

export function connectedHd2dFaces(geometry: BufferGeometry) { return faceComponents(topology(geometry)); }
export function selectedHd2dVertices(geometry: BufferGeometry, faceIds: readonly number[]) {
    const indices = triangleIndices(geometry), vertices = new Set<number>();
    for (const face of faceIds) if (Number.isInteger(face) && face >= 0 && face * 3 < indices.length) for (let j = 0; j < 3; j++) vertices.add(indices[face * 3 + j]);
    return [...vertices];
}
export function analyzeHd2dGeometry(geometry: BufferGeometry): Hd2dGeometryAnalysis {
    const t = topology(geometry), boundaryEdges: [number, number][] = [], nonManifoldEdges: [number, number][] = [], inconsistentEdges: [number, number][] = [];
    for (const edge of t.edges.values()) {
        if (edge.faces.length === 1) boundaryEdges.push(edge.vertices);
        else if (edge.faces.length > 2) nonManifoldEdges.push(edge.vertices);
        else if (edge.directed[0][0] === edge.directed[1][0]) inconsistentEdges.push(edge.vertices);
    }
    const degenerateFaces = t.areas.flatMap((area, i) => area <= t.tolerance ** 2 ? [i] : []), min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const p of t.points) { min.min(p); max.max(p); } if (!t.points.length) { min.set(0, 0, 0); max.set(0, 0, 0); }
    let volume: number | null = null;
    if (t.indices.length && !boundaryEdges.length && !nonManifoldEdges.length && !inconsistentEdges.length && !degenerateFaces.length) {
        // Translate near the origin before summing tetrahedra, avoiding cancellation for distant models.
        const origin = min.clone().add(max).multiplyScalar(.5); volume = 0;
        for (let i = 0; i < t.indices.length; i += 3) {
            const [a, b, c] = t.indices.slice(i, i + 3).map(v => t.points[v].clone().sub(origin)); volume += a.dot(b.cross(c)) / 6;
        }
        volume = Math.abs(volume);
    }
    const size = max.clone().sub(min), problemVertices = new Set([...boundaryEdges, ...nonManifoldEdges, ...inconsistentEdges].flat());
    for (const face of degenerateFaces) t.indices.slice(face * 3, face * 3 + 3).forEach(v => problemVertices.add(v));
    return { vertices: t.points.length, triangles: t.indices.length / 3, components: faceComponents(t).length, bounds: { min: min.toArray(), max: max.toArray() }, size: size.toArray(), diagonal: size.length(), area: t.areas.reduce((a, b) => a + b, 0), volume, boundaryEdges, nonManifoldEdges, inconsistentEdges, degenerateFaces, problemVertices: [...problemVertices] };
}
export function selectHd2dFaces(geometry: BufferGeometry, faceIds: readonly number[], mode: Hd2dFaceSelection, angleDegrees = 20): number[] {
    const t = topology(geometry), selected = selection(t, faceIds);
    if (mode === 'grow') for (const face of [...selected]) t.faceNeighbors[face].forEach(next => selected.add(next));
    else if (mode === 'shrink') {
        const boundary = new Set([...t.edges.values()].filter(edge => edge.faces.length === 1).flatMap(edge => edge.faces));
        // Use the original selection for all decisions, so traversal order cannot erode additional rings.
        const initial = new Set(faceIds); return [...initial].filter(face => !boundary.has(face) && [...t.faceNeighbors[face]].every(next => initial.has(next))).sort((a, b) => a - b);
    } else if (mode === 'connected') return faceComponents(t).filter(component => component.some(face => selected.has(face))).flat().sort((a, b) => a - b);
    else if (mode === 'material') {
        const materials = faceMaterials(geometry, t.areas.length), matches = new Set([...selected].map(face => materials[face])); return materials.flatMap((material, face) => matches.has(material) ? [face] : []);
    } else if (mode === 'normal') {
        const threshold = Math.cos(Math.max(0, Math.min(180, finite(angleDegrees, '角度'))) * Math.PI / 180), references = [...selected].map(face => t.normals[face]);
        return t.normals.flatMap((normal, face) => references.some(reference => normal.dot(reference) >= threshold - 1e-10) && t.areas[face] > t.tolerance ** 2 ? [face] : []);
    } else if (mode === 'degenerate') return t.areas.flatMap((area, face) => area <= t.tolerance ** 2 ? [face] : []);
    else if (mode === 'boundary' || mode === 'nonmanifold') return [...new Set([...t.edges.values()].filter(edge => mode === 'boundary' ? edge.faces.length === 1 : edge.faces.length > 2).flatMap(edge => edge.faces))].sort((a, b) => a - b);
    return [...selected].sort((a, b) => a - b);
}

export function shortestHd2dVertexPath(geometry: BufferGeometry, start: number, end: number, weighted = true): number[] {
    const t = topology(geometry);
    if (![start, end].every(v => Number.isInteger(v) && v >= 0 && v < t.points.length)) throw new Error('路径端点不在模型中');
    const from = t.canonical[start], to = t.canonical[end], distance = new Float64Array(t.points.length).fill(Infinity), previous = new Int32Array(t.points.length).fill(-1);
    if (from === to) return start === end ? [start] : [start, end];
    // Binary heap keeps large grid paths O((V + E) log V), instead of scanning all vertices each step.
    const heap: [number, number][] = [], push = (item: [number, number]) => { heap.push(item); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= item[0]) break; heap[i] = heap[p]; i = p; } heap[i] = item; };
    const pop = () => { const first = heap[0], last = heap.pop()!; if (heap.length) { let i = 0; while (i * 2 + 1 < heap.length) { let child = i * 2 + 1; if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++; if (heap[child][0] >= last[0]) break; heap[i] = heap[child]; i = child; } heap[i] = last; } return first; };
    distance[from] = 0; push([0, from]);
    while (heap.length) {
        const [current, vertex] = pop(); if (current !== distance[vertex]) continue; if (vertex === to) break;
        for (const next of t.neighbors[vertex]) { const candidate = current + (weighted ? t.points[vertex].distanceTo(t.points[next]) : 1); if (candidate < distance[next]) { distance[next] = candidate; previous[next] = vertex; push([candidate, next]); } }
    }
    if (!Number.isFinite(distance[to])) return [];
    const path = [to]; while (path[path.length - 1] !== from) path.push(previous[path[path.length - 1]]); path.reverse(); path[0] = start; path[path.length - 1] = end; return path;
}

// Copies/interpolates every attribute, including additional UV/color channels. Never mutates source buffers.
function geometryBuilder(source: BufferGeometry, interpolate = false) {
    const entries: { name: string; attribute: Attribute; values: number[]; morph?: number }[] = Object.entries(source.attributes).map(([name, attribute]) => ({ name, attribute, values: [] }));
    for (const [name, targets] of Object.entries(source.morphAttributes)) for (let morph = 0; morph < targets.length; morph++) entries.push({ name, attribute: targets[morph], values: [], morph });
    const indices: number[] = [], materials: number[] = [], copies = new Map<number, number>(); let count = 0;
    const sample = (a: number, b = a, blend = 0, position?: Vector3) => {
        const index = count++;
        for (const entry of entries) for (let c = 0; c < entry.attribute.itemSize; c++) {
            const av = entry.attribute.getComponent(a, c), bv = entry.attribute.getComponent(b, c);
            entry.values.push(entry.name === 'position' && entry.morph === undefined && position ? position.getComponent(c) : av + (bv - av) * blend);
        }
        return index;
    };
    const copy = (index: number) => { const found = copies.get(index); if (found !== undefined) return found; const value = sample(index); copies.set(index, value); return value; };
    const centroid = (a: number, b: number, c: number) => {
        const index = count++;
        for (const entry of entries) for (let component = 0; component < entry.attribute.itemSize; component++) entry.values.push((entry.attribute.getComponent(a, component) + entry.attribute.getComponent(b, component) + entry.attribute.getComponent(c, component)) / 3);
        return index;
    };
    const triangle = (a: number, b: number, c: number, material = 0) => { indices.push(a, b, c); materials.push(material); };
    const finish = (normals = false) => {
        const result = new BufferGeometry(); result.name = source.name; result.userData = { ...source.userData }; result.morphTargetsRelative = source.morphTargetsRelative;
        for (const entry of entries) {
            const original = 'isInterleavedBufferAttribute' in entry.attribute ? entry.attribute.data.array : entry.attribute.array;
            const ArrayType = original.constructor as new (length: number) => typeof original;
            const promote = interpolate && /^(position|normal|tangent|uv\d*|color)$/.test(entry.name);
            const attribute = promote ? new Float32BufferAttribute(entry.values.length, entry.attribute.itemSize) : new BufferAttribute(new ArrayType(entry.values.length), entry.attribute.itemSize, entry.attribute.normalized); attribute.name = entry.attribute.name;
            for (let i = 0; i < count; i++) for (let c = 0; c < entry.attribute.itemSize; c++) attribute.setComponent(i, c, entry.values[i * entry.attribute.itemSize + c]);
            if (entry.morph === undefined) result.setAttribute(entry.name, attribute);
            else { const morphs = result.morphAttributes as Record<string, BufferAttribute[]>; (morphs[entry.name] ||= [])[entry.morph] = attribute; }
        }
        result.setIndex(indices);
        for (let first = 0; first < materials.length;) { let last = first + 1; while (last < materials.length && materials[last] === materials[first]) last++; result.addGroup(first * 3, (last - first) * 3, materials[first]); first = last; }
        if (normals) { result.deleteAttribute('tangent'); result.computeVertexNormals(); } result.computeBoundingBox(); result.computeBoundingSphere(); return result;
    };
    return { sample, copy, centroid, triangle, finish };
}
function subsetGeometry(geometry: BufferGeometry, indices: number[], faces: number[]) {
    const builder = geometryBuilder(geometry), materials = faceMaterials(geometry, indices.length / 3);
    for (const face of faces) builder.triangle(...indices.slice(face * 3, face * 3 + 3).map(builder.copy) as [number, number, number], materials[face]);
    return builder.finish();
}
export function splitHd2dGeometry(geometry: BufferGeometry): BufferGeometry[] {
    const t = topology(geometry); return faceComponents(t).map(faces => subsetGeometry(geometry, t.indices, faces));
}
function assertEditable(geometry: BufferGeometry) {
    if (geometry.hasAttribute('skinIndex') || geometry.hasAttribute('skinWeight') || Object.values(geometry.morphAttributes).some(targets => targets.length)) throw new Error('这个操作会改变绑定关系，请先在副本中烘焙骨骼或形态键');
}
function regionBoundary(t: Topology, selected: Set<number>) {
    const boundary: { a: number; b: number; face: number }[] = [];
    for (const edge of t.edges.values()) {
        const inside = edge.faces.filter(face => selected.has(face)); if (inside.length !== 1) continue;
        const face = inside[0], vertices = t.indices.slice(face * 3, face * 3 + 3);
        for (let j = 0; j < 3; j++) if (edgeKey(t.canonical[vertices[j]], t.canonical[vertices[(j + 1) % 3]]) === edgeKey(...edge.directed[0])) boundary.push({ a: vertices[j], b: vertices[(j + 1) % 3], face });
    }
    return boundary;
}
export function hd2dBoundaryLoops(geometry: BufferGeometry): number[][] {
    const t = topology(geometry), edges = [...t.edges.values()].filter(edge => edge.faces.length === 1), outgoing = new Map<number, number>(), incoming = new Map<number, number>();
    for (const edge of edges) {
        const [a, b] = edge.directed[0]; if (outgoing.has(a) || incoming.has(b)) throw new Error('边界包含分叉或反向面，请先修正拓扑'); outgoing.set(a, b); incoming.set(b, a);
    }
    const remaining = new Set(outgoing.keys()), loops: number[][] = [];
    while (remaining.size) {
        const start = remaining.values().next().value as number, loop = [start]; remaining.delete(start); let current = outgoing.get(start);
        while (current !== start) { if (current === undefined || !remaining.delete(current)) throw new Error('边界不是闭合环'); loop.push(current); current = outgoing.get(current); }
        if (loop.length >= 3) loops.push(loop);
    }
    return loops;
}

export function editHd2dGeometry(geometry: BufferGeometry, faceIds: readonly number[], command: Hd2dMeshCommand): BufferGeometry {
    const t = topology(geometry), selected = selection(t, faceIds), materials = faceMaterials(geometry, t.areas.length);
    if (command.type === 'normals') { const result = geometry.clone(); result.deleteAttribute('tangent'); result.computeVertexNormals(); return result; }
    if (command.type === 'delete' || command.type === 'removeDegenerate') {
        const removed = command.type === 'delete' ? selected : new Set(t.areas.flatMap((area, face) => area <= t.tolerance ** 2 ? [face] : []));
        return subsetGeometry(geometry, t.indices, t.areas.flatMap((_, face) => removed.has(face) ? [] : [face]));
    }
    assertEditable(geometry);
    if (command.type === 'weld') {
        const tolerance = finite(command.tolerance ?? t.tolerance, '焊接距离'); if (tolerance <= 0) throw new Error('焊接距离必须大于 0');
        const copy = geometry.clone(); copy.deleteAttribute('normal'); copy.deleteAttribute('tangent'); const result = mergeVertices(copy, tolerance); copy.dispose(); result.computeVertexNormals(); result.computeBoundingBox(); result.computeBoundingSphere(); return result;
    }
    if (command.type === 'cut') return cutGeometry(geometry, t, selected, command);
    if (command.type === 'bridge') return bridgeGeometry(geometry, t, command.loopA, command.loopB);
    if (command.type === 'fillHoles') return fillHoles(geometry, t);
    if (!selected.size && !(command.type === 'transform' && command.vertices?.length)) throw new Error('请先选择要编辑的面');
    if (command.type === 'smooth' || command.type === 'flatten' || command.type === 'inflate' || command.type === 'transform') return deformGeometry(geometry, t, selected, command);
    const builder = geometryBuilder(geometry, true);
    if (command.type === 'flip') {
        for (let face = 0; face < t.areas.length; face++) { const [a, b, c] = t.indices.slice(face * 3, face * 3 + 3).map(builder.copy); builder.triangle(a, selected.has(face) ? c : b, selected.has(face) ? b : c, materials[face]); }
        return builder.finish(true);
    }
    if (command.type === 'subdivide') {
        const splitEdges = new Set<string>();
        for (const face of selected) for (let j = 0; j < 3; j++) splitEdges.add(edgeKey(t.canonical[t.indices[face * 3 + j]], t.canonical[t.indices[face * 3 + (j + 1) % 3]]));
        const mids = new Map<string, number>(), midpoint = (a: number, b: number) => { const key = edgeKey(a, b); let mid = mids.get(key); if (mid === undefined) { mid = builder.sample(a, b, .5); mids.set(key, mid); } return mid; };
        for (let face = 0; face < t.areas.length; face++) {
            const vertices = t.indices.slice(face * 3, face * 3 + 3), polygon: number[] = [];
            for (let j = 0; j < 3; j++) { const a = vertices[j], b = vertices[(j + 1) % 3]; polygon.push(builder.copy(a)); if (splitEdges.has(edgeKey(t.canonical[a], t.canonical[b]))) polygon.push(midpoint(a, b)); }
            if (polygon.length === 6) { const [a, ab, b, bc, c, ca] = polygon; for (const tri of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) builder.triangle(tri[0], tri[1], tri[2], materials[face]); }
            else if (polygon.length === 3) builder.triangle(polygon[0], polygon[1], polygon[2], materials[face]);
            else {
                // A face next to a refined region is split too, keeping shared edges watertight.
                const middle = builder.centroid(vertices[0], vertices[1], vertices[2]);
                for (let j = 0; j < polygon.length; j++) builder.triangle(polygon[j], polygon[(j + 1) % polygon.length], middle, materials[face]);
            }
        }
        return builder.finish(true);
    }
    const boundary = regionBoundary(t, selected), vertices = [...new Set([...selected].flatMap(face => t.indices.slice(face * 3, face * 3 + 3)))];
    if (!boundary.length) throw new Error('请选取有边界的面区域');
    if (faceComponents(t, selected).length !== 1) throw new Error('请一次选择一个连通区域');
    if (command.type === 'revolve') return revolveGeometry(geometry, t, selected, boundary, command);
    const normal = new Vector3(); for (const face of selected) normal.addScaledVector(t.normals[face], t.areas[face]);
    if (normal.lengthSq() < t.tolerance ** 2) throw new Error('选区方向相互抵消，请选择朝向一致的面'); normal.normalize();
    const inset = command.type === 'inset' || command.type === 'bevel' ? finite(command.amount, '内插比例') : 0;
    const distance = command.type === 'extrude' || command.type === 'bevel' ? finite(command.distance, '挤出距离') : 0;
    if (inset < 0 || inset >= .5) throw new Error('内插比例应大于等于 0 且小于 0.5');
    if (!inset && !distance) return geometry.clone();
    if (inset && [...selected].some(face => t.normals[face].dot(normal) < .999)) throw new Error('区域内插与斜角需要共面的选区');
    const unique = [...new Set(vertices.map(v => t.canonical[v]))], center = unique.reduce((sum, v) => sum.add(t.points[v]), new Vector3()).multiplyScalar(1 / unique.length), shifted = new Map<number, number>();
    for (const vertex of vertices) shifted.set(vertex, builder.sample(vertex, vertex, 0, t.points[vertex].clone().lerp(center, inset * 2).addScaledVector(normal, distance)));
    for (let face = 0; face < t.areas.length; face++) builder.triangle(...t.indices.slice(face * 3, face * 3 + 3).map(v => selected.has(face) ? shifted.get(v)! : builder.copy(v)) as [number, number, number], materials[face]);
    for (const { a, b, face } of boundary) { const oldA = builder.copy(a), oldB = builder.copy(b), nextA = shifted.get(a)!, nextB = shifted.get(b)!; builder.triangle(oldA, oldB, nextB, materials[face]); builder.triangle(oldA, nextB, nextA, materials[face]); }
    return builder.finish(true);
}

function deformGeometry(geometry: BufferGeometry, t: Topology, selected: Set<number>, command: Extract<Hd2dMeshCommand, { type: 'smooth' | 'flatten' | 'inflate' | 'transform' }>) {
    const seedVertices = command.type === 'transform' && command.vertices?.length ? command.vertices : [...selected].flatMap(face => t.indices.slice(face * 3, face * 3 + 3));
    if (seedVertices.some(v => !Number.isSafeInteger(v) || v < 0 || v >= t.points.length)) throw new Error('顶点选区无效，请重新选择。');
    const chosen = new Set(seedVertices.map(v => t.canonical[v])), result = geometry.clone(), positions = t.points.map(p => p.clone());
    if (command.type === 'smooth') {
        const strength = Math.min(1, Math.max(0, finite(command.strength ?? .5, '平滑强度'))), iterations = Math.min(100, Math.max(1, Math.floor(finite(command.iterations ?? 1, '迭代次数'))));
        const boundary = new Set([...t.edges.values()].filter(edge => edge.faces.length === 1).flatMap(edge => edge.directed[0]));
        for (let i = 0; i < iterations; i++) {
            const next = new Map<number, Vector3>(); for (const v of chosen) if ((!command.lockBoundary || !boundary.has(v)) && t.neighbors[v].size) next.set(v, [...t.neighbors[v]].reduce((sum, n) => sum.add(positions[n]), new Vector3()).multiplyScalar(1 / t.neighbors[v].size).lerp(positions[v], 1 - strength));
            for (const [v, p] of next) positions[v].copy(p);
        }
    } else if (command.type === 'flatten') {
        const average = [...chosen].reduce((sum, v) => sum + positions[v][command.axis], 0) / chosen.size; for (const v of chosen) positions[v][command.axis] = average;
    } else if (command.type === 'inflate') {
        const distance = finite(command.distance, '偏移距离'), normals = t.points.map(() => new Vector3());
        for (let face = 0; face < t.areas.length; face++) for (let j = 0; j < 3; j++) normals[t.canonical[t.indices[face * 3 + j]]].addScaledVector(t.normals[face], t.areas[face]);
        for (const v of chosen) positions[v].addScaledVector(normals[v].normalize(), distance);
    } else {
        if (command.matrix.length !== 16 || !command.matrix.every(Number.isFinite)) throw new Error('变换矩阵无效');
        const matrix = new Matrix4().fromArray(command.matrix), radius = Math.max(0, finite(command.proportionalRadius ?? 0, '比例半径'));
        const seeds = [...chosen].map(v => t.points[v]);
        for (let v = 0; v < positions.length; v++) if (t.canonical[v] === v) {
            const weight = chosen.has(v) ? 1 : radius ? 1 - Math.min(1, Math.sqrt(seeds.reduce((distance, p) => Math.min(distance, p.distanceToSquared(t.points[v])), Infinity)) / radius) : 0;
            if (weight) positions[v].lerp(t.points[v].clone().applyMatrix4(matrix), weight * weight * (3 - 2 * weight));
        }
    }
    // Promoting to float avoids truncating edits on imported quantized integer positions.
    result.setAttribute('position', new Float32BufferAttribute(positions.flatMap((_, v) => positions[t.canonical[v]].toArray()), 3));
    result.deleteAttribute('tangent'); result.computeVertexNormals(); result.computeBoundingBox(); result.computeBoundingSphere(); return result;
}

function cutGeometry(geometry: BufferGeometry, t: Topology, selected: Set<number>, command: Extract<Hd2dMeshCommand, { type: 'cut' }>) {
    const normal = new Vector3(...command.normal); if (!command.normal.every(Number.isFinite) || normal.lengthSq() < 1e-20) throw new Error('切割平面法线无效');
    const constant = finite(command.constant, '平面偏移') / normal.length(); normal.normalize();
    const builder = geometryBuilder(geometry, true), materials = faceMaterials(geometry, t.areas.length), sides = command.keep === 'positive' ? [1] : command.keep === 'negative' ? [-1] : [1, -1];
    for (let face = 0; face < t.areas.length; face++) {
        const vertices = t.indices.slice(face * 3, face * 3 + 3), distances = vertices.map(v => normal.dot(t.points[v]) + constant);
        if ((selected.size && !selected.has(face)) || distances.every(d => Math.abs(d) <= t.tolerance)) { builder.triangle(...vertices.map(builder.copy) as [number, number, number], materials[face]); continue; }
        for (const side of sides) {
            const polygon: number[] = [];
            for (let j = 0; j < 3; j++) {
                const a = vertices[j], b = vertices[(j + 1) % 3], da = distances[j] * side, db = distances[(j + 1) % 3] * side;
                if (da >= -t.tolerance) polygon.push(builder.copy(a));
                if ((da > t.tolerance && db < -t.tolerance) || (da < -t.tolerance && db > t.tolerance)) polygon.push(builder.sample(a, b, da / (da - db)));
            }
            for (let j = 1; j < polygon.length - 1; j++) builder.triangle(polygon[0], polygon[j], polygon[j + 1], materials[face]);
        }
    }
    return builder.finish(true);
}

function bridgeGeometry(geometry: BufferGeometry, t: Topology, inputA: number[], inputB: number[]) {
    if (inputA.length < 3 || inputA.length !== inputB.length) throw new Error('桥接需要两个顶点数相同的闭合边界环');
    const orient = (input: number[]) => {
        if (new Set(input.map(v => t.canonical[v])).size !== input.length || input.some(v => !Number.isInteger(v) || !t.points[v])) throw new Error('边界环包含无效或重复顶点');
        const loop = input.slice(); const first = t.edges.get(edgeKey(t.canonical[loop[0]], t.canonical[loop[1]]));
        if (!first || first.faces.length !== 1) throw new Error('桥接只能使用开放边界');
        if (first.directed[0][0] !== t.canonical[loop[0]]) loop.reverse();
        for (let i = 0; i < loop.length; i++) { const a = t.canonical[loop[i]], b = t.canonical[loop[(i + 1) % loop.length]], edge = t.edges.get(edgeKey(a, b)); if (!edge || edge.faces.length !== 1 || edge.directed[0][0] !== a) throw new Error('选择的顶点不是有序边界环'); }
        return loop;
    };
    const a = orient(inputA), b = orient(inputB).reverse(); if (a.some(v => b.some(w => t.canonical[v] === t.canonical[w]))) throw new Error('两个边界环不能共享顶点');
    let offset = 0, closest = Infinity;
    for (let shift = 0; shift < b.length; shift++) { const cost = a.reduce((sum, v, i) => sum + t.points[v].distanceToSquared(t.points[b[(i + shift) % b.length]]), 0); if (cost < closest) { closest = cost; offset = shift; } }
    const builder = geometryBuilder(geometry), materials = faceMaterials(geometry, t.areas.length);
    for (let face = 0; face < t.areas.length; face++) builder.triangle(...t.indices.slice(face * 3, face * 3 + 3).map(builder.copy) as [number, number, number], materials[face]);
    for (let i = 0; i < a.length; i++) { const j = (i + 1) % a.length, av = builder.copy(a[i]), an = builder.copy(a[j]), bv = builder.copy(b[(i + offset) % b.length]), bn = builder.copy(b[(j + offset) % b.length]); builder.triangle(an, av, bv); builder.triangle(an, bv, bn); }
    return builder.finish(true);
}

function fillHoles(geometry: BufferGeometry, t: Topology) {
    const loops = hd2dBoundaryLoops(geometry); if (!loops.length) throw new Error('模型没有可填充的开放边界');
    const builder = geometryBuilder(geometry), materials = faceMaterials(geometry, t.areas.length);
    for (let face = 0; face < t.areas.length; face++) builder.triangle(...t.indices.slice(face * 3, face * 3 + 3).map(builder.copy) as [number, number, number], materials[face]);
    for (const loop of loops) {
        const normal = new Vector3(); for (let i = 0; i < loop.length; i++) normal.add(t.points[loop[i]].clone().cross(t.points[loop[(i + 1) % loop.length]]));
        if (normal.lengthSq() < t.tolerance ** 2) throw new Error('边界环面积为零，无法填充'); normal.normalize(); const origin = t.points[loop[0]];
        if (loop.some(v => Math.abs(t.points[v].clone().sub(origin).dot(normal)) > t.tolerance * 10)) throw new Error('非共面边界需要先压平再填充');
        const x = t.points[loop[1]].clone().sub(origin).normalize(), y = normal.clone().cross(x), contour = loop.map(v => { const p = t.points[v].clone().sub(origin); return new Vector2(p.dot(x), p.dot(y)); });
        const faces = ShapeUtils.triangulateShape(contour, []), edge = t.edges.get(edgeKey(t.canonical[loop[0]], t.canonical[loop[1]])), material = edge ? materials[edge.faces[0]] : 0;
        for (const [a, b, c] of faces) builder.triangle(builder.copy(loop[c]), builder.copy(loop[b]), builder.copy(loop[a]), material);
    }
    return builder.finish(true);
}

function revolveGeometry(geometry: BufferGeometry, t: Topology, selected: Set<number>, boundary: ReturnType<typeof regionBoundary>, command: Extract<Hd2dMeshCommand, { type: 'revolve' }>) {
    const angle = finite(command.angle, '旋转角度'), segments = Math.floor(finite(command.segments, '分段数'));
    if (!angle || Math.abs(angle) > 360 || segments < 1 || segments > 256) throw new Error('旋转挤出角度须在 ±360° 内，分段须为 1–256');
    const axis = new Vector3(command.axis === 'x' ? 1 : 0, command.axis === 'y' ? 1 : 0, command.axis === 'z' ? 1 : 0), origin = new Vector3(...command.origin ?? [0, 0, 0]);
    if (!origin.toArray().every(Number.isFinite)) throw new Error('旋转中心无效');
    const builder = geometryBuilder(geometry, true), materials = faceMaterials(geometry, t.areas.length), vertices = [...new Set([...selected].flatMap(face => t.indices.slice(face * 3, face * 3 + 3)))], rings: Map<number, number>[] = [new Map(vertices.map(v => [v, builder.copy(v)]))], full = Math.abs(angle) === 360;
    for (let step = 1; step <= segments; step++) rings.push(new Map(vertices.map(v => [v, full && step === segments ? rings[0].get(v)! : builder.sample(v, v, 0, t.points[v].clone().sub(origin).applyAxisAngle(axis, angle * Math.PI / 180 * step / segments).add(origin))])));
    for (let face = 0; face < t.areas.length; face++) if (!selected.has(face)) builder.triangle(...t.indices.slice(face * 3, face * 3 + 3).map(builder.copy) as [number, number, number], materials[face]);
    if (!full) for (const face of selected) builder.triangle(...t.indices.slice(face * 3, face * 3 + 3).map(v => rings[segments].get(v)!) as [number, number, number], materials[face]);
    for (let step = 0; step < segments; step++) for (const { a, b, face } of boundary) { const aa = rings[step].get(a)!, ab = rings[step].get(b)!, ba = rings[step + 1].get(a)!, bb = rings[step + 1].get(b)!; builder.triangle(aa, ab, bb, materials[face]); builder.triangle(aa, bb, ba, materials[face]); }
    return builder.finish(true);
}
