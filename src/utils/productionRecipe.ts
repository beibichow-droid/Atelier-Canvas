/**
 * Recipe 生产模板：把一次成功的生产收成可复用的输入/输出槽和步骤。
 * 不存金额、Token、凭据或生成结果，只保存可安全复现的生成参数。
 */

import {
    canvasProductionNeedsDiffApproval,
    loadCanvasProductionPermission,
} from './canvasProductionPermission';
import type {
    ProductionArtifact,
    ProductionPermissionProfile,
    ProductionRun,
    ProductionRunEvent,
} from './productionRun';
import type { CanvasNode, Connection } from '../types';

export const PRODUCTION_RECIPE_LS_KEY = 'qiaodoumayi_production_recipes_v1';

export type RecipeSlotKind = 'image' | 'video' | 'character' | 'scene' | 'text' | 'audio';
export type RecipeSlotRole = 'input' | 'output';
export type RecipeInputMode = 'fixed' | 'each-run' | 'random-canvas';
export type RecipeExecutionMode = 'direct' | 'agent-variant';
export type RecipePlanningMode = 'agent' | 'manual' | 'skill';
export type RecipeReviewMode = 'agent' | 'human' | 'skill';

export type RecipeGenerationValue = string | number | boolean;

export type RecipeReferenceBinding = {
    inputSlotId: string;
    inputType?: string;
    referenceRole?: NonNullable<Connection['referenceRole']>;
};

export type RecipeGenerationConfig = {
    model?: string;
    platformGroup?: string;
    ratio?: string;
    resolution?: string;
    duration?: string | number;
    quantity?: number;
    promptTemplate?: string;
    advanced?: Record<string, RecipeGenerationValue>;
};

export type RecipeSlot = {
    id: string;
    role: RecipeSlotRole;
    kind: RecipeSlotKind;
    label: string;
    required: boolean;
    nodeType?: string;
    boundNodeId?: string;
    /** fixed=长期固定参考；each-run=每次指定；random-canvas=每次从当前画布随机选择。 */
    inputMode?: RecipeInputMode;
    /** random-canvas 的明确抽取范围；空数组表示必须先框选素材池，undefined 兼容旧版全画布随机。 */
    poolNodeIds?: string[];
    generation?: RecipeGenerationConfig;
    references?: RecipeReferenceBinding[];
};

export type RecipeStep = {
    id: string;
    action: string;
    summary: string;
    slotIds: string[];
};

export type RecipeVersionEntry = {
    version: number;
    createdAt: number;
    summary: string;
};

export type ProductionRecipeCollisionPolicy = 'increment' | 'skip' | 'overwrite';

export type ProductionRecipeOutputConfig = {
    /** 产物通过画布验收后自动保存到本地目录。 */
    autoSave: boolean;
    /** 绝对目录；桌面文件夹触发时留空会使用监视目录下的“成品”子目录。 */
    directory: string;
    /** 支持 {{recipeName}} / {{outputLabel}} / {{date}} / {{time}} / {{index}} / {{runId}}。 */
    fileNameTemplate: string;
    collisionPolicy: ProductionRecipeCollisionPolicy;
};

export const DEFAULT_PRODUCTION_RECIPE_OUTPUT: ProductionRecipeOutputConfig = {
    autoSave: false,
    directory: '',
    fileNameTemplate: '{{recipeName}}_{{date}}_{{index}}',
    collisionPolicy: 'increment',
};

export type ProductionRecipe = {
    schemaVersion: 1;
    id: string;
    name: string;
    goal: string;
    projectId: string | null;
    sourceRunId?: string;
    sourceSkillId?: string;
    sourceSkillName?: string;
    /** direct 复用保存参数；agent-variant 每次重新看图、分析并改写提示词。 */
    executionMode: RecipeExecutionMode;
    analysisTemplate: string;
    /** 谁负责把一句话需求拆成一套内容。 */
    planningMode: RecipePlanningMode;
    /** manual 模式使用的明确产出数量。 */
    outputCount: number;
    /** 谁负责最终的一致性检查。 */
    reviewMode: RecipeReviewMode;
    slots: RecipeSlot[];
    steps: RecipeStep[];
    output: ProductionRecipeOutputConfig;
    currentVersion: number;
    versions: RecipeVersionEntry[];
    createdAt: number;
    updatedAt: number;
};

export type RecipeSlotBinding = Record<string, string>;

const MAX_RECIPES = 80;
const MAX_STEPS = 24;
const MAX_SLOTS = 16;
const MAX_PROMPT_TEMPLATE = 1800;
const RECIPE_ADVANCED_SETTING_KEYS = [
    'gptImage2Resolution', 'gptImage2AspectRatio',
    'mjMode', 'mjVersion', 'mjOref', 'mjSref', 'mjOw', 'mjSw', 'mjSv', 'mjIw',
    'mjStylize', 'mjChaos', 'mjWeird', 'mjRaw', 'mjHd', 'mjQuality', 'mjExtraParams',
    'mjThinking', 'mjTile', 'mjV9Iw', 'mjV9Raw', 'mjV9Hd', 'mjV9Mode', 'mjV9Quality', 'mjV9Action',
    'useOss', 'ossUploadEnabled', 'isAsync', 'seedanceVolcIsUploadAsset',
    'seedanceVolcGenerateAudio', 'seedanceGenerateAudio',
] as const;

