import type { CanvasNode, Connection } from '../types';
import type { CanvasAgentAction } from '../app/canvasDoodle';
import type { ProductionDiffOperation, ProductionDiffPreview } from '../stores/productionDiffPreviewStore';
import type { SafeCanvasAgentState } from './canvasAgentBridgeState';
import type { ProductionTriggerFileEntry } from './productionTrigger';
import type { ProductionApiExternalInput } from '../stores/productionApiGatewayStore';
import {
    applyRecipeBindings,
    recipeInputMode,
    recipeNodeTypesForSlot,
    resolveRecipeRuntimeBindings,
    type ProductionRecipe,
    type ProductionRecipeOutputConfig,
    type RecipeSlot,
    type RecipeSlotBinding,
} from './productionRecipe';
import {
    beginProductionRun,
    deriveProductionPreflight,
    type ProductionArtifact,
    type ProductionRun,
    type ProductionRunTask,
} from './productionRun';

type RecipeCanvasNode = Pick<CanvasNode, 'id' | 'type' | 'nodeName' | 'isGenerating'>;
type RecipeCanvasConnection = Pick<Connection, 'from' | 'to' | 'inputType' | 'referenceRole'>;

export type RecipeExecutionIssueCode =
    | 'missing_required_input'
    | 'bound_node_missing'
    | 'bound_node_type_mismatch'
    | 'no_output_slot'
    | 'project_mismatch'
    | 'generation_already_running'
    | 'output_directory_missing';

export type RecipeExecutionIssue = {
    code: RecipeExecutionIssueCode;
    severity: 'error' | 'warning';
    message: string;
    slotId?: string;
    nodeId?: string;
};

export type RecipeExecutionAction = {
    id: string;
    action: CanvasAgentAction['action'];
    label: string;
    payload: Record<string, unknown>;
    slotId?: string;
    dependsOn: string[];
};

export type ProductionRecipeExecutionPlan = {
    schemaVersion: 1;
    id: string;
    recipeId: string;
    recipeVersion: number;
    recipeName: string;
    goal: string;
    projectId: string | null;
    output: ProductionRecipeOutputConfig;
    createdAt: number;
    valid: boolean;
    issues: RecipeExecutionIssue[];
    resolvedInputBindings: RecipeSlotBinding;
    inputNodeIds: string[];
    outputNodeIds: string[];
    actions: RecipeExecutionAction[];
};

export type ProductionRecipeExecutionResult = {
    ok: boolean;
    runId?: string;
    planId: string;
    completedActionIds: string[];
    outputNodeIds: string[];
    consumedTriggerFiles?: string[];
    error?: string;
};

export type ProductionRecipeExecutionRequestDetail = {
    plan?: ProductionRecipeExecutionPlan;
    recipeId?: string;
    source?: 'panel' | 'trigger' | 'api';
    bindings?: RecipeSlotBinding;
    externalInputs?: ProductionApiExternalInput[];
    triggerFiles?: {
        folderPath: string;
        files: Array<ProductionTriggerFileEntry & { absolutePath: string }>;
    };
    resolve?: (result: ProductionRecipeExecutionResult) => void;
};

function stableHash(value: string): string {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i += 1) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
}

function safeId(value: string): string {
    const normalized = value.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
    return normalized.slice(0, 38) || 'slot';
}

function buildPlanId(recipe: ProductionRecipe, now: number): string {
    return `recipe-run-${safeId(recipe.id)}-v${recipe.currentVersion}-${now.toString(36)}`;
}

function buildOutputNodeId(planId: string, slot: RecipeSlot): string {
    const digest = stableHash(`${planId}:${slot.id}:${slot.nodeType || slot.kind}`);
    return `recipe-${safeId(slot.id)}-${digest}`.slice(0, 96);
}

function recipePrompt(recipe: ProductionRecipe): string {
    const steps = recipe.steps.map((step, index) => `${index + 1}. ${step.summary}`).filter(Boolean);
    return [recipe.goal, steps.length ? `执行要求：\n${steps.join('\n')}` : '']
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 1800);
}

