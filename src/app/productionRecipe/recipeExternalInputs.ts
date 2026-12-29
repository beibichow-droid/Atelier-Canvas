import type { RecipeImportRequest } from './recipeImportTypes';
import { attachRecipeFilePath, importRecipeText, productionExternalInputMime, productionExternalInputName, recipeInputPosition } from './recipeImportPolicy';

/** External API inputs retain their size limits and use the existing canvas media importer. */
export async function importRecipeExternalInputs({ recipe, detail, bindings, runtime }: RecipeImportRequest) {
    const origin = runtime.getOrigin();
    for (const [index, input] of (detail.externalInputs || []).entries()) {
        runtime.assertCurrent();
        const slot = recipe.slots.find((item) => item.role === 'input' && item.id === input.slotId);
        if (!slot) throw new Error(`Recipe 中不存在输入槽「${input.slotId}」。`);
        const name = productionExternalInputName(input, index);
        const position = recipeInputPosition(origin, index);
        let nodeId = '';
        if (input.text || slot.kind === 'text') {
            let content = input.text || '';
            if (!content && (input.url || input.filePath)) {
                const blob = input.filePath
                    ? new Blob([await runtime.readFile(input.filePath)], { type: 'text/plain' })
                    : await runtime.download(input.url!, 30_000);
                if (blob.size > 2 * 1024 * 1024) throw new Error(`文本素材「${name}」超过 2MB。`);
                content = (await blob.text()).slice(0, 100_000);
            }
            if (!content.trim()) throw new Error(`文本素材「${name}」为空。`);
            nodeId = importRecipeText(runtime, name, content, position, { _productionExternalSource: input.source || 'api' });
        } else {
            let blob: Blob;
            if (input.filePath) blob = new Blob([await runtime.readFile(input.filePath)], { type: productionExternalInputMime(input, name) });
            else if (input.url) blob = await runtime.download(input.url, 60_000);
            else throw new Error(`外部素材「${name}」缺少 URL 或文件路径。`);
            if (!blob.size) throw new Error(`外部素材「${name}」没有可用内容。`);
            if (blob.size > 120 * 1024 * 1024) throw new Error(`外部素材「${name}」超过 120MB。`);
            const file = attachRecipeFilePath(new File([blob], name, {
                type: productionExternalInputMime(input, name, blob.type),
            }), input.filePath);
            runtime.assertCurrent();
            nodeId = await runtime.importMedia(file, position.x, position.y);
        }
        runtime.assertCurrent();
        if (!nodeId) throw new Error(`无法把外部素材「${name}」导入画布。`);
        bindings[input.slotId] = nodeId;
    }
}
