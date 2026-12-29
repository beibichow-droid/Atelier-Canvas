export type Field = {
    type: string; description?: string; enum?: (string | number | boolean)[];
    minimum?: number; maximum?: number; minLength?: number; maxLength?: number;
    items?: Field; minItems?: number; maxItems?: number; properties?: Record<string, Field>; required?: string[]; additionalProperties?: false;
};
export const text = (description: string, maxLength = 4000): Field => ({ type: 'string', description, maxLength });
export const num = (minimum: number, maximum: number, description = '', integer = true): Field => ({ type: integer ? 'integer' : 'number', minimum, maximum, description });
export const choice = (values: (string | number)[], description = ''): Field => ({ type: typeof values[0] === 'number' ? 'number' : 'string', enum: values, description });
export const bool: Field = { type: 'boolean' };
export const array = (items: Field, maxItems: number, minItems = 1): Field => ({ type: 'array', items, minItems, maxItems });
export const object = (properties: Record<string, Field>, required: string[] = []): Field => ({ type: 'object', properties, required, additionalProperties: false });
export const image = num(1, 10000, '当前会话 images 中的原图编号，从 1 开始；不是文件编号。');
export const file = num(1, 10000, '当前会话 files 中的原始附件编号，从 1 开始；不接受任意路径或 URL。');
export const video = num(1, 10000, '当前会话 videos 中的视频编号，从 1 开始。');

/** Describes only selected, public draft fields. Provider keys and stored asset identities never enter this schema. */
export function fieldsFromDefaults(value: Record<string, unknown>, overrides: Record<string, Field> = {}): Record<string, Field> {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, overrides[key] || (typeof v === 'boolean' ? bool : typeof v === 'number' ? { type: 'number', description: key } : typeof v === 'string' ? text(key) : object(fieldsFromDefaults(v as Record<string, unknown>)))]));
}

export function checkField(value: unknown, field: Field, key: string): void {
    if (field.type === 'object') {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${key} 必须是对象`);
        const input = value as Record<string, unknown>;
        for (const name of field.required || []) if (input[name] === undefined) throw new Error(`缺少 ${key}.${name}`);
        for (const [name, child] of Object.entries(input)) {
            const childField = Object.hasOwn(field.properties || {}, name) ? field.properties![name] : undefined;
            if (!childField) throw new Error(`不支持参数 ${key}.${name}，请读取 get_toolbox_tool`);
            checkField(child, childField, `${key}.${name}`);
        }
        return;
    }
    if (field.type === 'array') {
        if (!Array.isArray(value) || value.length < (field.minItems ?? 0) || value.length > (field.maxItems ?? 4)) throw new Error(`${key} 数组超出范围`);
        value.forEach((item, i) => checkField(item, field.items!, `${key}[${i}]`)); return;
    }
    if (typeof value !== (field.type === 'integer' ? 'number' : field.type)) throw new Error(`${key} 类型错误`);
    if (typeof value === 'number' && (!Number.isFinite(value) || field.type === 'integer' && !Number.isInteger(value) || value < (field.minimum ?? -Infinity) || value > (field.maximum ?? Infinity))) throw new Error(`${key} 超出范围`);
    if (typeof value === 'string' && (value.length < (field.minLength ?? 0) || value.length > (field.maxLength ?? 4000))) throw new Error(`${key} 长度超出范围`);
    if (field.enum && !field.enum.includes(value as string | number | boolean)) throw new Error(`${key} 不在可选值中`);
}

/** Reject normalizer coercion instead of silently changing an agent's requested operation. */
export function assertNormalized(input: Record<string, unknown>, normalized: object, path = 'options') {
    for (const [key, value] of Object.entries(input)) {
        const actual = (normalized as Record<string, unknown>)[key];
        if (value && typeof value === 'object' && !Array.isArray(value)) assertNormalized(value as Record<string, unknown>, actual as object, `${path}.${key}`);
        else if (JSON.stringify(value) !== JSON.stringify(actual)) throw new Error(`${path}.${key} 不符合原工具的取值范围，请读取工具说明`);
    }
}
