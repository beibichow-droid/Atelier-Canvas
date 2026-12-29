import { BoxGeometry, ConeGeometry, CylinderGeometry, SphereGeometry, TorusGeometry } from 'three';

export interface JimengPrimitive {
    kind: 'cube' | 'cuboid' | 'sphere' | 'cylinder' | 'cone' | 'pyramid' | 'torus';
    [dimension: string]: string | number;
}

export function parseJimengPrimitive(raw: unknown): JimengPrimitive {
    if (!raw || typeof raw !== 'object') throw new Error('即梦物体缺少形体尺寸');
    const value = raw as Record<string, unknown>;
    const fields: Record<string, string[]> = {
        cube: ['sideLength'], cuboid: ['width', 'height', 'depth'], sphere: ['radius'],
        cylinder: ['radius', 'height'], cone: ['radius', 'height'], pyramid: ['baseSide', 'height'], torus: ['majorRadius', 'tubeRadius'],
    };
    if (typeof value.kind !== 'string' || !Object.hasOwn(fields, value.kind)) throw new Error(`暂不支持即梦形体：${String(value.kind)}`);
    const result = { kind: value.kind } as JimengPrimitive;
    for (const field of fields[value.kind]) {
        const n = value[field];
        if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > 10000) throw new Error('即梦形体尺寸无效');
        result[field] = n;
    }
    return result;
}

/** Keep the original dimensions instead of replacing an imported shape with a stock mesh. */
export function createJimengPrimitive(raw: JimengPrimitive) {
    const p = parseJimengPrimitive(raw);
    const n = (key: string) => p[key] as number;
    switch (p.kind) {
        case 'cube': return new BoxGeometry(n('sideLength'), n('sideLength'), n('sideLength'));
        case 'cuboid': return new BoxGeometry(n('width'), n('height'), n('depth'));
        case 'sphere': return new SphereGeometry(n('radius'), 32, 24);
        case 'cylinder': return new CylinderGeometry(n('radius'), n('radius'), n('height'), 32);
        case 'cone': return new ConeGeometry(n('radius'), n('height'), 32);
        case 'pyramid': return new ConeGeometry(n('baseSide') / Math.SQRT2, n('height'), 4).rotateY(Math.PI / 4);
        case 'torus': return new TorusGeometry(n('majorRadius'), n('tubeRadius'), 16, 48).rotateX(-Math.PI / 2);
    }
}

export function primitiveHalfHeight(p: JimengPrimitive): number {
    switch (p.kind) {
        case 'cube': return Number(p.sideLength) / 2;
        case 'sphere': return Number(p.radius);
        case 'torus': return Number(p.tubeRadius);
        default: return Number(p.height) / 2;
    }
}
