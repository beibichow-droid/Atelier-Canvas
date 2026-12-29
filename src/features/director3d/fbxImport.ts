export const FBX_BINARY_MAGIC = 'Kaydara FBX Binary  ';
export const FBX_MAX_BYTES = 20 * 1024 * 1024;

const BONE_ALIASES: Record<string, string[]> = {
    hips: ['hips', 'hip', 'pelvis'],
    spine: ['spine', 'spine1', 'spine2'],
    head: ['head'],
    leftarm: ['leftarm', 'leftuparm', 'leftupperarm'],
    leftupleg: ['leftupleg', 'leftupperleg', 'leftthigh'],
};

export const normalizeImportBoneName = (name: string) =>
    name.toLowerCase().replace(/^mixamorig[:_]?/i, '').replace(/[^a-z0-9]/g, '');

export const hasMixamoBoneNames = (names: string[]) => {
    const set = new Set(names.map(normalizeImportBoneName));
    return Object.values(BONE_ALIASES).every((aliases) => aliases.some((name) => set.has(name)));
};

export const inspectFbxHeader = (buffer: ArrayBuffer) => {
    if (buffer.byteLength <= 0 || buffer.byteLength > FBX_MAX_BYTES) {
        return { ok: false as const, message: 'FBX 文件过大或为空（上限 20MB）' };
    }
    const magic = new TextDecoder('ascii').decode(buffer.slice(0, 20));
    if (magic !== FBX_BINARY_MAGIC) {
        return { ok: false as const, message: '仅支持 Mixamo 二进制 FBX' };
    }
    return { ok: true as const };
};