function renderRecipePrompt(recipe: ProductionRecipe, slot: RecipeSlot): string {
    const template = slot.generation?.promptTemplate || recipePrompt(recipe);
    return template.replace(/\{\{\s*(goal|recipeName|outputLabel)\s*\}\}/g, (_match, key: string) => {
        if (key === 'goal') return recipe.goal;
        if (key === 'recipeName') return recipe.name;
        return slot.label;
    }).slice(0, 1800);
}

function generationPayload(slot: RecipeSlot): Record<string, unknown> {
    const generation = slot.generation;
    if (!generation) return {};
    const settings = {
        ...(generation.advanced || {}),
    };
    return {
        ...(generation.model ? { model: generation.model } : {}),
        ...(generation.platformGroup ? { platformGroup: generation.platformGroup } : {}),
        ...(generation.ratio ? { ratio: generation.ratio } : {}),
        ...(generation.resolution ? { resolution: generation.resolution } : {}),
        ...(generation.duration != null ? { duration: generation.duration } : {}),
        ...(generation.quantity ? { batchCount: generation.quantity, batchSize: generation.quantity } : {}),
        settings,
        _recipeExactSettings: true,
    };
}

function isRunnableNodeType(type: string): boolean {
    return new Set([
        'gen-image',
        'gen-video',
        'generate-character-image',
        'generate-scene-image',
        'motion-control',
        'generate-character-video',
        'generate-scene-video',
        'gen-music',
        'gen-speech',
    ]).has(type);
}

function findNode(nodes: RecipeCanvasNode[], nodeId?: string): RecipeCanvasNode | undefined {
    return nodeId ? nodes.find((node) => node.id === nodeId) : undefined;
}

