import { useSyncExternalStore } from 'react';
import {
    bindRecipeSlot,
    bumpProductionRecipeVersion,
    compactRecipeFromHistoryRecord,
    compactRecipeFromProductionRun,
    createRecipeFromSkill,
    duplicateProductionRecipe,
    importProductionRecipeJson,
    normalizeProductionRecipe,
    PRODUCTION_RECIPE_LS_KEY,
    recipeLibraryLimit,
    renameProductionRecipe,
    reviseProductionRecipe,
    type ProductionRecipe,
    type RecipeSlotBinding,
} from '../utils/productionRecipe';
import type { ProductionHistoryRecord } from '../utils/productionHistory';
import type { ProductionRun } from '../utils/productionRun';
import {
    clearMigratedProductionLegacyState,
    getPreloadedProductionState,
    persistProductionState,
    resetProductionStateDomainCacheForTests,
} from '../utils/productionStateSqlite';
import type { CanvasNode, Connection } from '../types';

type Listener = () => void;

let recipes: ProductionRecipe[] = [];
let hydrated = false;
const listeners = new Set<Listener>();
let canvasContextProvider: (() => { nodes: CanvasNode[]; connections: Connection[] }) | null = null;

function emit(): void {
    for (const listener of listeners) listener();
}

function normalizeRecipeList(value: unknown): ProductionRecipe[] {
    if (!Array.isArray(value)) return [];
    const byId = new Map<string, ProductionRecipe>();
    for (const raw of value) {
        const item = normalizeProductionRecipe(raw);
        if (!item) continue;
        const previous = byId.get(item.id);
        if (!previous || item.updatedAt >= previous.updatedAt) byId.set(item.id, item);
    }
    return [...byId.values()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, recipeLibraryLimit());
}

function readLegacyDisk(): ProductionRecipe[] {
    try {
        if (typeof localStorage === 'undefined') return recipes;
        const raw = localStorage.getItem(PRODUCTION_RECIPE_LS_KEY);
        if (!raw) return recipes;
        return normalizeRecipeList(JSON.parse(raw));
    } catch {
        return recipes;
    }
}

function readDisk(): ProductionRecipe[] {
    const sqlite = getPreloadedProductionState<unknown>('recipes');
    if (sqlite.ready && sqlite.value !== null) {
        clearMigratedProductionLegacyState(PRODUCTION_RECIPE_LS_KEY);
        return normalizeRecipeList(sqlite.value);
    }
    const legacy = readLegacyDisk();
    if (sqlite.ready) persistProductionState('recipes', PRODUCTION_RECIPE_LS_KEY, legacy);
    return legacy;
}

function writeDisk(next: ProductionRecipe[]): void {
    recipes = normalizeRecipeList(next);
    persistProductionState('recipes', PRODUCTION_RECIPE_LS_KEY, recipes);
}

function hydrate(): ProductionRecipe[] {
    if (!hydrated) {
        recipes = readDisk();
        hydrated = true;
    }
    return recipes;
}

function upsert(recipe: ProductionRecipe): ProductionRecipe {
    const next = [recipe, ...hydrate().filter((item) => item.id !== recipe.id)];
    writeDisk(next);
    emit();
    return recipe;
}

export function subscribeProductionRecipes(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function listProductionRecipes(): ProductionRecipe[] {
    return hydrate();
}

export function getProductionRecipe(id: string): ProductionRecipe | null {
    return hydrate().find((item) => item.id === id) ?? null;
}

export function saveProductionRecipe(recipe: ProductionRecipe): ProductionRecipe {
    return upsert(recipe);
}

export function saveProductionRecipeFromRun(input: {
    run: ProductionRun;
    skillId?: string;
    skillName?: string;
    nodes?: CanvasNode[];
    connections?: Connection[];
}): ProductionRecipe {
    const canvas = input.nodes ? null : canvasContextProvider?.();
    return upsert(compactRecipeFromProductionRun({
        ...input,
        nodes: input.nodes ?? canvas?.nodes,
        connections: input.connections ?? canvas?.connections,
    }));
}

/** Chat 等非画布子树按需读取最新快照，不订阅节点变化。 */
export function setProductionRecipeCanvasContextProvider(
    provider: (() => { nodes: CanvasNode[]; connections: Connection[] }) | null,
): void {
    canvasContextProvider = provider;
}

export function saveProductionRecipeFromHistory(
    record: ProductionHistoryRecord,
    extra?: { skillId?: string; skillName?: string },
): ProductionRecipe {
    return upsert(compactRecipeFromHistoryRecord({
        name: record.name,
        goal: record.goal,
        projectId: record.projectId,
        runId: record.runId,
        artifacts: record.artifacts,
        events: record.events,
        output: record.delivery?.config,
        skillId: extra?.skillId,
        skillName: extra?.skillName,
    }));
}

export function saveProductionRecipeFromSkill(input: {
    skillId: string;
    skillName: string;
    goal?: string;
    projectId?: string | null;
}): ProductionRecipe {
    return upsert(createRecipeFromSkill(input));
}

export function renameSavedProductionRecipe(id: string, name: string): ProductionRecipe | null {
    const recipe = getProductionRecipe(id);
    if (!recipe) return null;
    return upsert(renameProductionRecipe(recipe, name));
}

export function duplicateSavedProductionRecipe(id: string): ProductionRecipe | null {
    const recipe = getProductionRecipe(id);
    if (!recipe) return null;
    return upsert(duplicateProductionRecipe(recipe));
}

export function bumpSavedProductionRecipeVersion(id: string, summary: string): ProductionRecipe | null {
    const recipe = getProductionRecipe(id);
    if (!recipe) return null;
    return upsert(bumpProductionRecipeVersion(recipe, summary));
}

export function saveProductionRecipeRevision(
    id: string,
    draft: Pick<ProductionRecipe, 'goal' | 'slots'> & {
        output?: ProductionRecipe['output'];
        executionMode?: ProductionRecipe['executionMode'];
        analysisTemplate?: string;
        planningMode?: ProductionRecipe['planningMode'];
        outputCount?: number;
        reviewMode?: ProductionRecipe['reviewMode'];
    },
    summary = '更新模板参数',
): ProductionRecipe | null {
    const recipe = getProductionRecipe(id);
    if (!recipe) return null;
    return upsert(reviseProductionRecipe(recipe, draft, summary));
}

export function bindSavedRecipeSlot(id: string, slotId: string, nodeId: string | undefined): ProductionRecipe | null {
    const recipe = getProductionRecipe(id);
    if (!recipe) return null;
    return upsert(bindRecipeSlot(recipe, slotId, nodeId));
}

export function importSavedProductionRecipe(raw: string): ProductionRecipe | null {
    const recipe = importProductionRecipeJson(raw);
    if (!recipe) return null;
    return upsert(recipe);
}

export function deleteProductionRecipe(id: string): void {
    writeDisk(hydrate().filter((item) => item.id !== id));
    emit();
}

export function useProductionRecipes(): ProductionRecipe[] {
    return useSyncExternalStore(subscribeProductionRecipes, listProductionRecipes, listProductionRecipes);
}

export function resetProductionRecipesForTests(): void {
    recipes = [];
    hydrated = true;
    canvasContextProvider = null;
    resetProductionStateDomainCacheForTests('recipes');
    try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(PRODUCTION_RECIPE_LS_KEY);
    } catch {
        /* ignore */
    }
}

export function simulateProductionRecipesReloadForTests(): void {
    recipes = [];
    hydrated = false;
}

export type { RecipeSlotBinding };
