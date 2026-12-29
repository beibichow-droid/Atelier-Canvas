import type { ProductionRecipe, RecipeSlot, RecipeSlotKind } from './productionRecipe';
import type { ProductionTriggerFileEntry, ProductionTriggerFileKind } from './productionTrigger';

export type ProductionTriggerFileMatch = {
    slot: RecipeSlot;
    file: ProductionTriggerFileEntry;
};

export type ProductionTriggerFileMatchResult = {
    matches: ProductionTriggerFileMatch[];
    missingRequiredSlots: RecipeSlot[];
    remainingFiles: ProductionTriggerFileEntry[];
};

function acceptsFile(slotKind: RecipeSlotKind, fileKind: ProductionTriggerFileKind): boolean {
    if (slotKind === 'character' || slotKind === 'scene') return fileKind === 'image';
    return slotKind === fileKind;
}

function nameAffinity(slot: RecipeSlot, file: ProductionTriggerFileEntry): number {
    const label = slot.label.toLocaleLowerCase().replace(/\.[^.]+$/, '').trim();
    const name = file.name.toLocaleLowerCase().replace(/\.[^.]+$/, '').trim();
    if (!label || !name) return 0;
    if (name === label) return 4;
    if (name.includes(label) || label.includes(name)) return 2;
    const tokens = label.split(/[\s_\-—·]+/).filter((token) => token.length >= 2);
    return tokens.some((token) => name.includes(token)) ? 1 : 0;
}

/**
 * 将本轮新素材映射到 Recipe 输入槽。
 * 已有绑定可作为常量素材继续复用；只有未绑定的必填槽必须等待对应文件。
 */
export function matchProductionTriggerFilesToRecipe(
    recipe: ProductionRecipe,
    files: ProductionTriggerFileEntry[],
): ProductionTriggerFileMatchResult {
    const remaining = files.slice();
    const matches: ProductionTriggerFileMatch[] = [];
    const slots = recipe.slots.filter((slot) => slot.role === 'input');
    const unboundSlots = slots
        .filter((slot) => !slot.boundNodeId)
        .sort((a, b) => Number(b.required) - Number(a.required));

    const assignBest = (slot: RecipeSlot, requireAffinity = false): boolean => {
        const compatible = remaining
            .map((file, index) => ({ file, index, affinity: nameAffinity(slot, file) }))
            .filter((item) => acceptsFile(slot.kind, item.file.kind))
            .sort((a, b) => b.affinity - a.affinity || a.index - b.index)[0];
        if (!compatible || (requireAffinity && compatible.affinity <= 0)) return false;
        matches.push({ slot, file: compatible.file });
        remaining.splice(compatible.index, 1);
        return true;
    };

    // 未绑定槽是文件夹自动化的主要入口，先完整满足它们。
    for (const slot of unboundSlots) assignBest(slot);

    // 已绑定槽通常是长期复用的 Logo / 风格参考。只有文件名明确命中槽名时才覆盖。
    const boundSlots = slots.filter((slot) => slot.boundNodeId);
    for (const slot of boundSlots) assignBest(slot, true);

    // 若 Recipe 的同类输入全都有旧绑定，仍允许每类第一个新文件替换第一个槽，
    // 其余文件留在队列供下一轮处理，避免把多张商品图误当成多个固定参考。
    const matchedKinds = new Set(matches.map((item) => item.file.kind));
    for (const file of remaining.slice()) {
        if (matchedKinds.has(file.kind)) continue;
        const slot = boundSlots.find((candidate) =>
            !matches.some((item) => item.slot.id === candidate.id) && acceptsFile(candidate.kind, file.kind));
        if (!slot) continue;
        const index = remaining.indexOf(file);
        matches.push({ slot, file });
        remaining.splice(index, 1);
        matchedKinds.add(file.kind);
    }

    const matchedSlotIds = new Set(matches.map((item) => item.slot.id));
    const missingRequiredSlots = unboundSlots.filter((slot) =>
        slot.required && !slot.boundNodeId && !matchedSlotIds.has(slot.id));

    return { matches, missingRequiredSlots, remainingFiles: remaining };
}
