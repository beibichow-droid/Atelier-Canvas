import { matchProductionTriggerFilesToRecipe } from '../../utils/productionTriggerFiles';
import type { RecipeImportRequest } from './recipeImportTypes';
import { attachRecipeFilePath, importRecipeText, productionExternalInputMime, recipeInputPosition } from './recipeImportPolicy';

/** Folder matching/consumption stays separate from URL/API validation. */
export async function importRecipeTriggerInputs({ recipe, detail, bindings, consumedFiles, runtime }: RecipeImportRequest) {
    const trigger = detail.triggerFiles;
    if (!trigger?.files.length) return;
    const matched = matchProductionTriggerFilesToRecipe(recipe, trigger.files);
    if (matched.missingRequiredSlots.length) throw new Error(`监视文件夹仍缺少：${matched.missingRequiredSlots.map((slot) => slot.label).join('、')}`);
    if (!matched.matches.length) throw new Error('新增文件与 Recipe 输入类型不匹配。');
    const origin = runtime.getOrigin();
    for (const [index, item] of matched.matches.entries()) {
        runtime.assertCurrent();
        const position = recipeInputPosition(origin, index);
        let nodeId = '';
        if (item.file.kind === 'text') {
            const read = await runtime.readTriggerText(trigger.folderPath, item.file.name);
            nodeId = importRecipeText(runtime, item.file.name, read.content, position, { _productionTriggerFile: item.file.name });
        } else {
            const source = trigger.files.find((file) => file.name === item.file.name);
            if (!source?.absolutePath) throw new Error(`无法定位监视文件「${item.file.name}」。`);
            const bytes = await runtime.readFile(source.absolutePath);
            const file = attachRecipeFilePath(new File([bytes], item.file.name, {
                type: productionExternalInputMime({ kind: item.file.kind }, item.file.name),
            }), source.absolutePath);
            runtime.assertCurrent();
            nodeId = await runtime.importMedia(file, position.x, position.y);
        }
        runtime.assertCurrent();
        if (!nodeId) throw new Error(`无法把「${item.file.name}」导入画布。`);
        bindings[item.slot.id] = nodeId;
        consumedFiles.push(item.file.name);
    }
}
