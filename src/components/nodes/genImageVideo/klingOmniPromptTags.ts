/** 可灵 Omni：确认上传/选主体后一次性写入提示词标记，避免上传过程中反复 updateNode 闪动 */

export function replaceKlingImageTagsInPrompt(prompt: string, imageCount: number): string {
    let updated = (prompt || '').replace(/<<<image_\d+>>>/g, '').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < imageCount; i++) {
        const tag = `<<<image_${i + 1}>>>`;
        updated = (updated ? `${updated} ` : '') + tag;
    }
    return updated.trim();
}

export function replaceKlingElementTagsInPrompt(prompt: string, elementCount: number): string {
    let updated = (prompt || '').replace(/<<<element_\d+>>>/g, '').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < elementCount; i++) {
        const tag = `<<<element_${i + 1}>>>`;
        updated = (updated ? `${updated} ` : '') + tag;
    }
    return updated.trim();
}