function text(value: unknown, max = 240): string {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function promptTemplate(value: unknown): string {
    return typeof value === 'string' ? value.trim().slice(0, MAX_PROMPT_TEMPLATE) : '';
}

export function recipeInputMode(slot: RecipeSlot): RecipeInputMode {
    if (slot.inputMode === 'fixed' || slot.inputMode === 'each-run' || slot.inputMode === 'random-canvas') {
        return slot.inputMode;
    }
    return slot.boundNodeId ? 'fixed' : 'each-run';
}

export function normalizeProductionRecipeOutput(value: unknown): ProductionRecipeOutputConfig {
    const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const collisionPolicy = ['increment', 'skip', 'overwrite'].includes(String(raw.collisionPolicy))
        ? raw.collisionPolicy as ProductionRecipeCollisionPolicy
        : DEFAULT_PRODUCTION_RECIPE_OUTPUT.collisionPolicy;
    return {
        autoSave: raw.autoSave === true,
        directory: typeof raw.directory === 'string' ? raw.directory.trim().slice(0, 1000) : '',
        fileNameTemplate: typeof raw.fileNameTemplate === 'string' && raw.fileNameTemplate.trim()
            ? raw.fileNameTemplate.trim().slice(0, 240)
            : DEFAULT_PRODUCTION_RECIPE_OUTPUT.fileNameTemplate,
        collisionPolicy,
    };
}

function scalar(value: unknown): RecipeGenerationValue | undefined {
    if (typeof value === 'string') return text(value, 240) || undefined;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    return undefined;
}

function generationFromNode(node?: CanvasNode): RecipeGenerationConfig | undefined {
    if (!node) return undefined;
    const settings = (node.settings || {}) as Record<string, unknown>;
    const model = text(settings.model || settings.modelId, 120) || undefined;
    const platformGroup = text(settings.platformGroup, 120) || undefined;
    const ratio = text(settings.ratio, 40) || undefined;
    const resolution = text(settings.resolution, 40) || undefined;
    const durationRaw = scalar(settings.duration);
    const duration = typeof durationRaw === 'string' || typeof durationRaw === 'number'
        ? durationRaw
        : undefined;
    const quantityRaw = Number(settings.batchCount ?? settings.batchSize);
    const quantity = Number.isFinite(quantityRaw) && quantityRaw > 0
        ? Math.min(64, Math.max(1, Math.round(quantityRaw)))
        : undefined;
    const storedPrompt = promptTemplate(node.prompt || (node.type === 'text-node' ? node.content : '')) || undefined;
    const advanced = Object.fromEntries(
        RECIPE_ADVANCED_SETTING_KEYS.flatMap((key) => {
            const value = scalar(settings[key]);
            return value === undefined ? [] : [[key, value]];
        }),
    );
    const config: RecipeGenerationConfig = {
        model,
        platformGroup,
        ratio,
        resolution,
        duration,
        quantity,
        promptTemplate: storedPrompt,
        advanced: Object.keys(advanced).length > 0 ? advanced : undefined,
    };
    return Object.values(config).some((value) => value !== undefined) ? config : undefined;
}

function normalizeGenerationConfig(value: unknown): RecipeGenerationConfig | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const raw = value as Record<string, unknown>;
    const durationRaw = scalar(raw.duration);
    const quantityRaw = Number(raw.quantity);
    const rawAdvanced = raw.advanced && typeof raw.advanced === 'object' && !Array.isArray(raw.advanced)
        ? raw.advanced as Record<string, unknown>
        : {};
    const advanced = Object.fromEntries(
        RECIPE_ADVANCED_SETTING_KEYS.flatMap((key) => {
            const next = scalar(rawAdvanced[key]);
            return next === undefined ? [] : [[key, next]];
        }),
    );
    const config: RecipeGenerationConfig = {
        model: text(raw.model, 120) || undefined,
        platformGroup: text(raw.platformGroup, 120) || undefined,
        ratio: text(raw.ratio, 40) || undefined,
        resolution: text(raw.resolution, 40) || undefined,
        duration: typeof durationRaw === 'string' || typeof durationRaw === 'number' ? durationRaw : undefined,
        quantity: Number.isFinite(quantityRaw) && quantityRaw > 0
            ? Math.min(64, Math.max(1, Math.round(quantityRaw)))
            : undefined,
        promptTemplate: promptTemplate(raw.promptTemplate) || undefined,
        advanced: Object.keys(advanced).length > 0 ? advanced : undefined,
    };
    return Object.values(config).some((item) => item !== undefined) ? config : undefined;
}

