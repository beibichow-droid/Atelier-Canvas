import { describe, expect, it } from 'vitest';
import { BufferGeometry, Float32BufferAttribute, InterleavedBuffer, InterleavedBufferAttribute, Mesh, MeshStandardMaterial, SRGBColorSpace, Texture, Uint16BufferAttribute, Uint8BufferAttribute } from 'three';
import { assignFaceTexture } from './hd2dFaceTexture';

function quad() {
    return new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 0, 0, 2, 0, 0, 2, 1, 0, 0, 1, 0], 3)).setAttribute('uv', new Float32BufferAttribute([.1, .2, .3, .2, .3, .4, .1, .4], 2)).setIndex([0, 1, 2, 0, 2, 3]);
}
function faceMaterial(geometry: BufferGeometry, face: number) { return geometry.groups.find(group => face * 3 >= group.start && face * 3 < group.start + group.count)?.materialIndex; }

describe('independent selected-face texture assignment', () => {
    it('splits selected shared vertices without changing neighboring UVs, indices or materials; supports transparent PNG', () => {
        const geometry = quad(), material = new MeshStandardMaterial({ color: 'red' }), texture = new Texture({ width: 1, height: 1, data: new Uint8Array([255, 0, 0, 0]) }), target = new Mesh(geometry, material), originalUv = geometry.getAttribute('uv').array.slice();
        texture.name = 'transparent.png'; assignFaceTexture(target, [0], texture);
        expect(target.geometry).not.toBe(geometry); expect(target.geometry.getAttribute('position').count).toBe(7);
        expect(Array.from(target.geometry.index!.array)).toEqual([4, 5, 6, 0, 2, 3]);
        expect(Array.from(target.geometry.getAttribute('uv').array).slice(0, 8)).toEqual(Array.from(originalUv));
        expect(faceMaterial(target.geometry, 0)).toBe(1); expect(faceMaterial(target.geometry, 1)).toBe(0);
        const materials = target.material as MeshStandardMaterial[]; expect(materials[0]).toBe(material); expect(materials[1]).toMatchObject({ transparent: true, depthWrite: false, metalness: 0 });
        expect(materials[1].map).not.toBe(texture); expect(materials[1].map!.image).toBe(texture.image); expect(materials[1].map!.colorSpace).toBe(SRGBColorSpace);
        expect(materials[1].map!.image.data[3]).toBe(0); expect(geometry.getAttribute('uv').array).toEqual(originalUv); expect(Array.from(geometry.index!.array)).toEqual([0, 1, 2, 0, 2, 3]);
        const uv = target.geometry.getAttribute('uv'); expect([uv.getX(4), uv.getY(4), uv.getX(5), uv.getY(5), uv.getX(6), uv.getY(6)]).toEqual([0, 0, 1, 0, 1, 1]);
    });
    it('copies skin weights/joints, normalized colors, interleaved values and every morph target for each new corner', () => {
        const source = quad(), joints = new Uint16BufferAttribute([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], 4), weights = new Float32BufferAttribute([.5, .5, 0, 0, .1, .2, .3, .4, 1, 0, 0, 0, .25, .25, .25, .25], 4);
        source.setAttribute('skinIndex', joints).setAttribute('skinWeight', weights).setAttribute('color', new Uint8BufferAttribute([0, 25, 255, 100, 150, 200, 30, 60, 90, 0, 0, 0], 3, true));
        source.setAttribute('_custom', new InterleavedBufferAttribute(new InterleavedBuffer(new Float32Array([99, 1, 2, 99, 3, 4, 99, 5, 6, 99, 7, 8]), 3), 2, 1));
        source.morphAttributes.position = [new Float32BufferAttribute([0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 4], 3), new Float32BufferAttribute([0, 2, 0, 0, 3, 0, 0, 4, 0, 0, 5, 0], 3)]; source.morphTargetsRelative = true;
        const mesh = new Mesh(source, new MeshStandardMaterial()); assignFaceTexture(mesh, [1, 1], new Texture());
        expect(mesh.geometry.morphTargetsRelative).toBe(true); expect(mesh.geometry.getAttribute('skinIndex').array).toBeInstanceOf(Uint16Array); expect(mesh.geometry.getAttribute('color').normalized).toBe(true);
        for (const [offset, old] of [0, 2, 3].entries()) {
            for (const name of Object.keys(source.attributes)) if (name !== 'uv') for (let axis = 0; axis < source.attributes[name].itemSize; axis++) expect(mesh.geometry.attributes[name].getComponent(4 + offset, axis)).toBe(source.attributes[name].getComponent(old, axis));
            for (let morph = 0; morph < 2; morph++) for (let axis = 0; axis < 3; axis++) expect(mesh.geometry.morphAttributes.position![morph].getComponent(4 + offset, axis)).toBe(source.morphAttributes.position![morph].getComponent(old, axis));
        }
    });
    it('preserves multiple original material groups and their order, including invisible gaps, and assigns an image across the selected region', () => {
        const geometry = quad(); geometry.setIndex([0, 1, 2, 0, 2, 3, 0, 1, 3, 1, 2, 3]); geometry.addGroup(0, 3, 1); geometry.addGroup(3, 3, 0); geometry.addGroup(9, 3, 1);
        const first = new MeshStandardMaterial(), second = new MeshStandardMaterial(), mesh = new Mesh(geometry, [first, second]); assignFaceTexture(mesh, [1, 3], new Texture());
        expect(mesh.material).toHaveLength(3); expect([0, 1, 2, 3].map(face => faceMaterial(mesh.geometry, face))).toEqual([1, 2, undefined, 2]);
        expect(Array.from(mesh.geometry.index!.array).slice(0, 3)).toEqual([0, 1, 2]); expect(Array.from(mesh.geometry.index!.array).slice(6, 9)).toEqual([0, 1, 3]);
        expect((mesh.material as MeshStandardMaterial[]).slice(0, 2)).toEqual([first, second]);
    });
    it('supports nonindexed meshes without UV and rejects invalid selection or oversized models without mutating the mesh', () => {
        const geometry = quad().toNonIndexed(); geometry.deleteAttribute('uv'); const mesh = new Mesh(geometry, new MeshStandardMaterial()); assignFaceTexture(mesh, [0], new Texture());
        expect(mesh.geometry.getAttribute('uv').count).toBe(9); expect(Array.from(mesh.geometry.index!.array).slice(3)).toEqual([3, 4, 5]);
        const current = mesh.geometry, material = mesh.material; expect(() => assignFaceTexture(mesh, [88], new Texture())).toThrow('失效'); expect(mesh.geometry).toBe(current); expect(mesh.material).toBe(material);
        expect(() => assignFaceTexture(mesh, [], new Texture())).toThrow('至少');
        const oversized = new BufferGeometry().setAttribute('position', new Float32BufferAttribute((100_001 * 3) * 3, 3)), target = new Mesh(oversized, new MeshStandardMaterial());
        expect(() => assignFaceTexture(target, [0], new Texture())).toThrow('10 万'); expect(target.geometry).toBe(oversized);
    });
    it('rejects invalid overlapping material groups transactionally', () => {
        const geometry = quad(); geometry.addGroup(0, 6, 0); geometry.addGroup(0, 3, 1); const materials = [new MeshStandardMaterial(), new MeshStandardMaterial()], target = new Mesh(geometry, materials);
        expect(() => assignFaceTexture(target, [1], new Texture())).toThrow('重叠材质'); expect(target.geometry).toBe(geometry); expect(target.material).toBe(materials);
    });
});
