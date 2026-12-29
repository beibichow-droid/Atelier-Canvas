export function buildEraserInpaintPrompt(names: string[]): string {
    const filtered = names.filter(Boolean);
    const primary = filtered[0] || '红色';
    if (filtered.length <= 1) {
        return `基于原图帮我去除${primary}区域，然后自然补缺${primary}区域，让整体风格保持一致，只去除涂抹区域就行，其他地方不用修改`;
    }
    const joined = filtered.join('、');
    return `基于原图帮我去除图中${joined}等颜色标记区域，然后自然补缺这些标记区域，让整体风格保持一致，只去除涂抹区域就行，其他地方不用修改`;
}