function createId(prefix: string, now = Date.now()): string {
    return `${prefix}-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function recipeSlotKindFromText(value: unknown): RecipeSlotKind {
    const raw = text(value, 80).toLowerCase();
    if (/video|视频|分镜/.test(raw)) return 'video';
    if (/character|角色/.test(raw)) return 'character';
    if (/scene|场景/.test(raw)) return 'scene';
    if (/speech|audio|music|语音|音乐/.test(raw)) return 'audio';
    if (/text|文案|脚本|口播/.test(raw)) return 'text';
    return 'image';
}

export function recipeNodeTypesForSlot(kind: RecipeSlotKind, role: RecipeSlotRole): string[] {
    if (kind === 'video') return role === 'input' ? ['input-image', 'gen-image', 'gen-video'] : ['gen-video'];
    if (kind === 'character') return ['input-image', 'generate-character-image', 'gen-image'];
    if (kind === 'scene') return ['input-image', 'generate-scene-image', 'gen-image'];
    if (kind === 'text') return ['text-node'];
    if (kind === 'audio') return role === 'input' ? ['input-image', 'text-node', 'gen-speech'] : ['gen-music', 'gen-speech'];
    return role === 'input' ? ['input-image', 'preview', 'gen-image'] : ['gen-image'];
}

export function recipeDefaultNodeType(kind: RecipeSlotKind, role: RecipeSlotRole): string {
    return recipeNodeTypesForSlot(kind, role)[role === 'output' ? 0 : 0];
}

function slotFromArtifact(item: ProductionArtifact, index: number, node?: CanvasNode): RecipeSlot {
    const role: RecipeSlotRole = item.kind === 'input' ? 'input' : 'output';
    const kind = recipeSlotKindFromText(`${node?.type || ''} ${node?.previewType || ''} ${item.nodeId}`);
    return {
        id: `slot-${role}-${index + 1}`,
        role,
        kind,
        label: role === 'input' ? `输入 ${index + 1}` : `输出 ${index + 1}`,
        required: true,
        nodeType: node?.type || recipeDefaultNodeType(kind, role),
        boundNodeId: item.nodeId,
        inputMode: role === 'input' ? 'fixed' : undefined,
        generation: role === 'output' ? generationFromNode(node) : undefined,
    };
}

function stepsFromRun(run: { tasks: ProductionRun['tasks']; events: ProductionRunEvent[] }): RecipeStep[] {
    const fromTasks = run.tasks.slice(0, MAX_STEPS).map((task, index) => ({
        id: `step-${index + 1}`,
        action: task.category || 'produce',
        summary: task.title,
        slotIds: [],
    }));
    if (fromTasks.length > 0) return fromTasks;
    return run.events
        .filter((event: ProductionRunEvent) => event.kind === 'tool.completed' && event.ok !== false)
        .slice(0, MAX_STEPS)
        .map((event, index) => ({
            id: `step-${index + 1}`,
            action: event.action || event.tool || 'tool',
            summary: event.summary,
            slotIds: [],
        }));
}

export function compactRecipeFromProductionRun(input: {
    run: {
        id: string;
        projectId: string | null;
        name: string;
        goal: string;
        artifacts: ProductionArtifact[];
        tasks: ProductionRun['tasks'];
        events: ProductionRunEvent[];
        preflight?: { inputNodeCount: number };
        delivery?: ProductionRun['delivery'];
    };
    skillId?: string;
    skillName?: string;
    nodes?: CanvasNode[];
    connections?: Connection[];
    now?: number;
}): ProductionRecipe {
    const now = input.now ?? Date.now();
    const artifacts = input.run.artifacts.slice(-MAX_SLOTS);
    const nodeMap = new Map((input.nodes || []).map((node) => [node.id, node]));
    let slots = artifacts.map((item, index) => slotFromArtifact(item, index, nodeMap.get(item.nodeId)));
    if (slots.length === 0) {
        const inputCount = Math.max(1, input.run.preflight?.inputNodeCount || 1);
        slots = [
            ...Array.from({ length: Math.min(4, inputCount) }, (_, index) => ({
                id: `slot-input-${index + 1}`,
                role: 'input' as const,
                kind: 'image' as const,
                label: `参考图 ${index + 1}`,
                required: index === 0,
                nodeType: 'input-image',
                inputMode: 'each-run' as const,
            })),
            {
                id: 'slot-output-1',
                role: 'output',
                kind: recipeSlotKindFromText(input.run.goal),
                label: '成品',
                required: true,
                nodeType: recipeDefaultNodeType(recipeSlotKindFromText(input.run.goal), 'output'),
            },
        ];
    }
    const slotByNodeId = new Map(
        slots.flatMap((slot) => slot.boundNodeId ? [[slot.boundNodeId, slot] as const] : []),
    );
    slots = slots.map((slot) => {
        if (slot.role !== 'output' || !slot.boundNodeId) return slot;
        const references = (input.connections || []).flatMap((connection): RecipeReferenceBinding[] => {
            if (connection.to !== slot.boundNodeId) return [];
            const inputSlot = slotByNodeId.get(connection.from);
            if (!inputSlot || inputSlot.role !== 'input') return [];
            return [{
                inputSlotId: inputSlot.id,
                inputType: text(connection.inputType, 80) || undefined,
                referenceRole: connection.referenceRole,
            }];
        });
        return input.connections === undefined ? slot : { ...slot, references };
    });
    const name = text(input.run.name, 48) || text(input.run.goal, 36) || '未命名模板';
    return {
        schemaVersion: 1,
        id: createId('recipe', now),
        name,
        goal: text(input.run.goal, 600) || name,
        projectId: input.run.projectId,
        sourceRunId: input.run.id,
        sourceSkillId: text(input.skillId, 120) || undefined,
        sourceSkillName: text(input.skillName, 80) || undefined,
        executionMode: 'direct',
        analysisTemplate: '',
        planningMode: 'manual',
        outputCount: 1,
        reviewMode: 'human',
        slots,
        steps: stepsFromRun(input.run),
        output: input.run.delivery?.config
            ? normalizeProductionRecipeOutput(input.run.delivery.config)
            : { ...DEFAULT_PRODUCTION_RECIPE_OUTPUT },
        currentVersion: 1,
        versions: [{ version: 1, createdAt: now, summary: '从成功生产任务保存' }],
        createdAt: now,
        updatedAt: now,
    };
}

export function compactRecipeFromHistoryRecord(input: {
    name: string;
    goal: string;
    projectId?: string | null;
    runId?: string;
    artifacts?: ProductionArtifact[];
    events?: ProductionRunEvent[];
    output?: ProductionRecipeOutputConfig;
    skillId?: string;
    skillName?: string;
    now?: number;
}): ProductionRecipe {
    const now = input.now ?? Date.now();
    const fakeRun = {
        id: text(input.runId, 128) || createId('run', now),
        projectId: input.projectId ?? null,
        name: text(input.name, 48) || '生产模板',
        goal: text(input.goal, 600),
        artifacts: input.artifacts ?? [],
        tasks: [],
        events: input.events ?? [],
        preflight: { inputNodeCount: (input.artifacts ?? []).filter((item) => item.kind === 'input').length },
        delivery: input.output ? { config: input.output, status: 'disabled' as const, files: [] } : undefined,
    };
    return compactRecipeFromProductionRun({
        run: fakeRun,
        skillId: input.skillId,
        skillName: input.skillName,
        now,
    });
}

export function createRecipeFromSkill(input: {
    skillId: string;
    skillName: string;
    goal?: string;
    projectId?: string | null;
    now?: number;
}): ProductionRecipe {
    const now = input.now ?? Date.now();
    const name = text(input.skillName, 48) || 'Skill 模板';
    const goal = text(input.goal, 600) || `按 Skill「${name}」执行一次结构化生产`;
    const kind = recipeSlotKindFromText(`${input.skillName} ${goal}`);
    return {
        schemaVersion: 1,
        id: createId('recipe', now),
        name,
        goal,
        projectId: input.projectId ?? null,
        sourceSkillId: text(input.skillId, 120) || undefined,
        sourceSkillName: name,
        executionMode: 'direct',
        analysisTemplate: '',
        planningMode: 'manual',
        outputCount: 1,
        reviewMode: 'human',
        slots: [
            {
                id: 'slot-input-1',
                role: 'input',
                kind: kind === 'text' || kind === 'audio' ? 'text' : 'image',
                label: kind === 'video' ? '参考图或分镜' : '参考图',
                required: true,
                nodeType: 'input-image',
                inputMode: 'each-run',
            },
            {
                id: 'slot-output-1',
                role: 'output',
                kind,
                label: '成品',
                required: true,
                nodeType: recipeDefaultNodeType(kind, 'output'),
            },
        ],
        steps: [
            { id: 'step-1', action: 'prepare', summary: '核对输入槽并连接参考', slotIds: ['slot-input-1'] },
            { id: 'step-2', action: 'produce', summary: `按 Skill「${name}」生成输出槽`, slotIds: ['slot-output-1'] },
        ],
        output: { ...DEFAULT_PRODUCTION_RECIPE_OUTPUT },
        currentVersion: 1,
        versions: [{ version: 1, createdAt: now, summary: `从 Skill「${name}」生成` }],
        createdAt: now,
        updatedAt: now,
    };
}

export function normalizeProductionRecipe(value: unknown): ProductionRecipe | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as Record<string, unknown>;
    const id = text(raw.id, 128);
    const name = text(raw.name, 48);
    if (!id || !name) return null;
    const slots = Array.isArray(raw.slots)
        ? raw.slots.slice(0, MAX_SLOTS).flatMap((item, index): RecipeSlot[] => {
            if (!item || typeof item !== 'object') return [];
            const row = item as Record<string, unknown>;
            const role: RecipeSlotRole = row.role === 'output' ? 'output' : 'input';
            const kind = recipeSlotKindFromText(row.kind || row.label);
            const inputMode = row.inputMode === 'fixed' || row.inputMode === 'random-canvas' || row.inputMode === 'each-run'
                ? row.inputMode as RecipeInputMode
                : undefined;
            return [{
                id: text(row.id, 80) || `slot-${index + 1}`,
                role,
                kind,
                label: text(row.label, 80) || (role === 'input' ? `输入 ${index + 1}` : `输出 ${index + 1}`),
                required: row.required !== false,
                nodeType: text(row.nodeType, 80) || recipeDefaultNodeType(kind, role),
                boundNodeId: text(row.boundNodeId, 128) || undefined,
                ...(role === 'input' && inputMode ? { inputMode } : {}),
                ...(role === 'input' && Array.isArray(row.poolNodeIds) ? {
                    poolNodeIds: [...new Set(row.poolNodeIds
                        .map((nodeId) => text(nodeId, 128))
                        .filter(Boolean))].slice(0, 200),
                } : {}),
                generation: role === 'output' ? normalizeGenerationConfig(row.generation) : undefined,
                references: role === 'output' && Array.isArray(row.references)
                    ? row.references.slice(0, MAX_SLOTS).flatMap((reference): RecipeReferenceBinding[] => {
                        if (!reference || typeof reference !== 'object') return [];
                        const item = reference as Record<string, unknown>;
                        const inputSlotId = text(item.inputSlotId, 80);
                        if (!inputSlotId) return [];
                        const allowedRoles = new Set(['primary', 'character', 'pet', 'scene', 'style', 'supplementary']);
                        const rawRole = text(item.referenceRole, 40);
                        return [{
                            inputSlotId,
                            inputType: text(item.inputType, 80) || undefined,
                            referenceRole: allowedRoles.has(rawRole)
                                ? rawRole as RecipeReferenceBinding['referenceRole']
                                : undefined,
                        }];
                    })
                    : undefined,
            }];
        })
        : [];
    const steps = Array.isArray(raw.steps)
        ? raw.steps.slice(0, MAX_STEPS).flatMap((item, index): RecipeStep[] => {
            if (!item || typeof item !== 'object') return [];
            const row = item as Record<string, unknown>;
            return [{
                id: text(row.id, 80) || `step-${index + 1}`,
                action: text(row.action, 80) || 'produce',
                summary: text(row.summary, 240) || `步骤 ${index + 1}`,
                slotIds: Array.isArray(row.slotIds)
                    ? row.slotIds.map((slotId) => text(slotId, 80)).filter(Boolean)
                    : [],
            }];
        })
        : [];
    const currentVersion = Math.max(1, Number(raw.currentVersion) || 1);
    return {
        schemaVersion: 1,
        id,
        name,
        goal: text(raw.goal, 600) || name,
        projectId: raw.projectId == null || text(raw.projectId, 128) === '' ? null : text(raw.projectId, 128),
        sourceRunId: text(raw.sourceRunId, 128) || undefined,
        sourceSkillId: text(raw.sourceSkillId, 120) || undefined,
        sourceSkillName: text(raw.sourceSkillName, 80) || undefined,
        executionMode: raw.executionMode === 'agent-variant' ? 'agent-variant' : 'direct',
        analysisTemplate: promptTemplate(raw.analysisTemplate),
        planningMode: raw.planningMode === 'skill' || raw.planningMode === 'manual' || raw.planningMode === 'agent'
            ? raw.planningMode
            : raw.executionMode === 'agent-variant' ? 'agent' : 'manual',
        outputCount: Math.min(40, Math.max(1, Math.round(Number(raw.outputCount) || 1))),
        reviewMode: raw.reviewMode === 'human' || raw.reviewMode === 'skill' || raw.reviewMode === 'agent'
            ? raw.reviewMode
            : raw.executionMode === 'agent-variant' ? 'agent' : 'human',
        slots,
        steps,
        output: normalizeProductionRecipeOutput(raw.output),
        currentVersion,
        versions: Array.isArray(raw.versions) && raw.versions.length > 0
            ? raw.versions.slice(-20).flatMap((item): RecipeVersionEntry[] => {
                if (!item || typeof item !== 'object') return [];
                const row = item as Record<string, unknown>;
                return [{
                    version: Math.max(1, Number(row.version) || 1),
                    createdAt: Number(row.createdAt) || Date.now(),
                    summary: text(row.summary, 160) || `版本 ${row.version}`,
                }];
            })
            : [{ version: currentVersion, createdAt: Number(raw.createdAt) || Date.now(), summary: '导入' }],
        createdAt: Number(raw.createdAt) || Date.now(),
        updatedAt: Number(raw.updatedAt) || Date.now(),
    };
}

export function renameProductionRecipe(recipe: ProductionRecipe, name: string, now = Date.now()): ProductionRecipe {
    return { ...recipe, name: text(name, 48) || recipe.name, updatedAt: now };
}

export function duplicateProductionRecipe(recipe: ProductionRecipe, now = Date.now()): ProductionRecipe {
    return {
        ...recipe,
        id: createId('recipe', now),
        name: `${recipe.name} 副本`.slice(0, 48),
        currentVersion: 1,
        versions: [{ version: 1, createdAt: now, summary: `复制自 ${recipe.name}` }],
        createdAt: now,
        updatedAt: now,
    };
}

export function bumpProductionRecipeVersion(
    recipe: ProductionRecipe,
    summary: string,
    now = Date.now(),
): ProductionRecipe {
    const version = recipe.currentVersion + 1;
    return {
        ...recipe,
        currentVersion: version,
        versions: [...recipe.versions, { version, createdAt: now, summary: text(summary, 160) || `版本 ${version}` }].slice(-20),
        updatedAt: now,
    };
}

/** 将可视化编辑草稿规范化后保存为一个真实的新版本。 */
export function reviseProductionRecipe(
    recipe: ProductionRecipe,
    draft: Pick<ProductionRecipe, 'goal' | 'slots'> & {
        output?: ProductionRecipeOutputConfig;
        executionMode?: RecipeExecutionMode;
        analysisTemplate?: string;
        planningMode?: RecipePlanningMode;
        outputCount?: number;
        reviewMode?: RecipeReviewMode;
    },
    summary = '更新模板参数',
    now = Date.now(),
): ProductionRecipe {
    const normalized = normalizeProductionRecipe({
        ...recipe,
        goal: draft.goal,
        slots: draft.slots,
        output: draft.output ?? recipe.output,
        executionMode: draft.executionMode ?? recipe.executionMode,
        analysisTemplate: draft.analysisTemplate ?? recipe.analysisTemplate,
        planningMode: draft.planningMode ?? recipe.planningMode,
        outputCount: Math.min(40, Math.max(1, Math.round(draft.outputCount ?? recipe.outputCount))),
        reviewMode: draft.reviewMode ?? recipe.reviewMode,
        currentVersion: recipe.currentVersion,
        versions: recipe.versions,
        createdAt: recipe.createdAt,
        updatedAt: now,
    });
    if (!normalized) return recipe;
    return bumpProductionRecipeVersion(normalized, summary, now);
}

export function bindRecipeSlot(
    recipe: ProductionRecipe,
    slotId: string,
    nodeId: string | undefined,
    now = Date.now(),
): ProductionRecipe {
    return {
        ...recipe,
        slots: recipe.slots.map((slot) =>
            slot.id === slotId ? { ...slot, boundNodeId: text(nodeId, 128) || undefined } : slot,
        ),
        updatedAt: now,
    };
}

export function applyRecipeBindings(recipe: ProductionRecipe, bindings: RecipeSlotBinding): ProductionRecipe {
    return {
        ...recipe,
        slots: recipe.slots.map((slot) => ({
            ...slot,
            boundNodeId: text(bindings[slot.id], 128) || slot.boundNodeId,
        })),
    };
}

/** 在每次运行开始时解析动态输入；固定参考保持不变，随机结果不会写回 Recipe。 */
export function recipePoolCandidateNodes(
    slot: RecipeSlot,
    nodes: Array<Pick<CanvasNode, 'id' | 'type'>>,
    excludedNodeIds: Iterable<string> = [],
): Array<Pick<CanvasNode, 'id' | 'type'>> {
    const allowed = new Set(recipeNodeTypesForSlot(slot.kind, 'input'));
    const excluded = new Set(excludedNodeIds);
    const explicitPool = Array.isArray(slot.poolNodeIds) ? new Set(slot.poolNodeIds) : null;
    return nodes.filter((node) => (
        allowed.has(node.type)
        && !excluded.has(node.id)
        && (!explicitPool || explicitPool.has(node.id))
    ));
}

export function resolveRecipeRuntimeBindings(input: {
    recipe: ProductionRecipe;
    nodes: Array<Pick<CanvasNode, 'id' | 'type'>>;
    bindings?: RecipeSlotBinding;
    random?: () => number;
}): RecipeSlotBinding {
    const result: RecipeSlotBinding = { ...(input.bindings || {}) };
    // 随机槽的旧绑定只是上一次运行的瞬时结果，不能参与下一轮抽样。
    for (const slot of input.recipe.slots) {
        if (slot.role === 'input' && recipeInputMode(slot) === 'random-canvas') {
            delete result[slot.id];
        }
    }
    const used = new Set(Object.values(result).filter(Boolean));
    const random = input.random ?? Math.random;

    for (const slot of input.recipe.slots.filter((item) => item.role === 'input')) {
        const mode = recipeInputMode(slot);
        if (mode !== 'random-canvas') {
            const nodeId = result[slot.id] || slot.boundNodeId;
            if (nodeId) {
                result[slot.id] = nodeId;
                used.add(nodeId);
            }
            continue;
        }
        const candidates = recipePoolCandidateNodes(slot, input.nodes, used);
        if (candidates.length === 0) continue;
        const sample = Math.max(0, Math.min(0.999999, Number(random()) || 0));
        const chosen = candidates[Math.floor(sample * candidates.length)];
        result[slot.id] = chosen.id;
        used.add(chosen.id);
    }
    return result;
}

const RECIPE_POOL_DRAW_LS_KEY = 'qiaodoumayi_production_recipe_pool_draw_v1';
type RecipePoolDrawState = Record<string, { signature: string; remaining: string[] }>;
let recipePoolDrawMemory: RecipePoolDrawState = {};

function loadRecipePoolDrawState(): RecipePoolDrawState {
    try {
        const raw = localStorage.getItem(RECIPE_POOL_DRAW_LS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                recipePoolDrawMemory = parsed as RecipePoolDrawState;
            }
        }
    } catch {
        /* 浏览器存储不可用时，本次会话内仍保持不重复。 */
    }
    return recipePoolDrawMemory;
}

function saveRecipePoolDrawState(state: RecipePoolDrawState): void {
    recipePoolDrawMemory = state;
    try {
        localStorage.setItem(RECIPE_POOL_DRAW_LS_KEY, JSON.stringify(state));
    } catch {
        /* ignore */
    }
}

/** 真正开始运行时才抽取并消费素材池，避免打开面板或预览时提前消耗。 */
export function drawRecipeRuntimeBindings(input: {
    recipe: ProductionRecipe;
    nodes: Array<Pick<CanvasNode, 'id' | 'type'>>;
    bindings?: RecipeSlotBinding;
    random?: () => number;
}): RecipeSlotBinding {
    const result: RecipeSlotBinding = {};
    const random = input.random ?? Math.random;
    const used = new Set<string>();

    for (const slot of input.recipe.slots.filter((item) => item.role === 'input')) {
        if (recipeInputMode(slot) === 'random-canvas') continue;
        const nodeId = input.bindings?.[slot.id] || slot.boundNodeId;
        if (!nodeId) continue;
        result[slot.id] = nodeId;
        used.add(nodeId);
    }

    const state = loadRecipePoolDrawState();
    let changed = false;
    for (const slot of input.recipe.slots.filter(
        (item) => item.role === 'input' && recipeInputMode(item) === 'random-canvas',
    )) {
        const candidates = recipePoolCandidateNodes(slot, input.nodes, used);
        const candidateIds = candidates.map((node) => node.id);
        if (candidateIds.length === 0) continue;
        const signature = [...candidateIds].sort().join('|');
        const stateKey = `${input.recipe.id}:v${input.recipe.currentVersion}:${slot.id}`;
        const previous = state[stateKey];
        let remaining = previous?.signature === signature
            ? previous.remaining.filter((nodeId) => candidateIds.includes(nodeId))
            : [];
        if (remaining.length === 0) remaining = [...candidateIds];
        const sample = Math.max(0, Math.min(0.999999, Number(random()) || 0));
        const index = Math.floor(sample * remaining.length);
        const [nodeId] = remaining.splice(index, 1);
        if (!nodeId) continue;
        result[slot.id] = nodeId;
        used.add(nodeId);
        state[stateKey] = { signature, remaining };
        changed = true;
    }
    if (changed) saveRecipePoolDrawState(state);
    return result;
}

export function resetRecipePoolDrawStateForTests(): void {
    recipePoolDrawMemory = {};
    try {
        localStorage.removeItem(RECIPE_POOL_DRAW_LS_KEY);
    } catch {
        /* ignore */
    }
}

export function exportProductionRecipeJson(recipe: ProductionRecipe): string {
    return JSON.stringify(recipe, null, 2);
}

export function importProductionRecipeJson(raw: string): ProductionRecipe | null {
    try {
        return normalizeProductionRecipe(JSON.parse(raw));
    } catch {
        return null;
    }
}

export function buildRecipeGhostPreview(
    recipe: ProductionRecipe,
    bindings: RecipeSlotBinding = {},
    now = Date.now(),
): {
    id: string;
    runId: string;
    title: string;
    summary: string;
    operations: Array<{
        id: string;
        kind: 'create' | 'update' | 'delete' | 'connect' | 'run';
        label: string;
        nodeId?: string;
        nodeType?: string;
        fromNodeId?: string;
        toNodeId?: string;
    }>;
    createdAt: number;
} {
    const bound = applyRecipeBindings(recipe, bindings);
    type GhostOp = {
        id: string;
        kind: 'create' | 'update' | 'delete' | 'connect' | 'run';
        label: string;
        nodeId?: string;
        nodeType?: string;
        fromNodeId?: string;
        toNodeId?: string;
    };
    const operations: GhostOp[] = bound.slots.flatMap((slot, index): GhostOp[] => {
        if (slot.role === 'output') {
            return [{
                id: `recipe-op-out-${index + 1}`,
                kind: 'create',
                label: `新增 ${slot.label}`,
                nodeType: slot.nodeType || recipeDefaultNodeType(slot.kind, 'output'),
            }];
        }
        if (slot.boundNodeId) {
            return [{
                id: `recipe-op-in-${index + 1}`,
                kind: 'connect',
                label: `连接 ${slot.label}`,
                fromNodeId: slot.boundNodeId,
            }];
        }
        return [{
            id: `recipe-op-in-${index + 1}`,
            kind: 'update',
            label: `选择 ${slot.label}`,
            nodeId: slot.boundNodeId,
        }];
    });
    const createCount = operations.filter((item) => item.kind === 'create').length;
    const connectCount = operations.filter((item) => item.kind === 'connect').length;
    const summaryParts = [
        createCount > 0 ? `新增 ${createCount}` : '',
        connectCount > 0 ? `连接 ${connectCount}` : '',
    ].filter((part) => part.length > 0);
    return {
        id: `recipe-diff-${now.toString(36)}`,
        runId: recipe.id,
        title: `模板预览 · ${recipe.name} v${recipe.currentVersion}`,
        summary: summaryParts.join(' · ') || '按模板检查输入输出槽',
        operations,
        createdAt: now,
    };
}

export function recipeUsesCurrentPermission(
    profile: ProductionPermissionProfile = loadCanvasProductionPermission(),
): ProductionPermissionProfile {
    return profile;
}

export function recipeNeedsGhostPreview(hasApprovedInitialDiff = false): boolean {
    return canvasProductionNeedsDiffApproval({
        profile: loadCanvasProductionPermission(),
        hasApprovedInitialDiff,
    });
}

export function buildRecipeRunBrief(recipe: ProductionRecipe, bindings: RecipeSlotBinding = {}): string {
    const bound = applyRecipeBindings(recipe, bindings);
    const permission = recipeUsesCurrentPermission();
    const inputs = bound.slots
        .filter((slot) => slot.role === 'input')
        .map((slot) => {
            const mode = recipeInputMode(slot);
            const modeLabel = mode === 'fixed'
                ? '固定参考'
                : mode === 'random-canvas'
                    ? `本轮从素材池随机抽取，池内 ${slot.poolNodeIds?.length ?? '兼容'} 张且循环内不重复`
                    : '本轮输入';
            return `- ${slot.label}（${slot.kind}，${modeLabel}）${slot.boundNodeId ? ` → 节点 ${slot.boundNodeId}` : ' → 使用当前选中或已连线参考'}`;
        })
        .join('\n');
    const outputs = bound.slots
        .filter((slot) => slot.role === 'output')
        .map((slot) => {
            const settings = [
                slot.generation?.model ? `模型 ${slot.generation.model}` : '',
                slot.generation?.ratio ? `比例 ${slot.generation.ratio}` : '',
                slot.generation?.resolution ? `清晰度 ${slot.generation.resolution}` : '',
            ].filter(Boolean).join('，');
            return `- ${slot.label}（${slot.kind}${settings ? `；固定参数：${settings}` : ''}）`;
        })
        .join('\n');
    const steps = bound.steps
        .map((step, index) => `${index + 1}. ${step.summary}`)
        .join('\n');
    const planningInstruction = recipe.planningMode === 'manual'
        ? `套系规划：用户指定生产 ${recipe.outputCount} 张；根据目标逐张明确内容，所有图片必须属于同一套。`
        : recipe.planningMode === 'skill'
            ? `套系规划：按来源 Skill「${recipe.sourceSkillName || '当前流程'}」决定张数、内容结构和执行顺序。`
            : '套系规划：由 Agent 先理解业务目标，自主决定合理张数、每张承担的内容与顺序；例如产品任务应规划为风格一致的完整详情页套图，而不是一张孤立图片。';
    const reviewInstruction = recipe.reviewMode === 'human'
        ? '验收方式：先给出整套内容计划并暂停，等待用户确认后再正式生成。'
        : recipe.reviewMode === 'skill'
            ? `验收方式：按来源 Skill「${recipe.sourceSkillName || '当前流程'}」的检查标准逐张验收，不合格项先修正。`
            : '验收方式：Agent 负责中途审核角色、产品、风格、配色、版式与文字的一致性；发现歪图或风格漂移先返工，再提交整套结果。';
    return [
        `按生产模板「${recipe.name}」v${recipe.currentVersion} 执行。`,
        `目标：${recipe.goal}`,
        recipe.sourceSkillName ? `来源 Skill：${recipe.sourceSkillName}` : '',
        recipe.executionMode === 'agent-variant'
            ? '运行方式：智能变种。每次运行都必须重新读取本轮输入图片的真实像素，禁止复用上次的图片分析或最终提示词。'
            : '运行方式：直接复用已保存参数。',
        recipe.executionMode === 'agent-variant'
            ? `固定分析模板：${recipe.analysisTemplate || '分别识别固定参考中必须保持的风格、角色或版式，再识别本轮变化素材的主体与内容；依据两者重新编写完整提示词。'}`
            : '',
        recipe.executionMode === 'agent-variant' ? planningInstruction : '',
        recipe.executionMode === 'agent-variant' ? reviewInstruction : '',
        `当前生产权限档位：${permission}。只改模板范围内的节点，不要动其它画布内容。`,
        '输入槽：',
        inputs || '- 使用当前选中参考',
        '输出槽：',
        outputs || '- 按目标新建成品节点',
        '执行步骤：',
        steps || '1. 核对输入后按模板生成成品',
        recipe.executionMode === 'agent-variant'
            ? '先 get_canvas_state 核对节点，再调用 analyze_canvas_images 重新分析以上输入；严格按固定分析模板先形成整套内容计划，再为每张图生成独立且相互协调的提示词。创建新的独立输出、按职责连接参考并提交；不要覆盖固定参考，不要把生成节点互相连接。'
            : '先 get_canvas_state 核对真实节点和连线，再创建缺失的输出并提交生成。不要重复创建已存在且已绑定的输入。',
    ].filter(Boolean).join('\n');
}

export function recipeLibraryLimit(): number {
    return MAX_RECIPES;
}
