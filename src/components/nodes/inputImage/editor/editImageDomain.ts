export const EDIT_IMAGE_RATIO_OPTIONS = ['Auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] as const;

export type EditImageLayerRecord = {
    id: string;
    name: string;
    content: string;
    bounds: { x: number; y: number; width: number; height: number };
    resultWidth?: number;
    resultHeight?: number;
    opacity: number;
    visible?: boolean;
};

export const EDIT_IMAGE_MAX_REFERENCES = 5;

export function isEditImageRefReplaceIntent(prompt: string, refCount: number): boolean {
    if (refCount <= 0) return false;
    const p = prompt.trim();
    return /@\d+/.test(p) || /替换|换成|换为|改为|换掉|换走/.test(p);
}
