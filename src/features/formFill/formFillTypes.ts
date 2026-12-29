export type FormShapePresetId = 'tomato' | 'circle' | 'pill' | 'rectangle' | 'square' | 'triangle' | 'custom';

export type FormFillMode = 'text' | 'image';

export type FormLineMode = 'single' | 'stacked';

export type FormMaskScale = 'preserve' | 'fill';

export type FormMaterialId =
    | 'inflatable-vinyl'
    | 'sculpted-clay'
    | 'translucent-jelly'
    | 'liquid-chrome'
    | 'matte-foam'
    | 'custom';

export type FormAspectRatio = '1:1' | '3:4' | '4:3' | '16:9' | '9:16';

export type FormViewMode = 'preview' | 'render' | 'compare';

export interface FormContainerItem {
    id: string;
    name: string;
    preset: FormShapePresetId;
    imageUrl?: string;
}

export interface FormFillImageItem {
    id: string;
    name: string;
    url: string;
}

export interface FormMaterialOption {
    id: FormMaterialId;
    label: string;
    swatchCss: string;
    promptDesc: string;
}

export const FORM_MATERIAL_OPTIONS: FormMaterialOption[] = [
    {
        id: 'inflatable-vinyl',
        label: '充气乙烯基',
        swatchCss: 'radial-gradient(circle at 35% 30%, #ffffff 0%, #f87171 42%, #991b1b 100%)',
        promptDesc: 'taut glossy inflatable PVC balloon vinyl with plump 3D pillowed seams, pinched air-filled creases at tight corners, soft studio specular highlights, and realistic ambient occlusion in the narrow channels between shapes',
    },
    {
        id: 'sculpted-clay',
        label: '手作陶土',
        swatchCss: 'radial-gradient(circle at 35% 30%, #fed7aa 0%, #ea580c 58%, #7c2d12 100%)',
        promptDesc: 'hand-sculpted organic terracotta polymer clay with tactile thumb-pressed folds, soft matte micro-texture, rounded beveled ridges, and clean studio lighting',
    },
    {
        id: 'translucent-jelly',
        label: '半透果冻',
        swatchCss: 'radial-gradient(circle at 32% 28%, #ffffff 0%, #f472b6 36%, #be185d 100%)',
        promptDesc: 'translucent gummy Agar jelly with subsurface scattering, wet gloss, internal light refraction, and soft bouncy rounded edges',
    },
    {
        id: 'liquid-chrome',
        label: '液态镀铬',
        swatchCss: 'linear-gradient(180deg, #ffffff 0%, #cbd5e1 42%, #1e293b 52%, #e2e8f0 100%)',
        promptDesc: 'mirror-polished liquid mercury chrome metal with crisp studio softbox reflections, horizon gradient sheen, and heavy 3D inflated bevels',
    },
    {
        id: 'matte-foam',
        label: '哑光泡棉',
        swatchCss: 'radial-gradient(circle at 35% 30%, #e4e4e7 0%, #71717a 65%, #27272a 100%)',
        promptDesc: 'dense velvety EVA architectural foam with ultra-matte micro-porous texture, soft diffused rim lighting, and crisp die-cut channels',
    },
    {
        id: 'custom',
        label: '自定义材质',
        swatchCss: 'linear-gradient(135deg, #f43f5e, #f59e0b, #10b981, #3b82f6)',
        promptDesc: '',
    },
];

export const FORM_FONT_OPTIONS: Array<{ value: string; label: string }> = [
    { value: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif', label: '思源 / 微软雅黑（中英）' },
    { value: 'Impact, "Arial Black", sans-serif', label: 'Impact 极粗展示体' },
    { value: '"Arial Black", Gadget, sans-serif', label: 'Arial Black 粗黑体' },
    { value: 'Georgia, "Times New Roman", serif', label: 'Georgia 经典衬线' },
    { value: '"Trebuchet MS", Helvetica, sans-serif', label: 'Trebuchet 几何体' },
    { value: 'Consolas, "Courier New", monospace', label: 'Monospace 等宽体' },
];

export const FORM_WEIGHT_OPTIONS: Array<{ value: string; label: string }> = [
    { value: '900', label: '900 特粗' },
    { value: '800', label: '800 超粗' },
    { value: '700', label: '700 粗体' },
    { value: '500', label: '500 中等' },
    { value: '400', label: '400 常规' },
];

export const FORM_RATIO_DIMENSIONS: Record<FormAspectRatio, { w: number; h: number }> = {
    '1:1': { w: 720, h: 720 },
    '3:4': { w: 600, h: 800 },
    '4:3': { w: 800, h: 600 },
    '16:9': { w: 880, h: 495 },
    '9:16': { w: 495, h: 880 },
};

export const FORM_FILL_MODEL_KEY = 'form_fill_model_v1';
export const FORM_FILL_FLOW_RES_KEY = 'form_fill_flow_res_v1';
export const FORM_FILL_FLOW_THINKING_KEY = 'form_fill_flow_thinking_v1';
export const FORM_FILL_SPLIT_CHANNEL_KEY = 'form_fill_split_channel_v1';