export function compileProductionRecipeExecution(input: {
    recipe: ProductionRecipe;
    bindings?: RecipeSlotBinding;
    projectId?: string | null;
    nodes: RecipeCanvasNode[];
    connections?: RecipeCanvasConnection[];
    now?: number;
    /** 运行按钮已经消费素材池时，使用这组确切绑定，避免编译阶段再次抽取。 */
    resolvedInputBindings?: RecipeSlotBinding;
}): ProductionRecipeExecutionPlan {
    const now = input.now ?? Date.now();
    const resolvedInputBindings = input.resolvedInputBindings
        ? { ...input.resolvedInputBindings }
        : resolveRecipeRuntimeBindings({
            recipe: input.recipe,
            nodes: input.nodes,
            bindings: input.bindings,
        });
    const boundRecipe = applyRecipeBindings(input.recipe, resolvedInputBindings);
    const recipe: ProductionRecipe = {
        ...boundRecipe,
        // random-canvas 没有候选时必须保持未绑定，不能退回上次保存的节点。
        slots: boundRecipe.slots.map((slot) => (
            slot.role === 'input'
            && recipeInputMode(slot) === 'random-canvas'
            && !resolvedInputBindings[slot.id]
                ? { ...slot, boundNodeId: undefined }
                : slot
        )),
    };
    const planId = buildPlanId(recipe, now);
    const nodes = input.nodes ?? [];
    const connections = input.connections ?? [];
    const issues: RecipeExecutionIssue[] = [];

    if (recipe.projectId && input.projectId && recipe.projectId !== input.projectId) {
        issues.push({
            code: 'project_mismatch',
            severity: 'warning',
            message: '模板来自另一个项目；将只使用当前画布中实际存在的绑定节点。',
        });
    }

    if (recipe.output.autoSave && !recipe.output.directory) {
        issues.push({
            code: 'output_directory_missing',
            severity: 'error',
            message: '已开启自动保存，请先选择成品输出目录。',
        });
    }

    for (const slot of recipe.slots.filter((item) => item.role === 'input')) {
        if (!slot.boundNodeId) {
            if (slot.required) {
                issues.push({
                    code: 'missing_required_input',
                    severity: 'error',
                    slotId: slot.id,
                    message: `必填输入「${slot.label}」尚未绑定节点。`,
                });
            }
            continue;
        }
        const node = findNode(nodes, slot.boundNodeId);
        if (!node) {
            issues.push({
                code: 'bound_node_missing',
                severity: 'error',
                slotId: slot.id,
                nodeId: slot.boundNodeId,
                message: `输入「${slot.label}」绑定的节点已经不存在。`,
            });
            continue;
        }
        if (!recipeNodeTypesForSlot(slot.kind, slot.role).includes(node.type)) {
            issues.push({
                code: 'bound_node_type_mismatch',
                severity: 'error',
                slotId: slot.id,
                nodeId: node.id,
                message: `输入「${slot.label}」需要 ${slot.kind} 类型，当前节点是 ${node.type}。`,
            });
        }
    }

    const outputSlots = recipe.slots.filter((slot) => slot.role === 'output');
    if (outputSlots.length === 0) {
        issues.push({
            code: 'no_output_slot',
            severity: 'error',
            message: '模板没有输出槽，无法编译执行计划。',
        });
    }

    const boundInputs = recipe.slots
        .filter((slot) => slot.role === 'input' && slot.boundNodeId && findNode(nodes, slot.boundNodeId))
        .map((slot) => ({ slot, nodeId: slot.boundNodeId! }));
    const inputNodeIds = [...new Set(boundInputs.map((item) => item.nodeId))];
    const actions: RecipeExecutionAction[] = [];
    const outputNodeIds: string[] = [];

    for (const [outputIndex, slot] of outputSlots.entries()) {
        const outputType = slot.nodeType || recipeNodeTypesForSlot(slot.kind, 'output')[0] || 'gen-image';
        const boundOutput = findNode(nodes, slot.boundNodeId);
        if (slot.boundNodeId && !boundOutput) {
            issues.push({
                code: 'bound_node_missing',
                // 输出节点属于可再生资源：旧节点被删除后，本次运行直接新建，
                // 不应像缺少输入素材一样阻断整个流程。
                severity: 'warning',
                slotId: slot.id,
                nodeId: slot.boundNodeId,
                message: `原输出「${slot.label}」已不在画布，本次会自动新建。`,
            });
        }
        if (boundOutput && !recipeNodeTypesForSlot(slot.kind, slot.role).includes(boundOutput.type)) {
            issues.push({
                code: 'bound_node_type_mismatch',
                severity: 'error',
                slotId: slot.id,
                nodeId: boundOutput.id,
                message: `输出「${slot.label}」需要 ${slot.kind} 类型，当前节点是 ${boundOutput.type}。`,
            });
        }
        const outputNodeId = boundOutput?.id || buildOutputNodeId(planId, slot);
        const actualType = boundOutput?.type || outputType;
        outputNodeIds.push(outputNodeId);
        const outputPrefix = `${planId}:output:${outputIndex + 1}`;
        const createId = `${outputPrefix}:create`;
        const prompt = renderRecipePrompt(recipe, slot);
        const exactGeneration = generationPayload(slot);

        if (!boundOutput) {
            const payload: Record<string, unknown> = {
                id: outputNodeId,
                type: actualType,
                nodeName: slot.label,
                forceNew: true,
                agentSequence: false,
                skipAutoRun: true,
                ...exactGeneration,
            };
            if (actualType === 'text-node') payload.content = prompt;
            else if (isRunnableNodeType(actualType)) payload.prompt = prompt;
            actions.push({
                id: createId,
                action: 'create_node',
                label: `创建 ${slot.label}`,
                payload,
                slotId: slot.id,
                dependsOn: [],
            });
        } else if (isRunnableNodeType(actualType)) {
            actions.push({
                id: `${outputPrefix}:update`,
                action: 'update_node',
                label: `更新 ${slot.label}`,
                payload: { nodeId: outputNodeId, prompt, ...exactGeneration },
                slotId: slot.id,
                dependsOn: [],
            });
        }

        const outputActions = actions.filter((action) => action.slotId === slot.id);
        const outputReadyActionId = outputActions[outputActions.length - 1]?.id;
        const connectionActionIds: string[] = [];
        const storedReferences = slot.references || [];
        const referencedInputs = Array.isArray(slot.references)
            ? boundInputs.filter((boundInput) => storedReferences.some((item) => item.inputSlotId === boundInput.slot.id))
            : boundInputs;
        for (const [inputIndex, boundInput] of referencedInputs.entries()) {
            const reference = storedReferences.find((item) => item.inputSlotId === boundInput.slot.id);
            const inputType = reference?.inputType;
            const referenceRole = reference?.referenceRole;
            const alreadyConnected = connections.some((connection) =>
                connection.from === boundInput.nodeId
                && connection.to === outputNodeId
                && (connection.inputType || 'default') === (inputType || 'default')
                && (!referenceRole || connection.referenceRole === referenceRole),
            );
            if (alreadyConnected) continue;
            const actionId = `${outputPrefix}:connect:${inputIndex + 1}`;
            connectionActionIds.push(actionId);
            actions.push({
                id: actionId,
                action: 'connect_nodes',
                label: `连接 ${boundInput.slot.label} → ${slot.label}`,
                payload: {
                    fromNodeId: boundInput.nodeId,
                    toNodeId: outputNodeId,
                    syncReference: true,
                    ...(inputType ? { inputType } : {}),
                    ...(referenceRole ? { referenceRole } : {}),
                },
                slotId: slot.id,
                dependsOn: outputReadyActionId ? [outputReadyActionId] : [],
            });
        }

        if (isRunnableNodeType(actualType)) {
            if (boundOutput?.isGenerating) {
                issues.push({
                    code: 'generation_already_running',
                    severity: 'warning',
                    slotId: slot.id,
                    nodeId: outputNodeId,
                    message: `输出「${slot.label}」当前正在生成，执行时会由画布防重。`,
                });
            }
            actions.push({
                id: `${outputPrefix}:run`,
                action: 'run_generation',
                label: `运行 ${slot.label}`,
                payload: { nodeId: outputNodeId, _recipeExactSettings: true },
                slotId: slot.id,
                dependsOn: connectionActionIds.length > 0
                    ? connectionActionIds
                    : outputReadyActionId ? [outputReadyActionId] : [],
            });
        }
    }

    return {
        schemaVersion: 1,
        id: planId,
        recipeId: recipe.id,
        recipeVersion: recipe.currentVersion,
        recipeName: recipe.name,
        goal: recipe.goal,
        projectId: input.projectId ?? null,
        output: { ...recipe.output },
        createdAt: now,
        valid: !issues.some((issue) => issue.severity === 'error'),
        issues,
        resolvedInputBindings,
        inputNodeIds,
        outputNodeIds,
        actions,
    };
}

