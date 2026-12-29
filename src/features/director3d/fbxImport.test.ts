import { describe, expect, it } from 'vitest';
import { FBX_BINARY_MAGIC, hasMixamoBoneNames, inspectFbxHeader, normalizeImportBoneName } from './fbxImport';

describe('fbxImport', () => {
    it('normalizes Mixamo bone prefixes', () => {
        expect(normalizeImportBoneName('mixamorig:Hips')).toBe('hips');
        expect(normalizeImportBoneName('mixamorig_LeftUpLeg')).toBe('leftupleg');
    });

    it('accepts a Mixamo-like bone set', () => {
        expect(hasMixamoBoneNames([
            'mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:Head',
            'mixamorig:LeftArm', 'mixamorig:LeftUpLeg',
        ])).toBe(true);
    });

    it('rejects meshes without a body chain', () => {
        expect(hasMixamoBoneNames(['Head', 'Neck'])).toBe(false);
    });

    it('rejects empty or ascii FBX headers', () => {
        expect(inspectFbxHeader(new ArrayBuffer(0)).ok).toBe(false);
        expect(inspectFbxHeader(new TextEncoder().encode('not fbx').buffer).ok).toBe(false);
        const bytes = new Uint8Array(20);
        new TextEncoder().encodeInto(FBX_BINARY_MAGIC, bytes);
        expect(inspectFbxHeader(bytes.buffer).ok).toBe(true);
    });
});
