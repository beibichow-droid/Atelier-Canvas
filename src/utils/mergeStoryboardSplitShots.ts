/** 基于提交时的镜头追加裁切结果，同步存储镜头与剧本 JSON，不修改输入数组。 */
export function mergeStoryboardSplitShots(
    previous: readonly Record<string, unknown>[],
    incoming: readonly Record<string, unknown>[],
    layout: { rows: number; cols: number },
) {
    const shots: Record<string, unknown>[] = [...previous, ...incoming.map((shot, index) => ({ ...shot, scene_index: previous.length + index + 1 }))];
    return {
        shots,
        jsonData: JSON.stringify({
            layout_specification: `${layout.rows}x${layout.cols}`,
            total_shots: shots.length,
            shots: shots.map((row, index) => ({
                shot_number: index + 1, shot_size: row.shot_size || '?? (Medium Shot)',
                description_zh: row.description_zh || row.description || '', description_en: row.description_en || row.description || '',
                prompt: row.prompt || '', image_url: row.image_url || '', model: row.model || 'sora-2',
                ratio: row.ratio || '16:9', duration: row.duration || '15s', resolution: row.resolution || '1080P',
            })),
        }, null, 2),
    };
}