export function validateProductionRecipeExecutionPlan(
    plan: ProductionRecipeExecutionPlan,
    state: Pick<SafeCanvasAgentState, 'projectId' | 'nodes'>,
): RecipeExecutionIssue[] {
    const issues = plan.issues.filter((issue) => issue.code !== 'project_mismatch');
    if (plan.projectId && state.projectId && plan.projectId !== state.projectId) {
        issues.push({
            code: 'project_mismatch',
            severity: 'error',
            message: '确认预览后项目已经切换，请回到模板重新预览。',
        });
    }
    for (const nodeId of plan.inputNodeIds) {
        if (!state.nodes.some((node) => node.id === nodeId)) {
            issues.push({
                code: 'bound_node_missing',
                severity: 'error',
                nodeId,
                message: `确认预览后输入节点 ${nodeId} 已不存在，请重新绑定。`,
            });
        }
    }
    return issues;
}

export function recipeExecutionPlanToDiffPreview(
    plan: ProductionRecipeExecutionPlan,
): ProductionDiffPreview {
    const operations: ProductionDiffPreview['operations'] = plan.actions.flatMap((item): ProductionDiffOperation[] => {
        const nodeId = String(item.payload.nodeId || item.payload.id || '').trim() || undefined;
        if (item.action === 'create_node') {
            return [{
                id: item.id,
                kind: 'create' as const,
                label: item.label,
                nodeId,
                nodeType: String(item.payload.type || 'text-node'),
                x: typeof item.payload.x === 'number' ? item.payload.x : undefined,
                y: typeof item.payload.y === 'number' ? item.payload.y : undefined,
            }];
        }
        if (item.action === 'update_node') {
            return [{ id: item.id, kind: 'update' as const, label: item.label, nodeId }];
        }
        if (item.action === 'connect_nodes') {
            return [{
                id: item.id,
                kind: 'connect' as const,
                label: item.label,
                fromNodeId: String(item.payload.fromNodeId || item.payload.from || '') || undefined,
                toNodeId: String(item.payload.toNodeId || item.payload.to || '') || undefined,
            }];
        }
        if (item.action === 'run_generation' || item.action === 'execute_node') {
            return [{ id: item.id, kind: 'run' as const, label: item.label, nodeId }];
        }
        return [];
    });
    const count = (kind: ProductionDiffPreview['operations'][number]['kind']) =>
        operations.filter((operation) => operation.kind === kind).length;
    const summary = [
        count('create') ? `新增 ${count('create')}` : '',
        count('update') ? `修改 ${count('update')}` : '',
        count('connect') ? `连接 ${count('connect')}` : '',
        count('run') ? `运行 ${count('run')}` : '',
    ].filter(Boolean).join(' · ');
    return {
        id: `recipe-diff-${plan.id}`,
        runId: plan.id,
        title: `确定性预览 · ${plan.recipeName} v${plan.recipeVersion}`,
        summary: summary || '无需改动画布',
        operations,
        createdAt: plan.createdAt,
    };
}

export function createProductionRunFromRecipePlan(
    plan: ProductionRecipeExecutionPlan,
    state: SafeCanvasAgentState,
): ProductionRun {
    const base = beginProductionRun({ goal: plan.goal, state, now: plan.createdAt });
    const tasks: ProductionRunTask[] = plan.outputNodeIds.map((nodeId, index) => ({
        ...(plan.actions.some((action) =>
            action.action === 'create_node' && String(action.payload.id || action.payload.nodeId || '') === nodeId)
            ? { note: 'recipe-output:new' }
            : { note: 'recipe-output:bound' }),
        id: `${base.id}:recipe-task:${index + 1}`,
        title: `${plan.recipeName} · 输出 ${index + 1}`,
        category: 'recipe',
        quantity: 1,
        status: 'ready',
        nodeIds: [nodeId],
        priority: 'medium',
        dependsOn: [],
    }));
    const artifacts: ProductionArtifact[] = [
        ...plan.inputNodeIds.map((nodeId) => ({
            nodeId,
            kind: 'input' as const,
            status: 'ready' as const,
        })),
        ...tasks.map((task) => ({
            nodeId: task.nodeIds[0],
            taskId: task.id,
            kind: 'output' as const,
            status: 'pending' as const,
        })),
    ];
    const next: ProductionRun = {
        ...base,
        name: `${plan.recipeName} v${plan.recipeVersion}`,
        recipeId: plan.recipeId,
        recipeVersion: plan.recipeVersion,
        delivery: {
            config: { ...plan.output },
            status: plan.output.autoSave ? 'pending' : 'disabled',
            files: [],
        },
        status: 'running',
        tasks,
        artifacts,
        updatedAt: Date.now(),
    };
    return { ...next, preflight: deriveProductionPreflight(next) };
}

export function requestProductionRecipeExecution(
    plan: ProductionRecipeExecutionPlan,
): Promise<ProductionRecipeExecutionResult> {
    if (typeof window === 'undefined') {
        return Promise.resolve({
            ok: false,
            planId: plan.id,
            completedActionIds: [],
            outputNodeIds: plan.outputNodeIds,
            error: '当前环境无法执行画布配方。',
        });
    }
    return new Promise((resolve) => {
        window.dispatchEvent(new CustomEvent<ProductionRecipeExecutionRequestDetail>(
            'productionRecipeExecuteRequested',
            { detail: { plan, source: 'panel', resolve } },
        ));
    });
}
