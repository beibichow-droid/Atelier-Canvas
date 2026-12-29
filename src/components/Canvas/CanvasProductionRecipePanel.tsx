import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookCopy, CheckCircle2, ChevronDown, Copy, Download, FolderOpen, Image as ImageIcon, Lock, Minus, MoreHorizontal, Pencil, Play, Plus, RefreshCw, ShieldCheck, Shuffle, Sparkles, Trash2, Upload, UserCheck, X, Bookmark, Save, SlidersHorizontal } from 'lucide-react';
import { loadPlatformGroupTokens } from '../../utils/platformGroupTokens';
import { NodeParamDropdown, type NodeDropdownActive, type NodeParamOption } from '../UI/NodeParamDropdown';
import type { CanvasNode, Connection } from '../../types';
import {
    exportProductionRecipeJson,
    buildRecipeRunBrief,
    drawRecipeRuntimeBindings,
    recipeInputMode,
    recipeNeedsGhostPreview,
    recipeNodeTypesForSlot,
    recipePoolCandidateNodes,
    type ProductionRecipe,
    type RecipeInputMode,
    type RecipeSlot,
    type RecipeSlotBinding,
} from '../../utils/productionRecipe';
import { getCanvasNodeThumbSyncUrl } from '../../utils/canvasNodeThumbUrl';
import {
    compileProductionRecipeExecution,
    recipeExecutionPlanToDiffPreview,
    requestProductionRecipeExecution,
    type ProductionRecipeExecutionPlan,
} from '../../utils/productionRecipeExecution';
import {
    requestProductionDiffPreview,
    resolveProductionDiffPreview,
    useProductionDiffPreview,
    type ProductionDiffPreview,
} from '../../stores/productionDiffPreviewStore';
import {
    bindSavedRecipeSlot,
    bumpSavedProductionRecipeVersion,
    deleteProductionRecipe,
    duplicateSavedProductionRecipe,
    importSavedProductionRecipe,
    renameSavedProductionRecipe,
    saveProductionRecipeRevision,
    useProductionRecipes,
} from '../../stores/productionRecipeStore';
import { closeProductionRecipePanel, getProductionRecipeFocusId, useProductionRecipePanelOpen } from '../../stores/productionRecipePanelOpenStore';
import { useProductionCenterState } from '../../stores/productionCenterStore';
import { CanvasProductionCenterNav } from './CanvasProductionCenterNav';
import { pickProductionOutputDirectory } from '../../utils/productionRecipeOutput';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const INPUT_MODE_OPTIONS: Array<{ value: RecipeInputMode; label: string; icon: typeof Lock }> = [
    { value: 'fixed', label: '固定参考', icon: Lock },
    { value: 'each-run', label: '每次指定', icon: RefreshCw },
    { value: 'random-canvas', label: '素材池抽取', icon: Shuffle },
];

const RECIPE_VISUAL_INPUT_TYPES = new Set([
    'input-image', 'preview', 'gen-image', 'generate-character-image', 'generate-scene-image',
]);

export function CanvasProductionRecipePanel({
    isDark,
    projectId,
    nodes,
    selectedNodeIds,
    connections,
}: {
    isDark: boolean;
    projectId?: string | null;
    nodes: CanvasNode[];
    selectedNodeIds: Set<string>;
    connections: Connection[];
}) {
    useUiLanguage();
    const open = useProductionRecipePanelOpen();
    const center = useProductionCenterState();
    const recipes = useProductionRecipes();
    const [projectOnly, setProjectOnly] = useState(true);
    const [selectedId, setSelectedId] = useState<string | null>(getProductionRecipeFocusId());
    const [renameId, setRenameId] = useState<string | null>(null);
    const [renameValue, setRenameValue] = useState('');
    const importRef = useRef<HTMLInputElement>(null);
    const pendingPreview = useProductionDiffPreview();
    const recipePreview = pendingPreview?.id.startsWith('recipe-diff-') ? pendingPreview : null;

    useEffect(() => {
        if (!open && recipePreview) resolveProductionDiffPreview(recipePreview.id, false);
    }, [open, recipePreview]);

    useEffect(() => {
        if (center.focusRecipeId) setSelectedId(center.focusRecipeId);
    }, [center.focusRecipeId]);

    const filtered = useMemo(
        () => recipes.filter((item) => !projectOnly || !projectId || item.projectId === projectId || !item.projectId),
        [projectId, projectOnly, recipes],
    );
    const selected = filtered.find((item) => item.id === selectedId) ?? filtered[0] ?? null;

    if (!open) return null;

    return (
        <aside className={`production-history-panel production-recipe-panel ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi("生产模板")}>
            <header className="production-history-panel__head">
                <strong><Bookmark size={14} />{tUi(" 生产模板")}</strong>
                <span>{tUi("框选素材，交给 Agent 完成整套")}</span>
                <button
                    type="button"
                    className="production-panel-close"
                    onClick={() => {
                        if (recipePreview) resolveProductionDiffPreview(recipePreview.id, false);
                        closeProductionRecipePanel();
                    }}
                    title={tUi("关闭")}
                >
                    <X size={14} />
                </button>
            </header>
            <CanvasProductionCenterNav />
            <div className="production-history-panel__filters">
                <button type="button" className={projectOnly ? 'is-on' : ''} onClick={() => setProjectOnly(true)}>{tUi("当前项目")}</button>
                <button type="button" className={!projectOnly ? 'is-on' : ''} onClick={() => setProjectOnly(false)}>{tUi("全部模板")}</button>
                <button type="button" className="production-recipe-import-btn" title={tUi("导入 JSON")} onClick={() => importRef.current?.click()}>
                    <Upload size={12} />{tUi(" 导入")}</button>
                <input
                    ref={importRef}
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (!file) return;
                        void file.text().then((raw) => importSavedProductionRecipe(raw));
                    }}
                />
            </div>
            {recipePreview ? <RecipeDiffApproval preview={recipePreview} /> : null}
            <div className="production-history-panel__body">
                <ul className="production-history-panel__list">
                    {filtered.length === 0 ? <li className="is-empty">{tUi("还没有常用流程。完成一次生产后可以保存，下次直接复用。")}</li> : null}
                    {filtered.map((recipe) => (
                        <li key={recipe.id}>
                            <button
                                type="button"
                                className={selected?.id === recipe.id ? 'is-selected' : ''}
                                onClick={() => setSelectedId(recipe.id)}
                            >
                                <b>{recipe.name}</b>
                                <small>v{recipe.currentVersion} · {recipe.executionMode === 'agent-variant'
                                    ? tUi("{0} 固定 / {1} 池", recipe.slots.filter((slot) => slot.role === 'input' && recipeInputMode(slot) === 'fixed').length, recipe.slots.reduce((count, slot) => count + (slot.poolNodeIds?.length || 0), 0))
                                    : tUi("{0} 入 / {1} 出", recipe.slots.filter((slot) => slot.role === 'input').length, recipe.slots.filter((slot) => slot.role === 'output').length)}</small>
                            </button>
                        </li>
                    ))}
                </ul>
                {selected ? (
                    <RecipeDetail
                        key={selected.id}
                        recipe={selected}
                        isDark={isDark}
                        nodes={nodes}
                        selectedNodeIds={selectedNodeIds}
                        connections={connections}
                        projectId={projectId}
                        renameId={renameId}
                        renameValue={renameValue}
                        onRenameStart={() => {
                            setRenameId(selected.id);
                            setRenameValue(selected.name);
                        }}
                        onRenameValue={setRenameValue}
                        onRenameCommit={() => {
                            renameSavedProductionRecipe(selected.id, renameValue);
                            setRenameId(null);
                        }}
                        previewPending={Boolean(recipePreview)}
                    />
                ) : null}
            </div>
        </aside>
    );
}

function RecipeFieldDropdown({
    scopeId,
    dropdownType,
    value,
    options,
    isDark,
    activeDropdown,
    setActiveDropdown,
    onSelect,
    disabled,
}: {
    scopeId: string;
    dropdownType: string;
    value: string;
    options: NodeParamOption[];
    isDark: boolean;
    activeDropdown: NodeDropdownActive;
    setActiveDropdown: React.Dispatch<React.SetStateAction<NodeDropdownActive>>;
    onSelect: (value: string) => void;
    disabled?: boolean;
}) {
    useUiLanguage();
    return (
        <NodeParamDropdown
            scopeId={scopeId}
            dropdownType={dropdownType}
            value={value}
            options={options}
            isDark={isDark}
            activeDropdown={activeDropdown}
            setActiveDropdown={setActiveDropdown}
            onSelect={onSelect}
            disabled={disabled}
            className="production-recipe-param-dropdown"
            menuPlacement="auto"
            minMenuWidth={132}
            menuZIndex={10450}
            maxMenuHeight={260}
        />
    );
}

function RecipeNodeStrip({ nodes, emptyText }: { nodes: CanvasNode[]; emptyText: string }) {
    useUiLanguage();
    if (nodes.length === 0) return <div className="production-recipe-node-strip is-empty"><span>{emptyText}</span></div>;
    return (
        <div className="production-recipe-node-strip" title={nodes.map((node) => node.nodeName || node.id).join('、')}>
            {nodes.slice(0, 6).map((node) => {
                const src = getCanvasNodeThumbSyncUrl(node);
                return (
                    <span key={node.id} className="production-recipe-node-thumb">
                        {src ? <img src={src} alt={node.nodeName || tUi("画布素材")} /> : <ImageIcon size={14} />}
                    </span>
                );
            })}
            {nodes.length > 6 ? <b>+{nodes.length - 6}</b> : null}
            <small>{nodes.length}{tUi(" 张")}</small>
        </div>
    );
}

function RecipeDetail({
    recipe,
    isDark,
    nodes,
    selectedNodeIds,
    connections,
    projectId,
    renameId,
    renameValue,
    onRenameStart,
    onRenameValue,
    onRenameCommit,
    previewPending,
}: {
    recipe: ProductionRecipe;
    isDark: boolean;
    nodes: CanvasNode[];
    selectedNodeIds: Set<string>;
    connections: Connection[];
    projectId?: string | null;
    renameId: string | null;
    renameValue: string;
    onRenameStart: () => void;
    onRenameValue: (value: string) => void;
    onRenameCommit: () => void;
    previewPending: boolean;
}) {
    useUiLanguage();
    const [running, setRunning] = useState(false);
    const [executionError, setExecutionError] = useState('');
    const [draft, setDraft] = useState<ProductionRecipe | null>(null);
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const shownRecipe = draft ?? recipe;
    const bindings: RecipeSlotBinding = useMemo(() => Object.fromEntries(
        shownRecipe.slots.filter((slot) => slot.boundNodeId).map((slot) => [slot.id, slot.boundNodeId!]),
    ), [shownRecipe.slots]);
    const executionPlan = useMemo(() => compileProductionRecipeExecution({
        recipe: shownRecipe,
        bindings,
        projectId,
        nodes,
        connections,
    }), [bindings, connections, nodes, projectId, shownRecipe]);
    const blockingIssues = executionPlan.issues.filter((issue) => issue.severity === 'error');
    const warningIssues = executionPlan.issues.filter((issue) => issue.severity === 'warning');
    const inputSlots = shownRecipe.slots.filter((slot) => slot.role === 'input');
    const outputSlots = shownRecipe.slots.filter((slot) => slot.role === 'output');
    const fixedSlots = inputSlots.filter((slot) => recipeInputMode(slot) === 'fixed');
    const poolSlot = inputSlots.find((slot) => recipeInputMode(slot) === 'random-canvas');
    const fixedNodes = fixedSlots.flatMap((slot) => {
        const node = slot.boundNodeId ? nodes.find((item) => item.id === slot.boundNodeId) : undefined;
        return node ? [node] : [];
    });
    const poolNodes = (poolSlot?.poolNodeIds || []).flatMap((nodeId) => {
        const node = nodes.find((item) => item.id === nodeId);
        return node ? [node] : [];
    });
    const selectedVisualNodes = nodes.filter(
        (node) => selectedNodeIds.has(node.id) && RECIPE_VISUAL_INPUT_TYPES.has(node.type),
    );
    const selectedPoolNodes = selectedVisualNodes.filter(
        (node) => !fixedNodes.some((fixedNode) => fixedNode.id === node.id),
    );

    const captureFixedSelection = () => {
        if (!draft || selectedVisualNodes.length === 0) return;
        const suffix = Date.now().toString(36);
        const nextFixedSlots: RecipeSlot[] = selectedVisualNodes.map((node, index) => ({
            id: `slot-fixed-${suffix}-${index + 1}`,
            role: 'input',
            kind: 'image',
            label: node.nodeName || `固定参考 ${index + 1}`,
            required: true,
            nodeType: node.type,
            boundNodeId: node.id,
            inputMode: 'fixed',
        }));
        const fixedIds = new Set(selectedVisualNodes.map((node) => node.id));
        const randomSlots = draft.slots
            .filter((slot) => slot.role === 'input' && recipeInputMode(slot) === 'random-canvas')
            .map((slot) => ({
                ...slot,
                poolNodeIds: (slot.poolNodeIds || []).filter((nodeId) => !fixedIds.has(nodeId)),
            }));
        setDraft({
            ...draft,
            slots: [
                ...nextFixedSlots,
                ...randomSlots,
                ...draft.slots.filter((slot) => slot.role === 'output'),
            ],
        });
    };

    const capturePoolSelection = () => {
        if (!draft || selectedPoolNodes.length === 0) return;
        const existingPool = draft.slots.find(
            (slot) => slot.role === 'input' && recipeInputMode(slot) === 'random-canvas',
        );
        const nextPool: RecipeSlot = {
            ...(existingPool || {
                id: `slot-pool-${Date.now().toString(36)}`,
                role: 'input' as const,
                kind: 'image' as const,
                label: '变化素材池',
                required: true,
                nodeType: 'input-image',
            }),
            inputMode: 'random-canvas',
            boundNodeId: undefined,
            poolNodeIds: selectedPoolNodes.map((node) => node.id),
        };
        setDraft({
            ...draft,
            slots: [
                ...draft.slots.filter((slot) => slot.role === 'input' && recipeInputMode(slot) !== 'random-canvas'),
                nextPool,
                ...draft.slots.filter((slot) => slot.role === 'output'),
            ],
        });
    };

    const renderSlotBinding = (slot: RecipeSlot) => {
        const mode = slot.role === 'input' ? recipeInputMode(slot) : null;
        const allowed = new Set(recipeNodeTypesForSlot(slot.kind, slot.role));
        const candidates = mode === 'random-canvas'
            ? recipePoolCandidateNodes(slot, nodes)
            : nodes.filter((node) => allowed.has(node.type));
        const boundNode = slot.boundNodeId ? nodes.find((node) => node.id === slot.boundNodeId) : null;
        const patchSlot = (patch: Partial<RecipeSlot>) => {
            if (!draft) return;
            setDraft({
                ...draft,
                slots: draft.slots.map((item) => item.id === slot.id ? { ...item, ...patch } : item),
            });
        };
        return (
            <div key={slot.id} className={`production-recipe-slot ${mode ? `is-${mode}` : ''}`}>
                <div className="production-recipe-slot__head">
                    <span>{slot.role === 'input' ? slot.label : tUi("输出 · {0}", slot.label)}</span>
                    {draft && slot.role === 'input' && inputSlots.length > 1 ? (
                        <button
                            type="button"
                            title={tUi("移除这个输入")}
                            onClick={() => setDraft({ ...draft, slots: draft.slots.filter((item) => item.id !== slot.id) })}
                        ><X size={11} /></button>
                    ) : null}
                </div>
                {draft && slot.role === 'input' ? (
                    <div className="production-recipe-input-modes" aria-label={tUi("{0}的取材方式", slot.label)}>
                        {INPUT_MODE_OPTIONS.map((option) => {
                            const Icon = option.icon;
                            return (
                                <button
                                    key={option.value}
                                    type="button"
                                    className={mode === option.value ? 'is-selected' : ''}
                                    onClick={() => patchSlot({
                                        inputMode: option.value,
                                        ...(option.value === 'random-canvas' ? {
                                            boundNodeId: undefined,
                                            poolNodeIds: slot.poolNodeIds ?? [],
                                        } : {}),
                                    })}
                                >
                                    <Icon size={11} /> {tUi(option.label)}
                                </button>
                            );
                        })}
                    </div>
                ) : null}
                {slot.role === 'output' && (slot.generation || slot.references?.length) ? (
                    <small className="production-recipe-parameter-summary">
                        {[
                            slot.generation?.model ? `模型 ${slot.generation.model}` : '',
                            slot.generation?.ratio ? `比例 ${slot.generation.ratio}` : '',
                            slot.generation?.quantity ? `数量 ${slot.generation.quantity}` : '',
                            slot.references?.length ? `${slot.references.length} 路参考` : '',
                        ].filter(Boolean).join(' · ')}
                    </small>
                ) : null}
                {!draft && slot.role === 'input' && mode === 'fixed' && boundNode ? (
                    <div className="production-recipe-fixed-input"><Lock size={12} /><span>{tUi("固定使用")}</span><strong>{boundNode.nodeName || boundNode.type}</strong></div>
                ) : mode === 'random-canvas' ? (
                    <div className="production-recipe-random-input"><Shuffle size={12} /><span>{tUi("每次从素材池 ")}{candidates.length}{tUi(" 张中抽取，循环内不重复")}</span></div>
                ) : <RecipeFieldDropdown
                    scopeId={`recipe-slot-${slot.id}`}
                    dropdownType="bound-node"
                    value={slot.boundNodeId || ''}
                    options={[
                        { value: '', label: slot.role === 'input' ? '选择画布素材' : '运行时自动新建' },
                        ...candidates.map((node) => ({
                            value: node.id,
                            label: `${(node as { nodeName?: string }).nodeName || node.type} · ${node.id.slice(0, 8)}`,
                        })),
                    ]}
                    isDark={isDark}
                    activeDropdown={activeDropdown}
                    setActiveDropdown={setActiveDropdown}
                    onSelect={(nodeId) => {
                        const nextId = nodeId || undefined;
                        if (draft) {
                            setDraft({
                                ...draft,
                                slots: draft.slots.map((item) => item.id === slot.id
                                    ? { ...item, boundNodeId: nextId }
                                    : item),
                            });
                        } else {
                            bindSavedRecipeSlot(recipe.id, slot.id, nextId);
                        }
                    }}
                />}
                {draft && slot.role === 'output' ? (
                    <RecipeOutputEditor
                        slot={slot}
                        isDark={isDark}
                        onChange={(next) => setDraft({
                            ...draft,
                            slots: draft.slots.map((item) => item.id === slot.id ? next : item),
                        })}
                    />
                ) : null}
            </div>
        );
    };

    return (
        <div className="production-history-panel__detail">
            {draft ? (
                <section className="production-recipe-simple-editor">
                    <label className="production-recipe-simple-goal">
                        <span><Sparkles size={13} />{tUi(" 想让这套流程完成什么？")}</span>
                        <textarea
                            value={draft.goal}
                            maxLength={600}
                            placeholder={tUi("例如：为这款产品制作一套风格统一的详情页图片")}
                            onChange={(event) => setDraft({ ...draft, goal: event.target.value })}
                        />
                    </label>

                    <div className="production-recipe-capture-grid">
                        <section className="production-recipe-capture-card">
                            <header><Lock size={13} /><span><b>{tUi("固定参考")}</b><small>{tUi("每张都保持这些风格、角色或产品")}</small></span></header>
                            <RecipeNodeStrip nodes={fixedNodes} emptyText={tUi("先在画布框选固定参考")} />
                            <button type="button" disabled={selectedVisualNodes.length === 0} onClick={captureFixedSelection}>
                                <ImageIcon size={12} />{tUi(" 用当前框选")}{selectedVisualNodes.length ? `（${selectedVisualNodes.length}）` : ''}
                            </button>
                        </section>
                        <section className="production-recipe-capture-card">
                            <header><Shuffle size={13} /><span><b>{tUi("变化素材池")}</b><small>{tUi("每轮抽一张，不重复；用完后重新洗牌")}</small></span></header>
                            <RecipeNodeStrip nodes={poolNodes} emptyText={tUi("框选要轮换的图片")} />
                            <button type="button" disabled={selectedPoolNodes.length === 0} onClick={capturePoolSelection}>
                                <ImageIcon size={12} />{tUi(" 设为素材池")}{selectedPoolNodes.length ? `（${selectedPoolNodes.length}）` : ''}
                            </button>
                        </section>
                    </div>

                    <section className="production-recipe-decision">
                        <header><span>{tUi("整套内容怎么定？")}</span><small>{tUi("不用配置节点，告诉系统由谁做决定")}</small></header>
                        <div className="production-recipe-choice-row">
                            <button type="button" className={draft.planningMode === 'agent' ? 'is-selected' : ''} onClick={() => setDraft({ ...draft, planningMode: 'agent' })}>
                                <Sparkles size={13} /><span><b>{tUi("Agent 规划")}</b><small>{tUi("自动决定张数和每张内容")}</small></span>
                            </button>
                            <button type="button" className={draft.planningMode === 'manual' ? 'is-selected' : ''} onClick={() => setDraft({ ...draft, planningMode: 'manual' })}>
                                <UserCheck size={13} /><span><b>{tUi("我来定")}</b><small>{tUi("按我指定的数量生产")}</small></span>
                            </button>
                            <button
                                type="button"
                                className={draft.planningMode === 'skill' ? 'is-selected' : ''}
                                disabled={!draft.sourceSkillName}
                                title={draft.sourceSkillName ? tUi("按 {0} 执行", draft.sourceSkillName) : tUi("此流程尚未关联 Skill")}
                                onClick={() => setDraft({ ...draft, planningMode: 'skill' })}
                            >
                                <Bookmark size={13} /><span><b>{tUi("按 Skill")}</b><small>{draft.sourceSkillName || tUi("未关联 Skill")}</small></span>
                            </button>
                        </div>
                        {draft.planningMode === 'manual' ? (
                            <div className="production-recipe-count-stepper">
                                <span>{tUi("生产张数")}</span>
                                <button type="button" onClick={() => setDraft({ ...draft, outputCount: Math.max(1, draft.outputCount - 1) })}><Minus size={12} /></button>
                                <b>{draft.outputCount}</b>
                                <button type="button" onClick={() => setDraft({ ...draft, outputCount: Math.min(40, draft.outputCount + 1) })}><Plus size={12} /></button>
                            </div>
                        ) : null}
                    </section>

                    <section className="production-recipe-decision is-review">
                        <header><span>{tUi("谁来把关一致性？")}</span><small>{tUi("保证整套内容不像随机拼出来的")}</small></header>
                        <div className="production-recipe-review-row">
                            <button type="button" className={draft.reviewMode === 'agent' ? 'is-selected' : ''} onClick={() => setDraft({ ...draft, reviewMode: 'agent' })}><ShieldCheck size={12} />{tUi(" Agent 自检返工")}</button>
                            <button type="button" className={draft.reviewMode === 'human' ? 'is-selected' : ''} onClick={() => setDraft({ ...draft, reviewMode: 'human' })}><UserCheck size={12} />{tUi(" 先给我审核")}</button>
                            <button type="button" className={draft.reviewMode === 'skill' ? 'is-selected' : ''} disabled={!draft.sourceSkillName} onClick={() => setDraft({ ...draft, reviewMode: 'skill' })}><Bookmark size={12} />{tUi(" Skill 验收")}</button>
                        </div>
                    </section>

                    <label className="production-recipe-analysis-brief">
                        <span>{tUi("必须保持的一致性 ")}<small>{tUi("可选，Agent 会自动补全")}</small></span>
                        <textarea
                            value={draft.analysisTemplate}
                            maxLength={1800}
                            placeholder={tUi("例如：产品外观、品牌色和字体不变；页面构图可以随内容变化")}
                            onChange={(event) => setDraft({ ...draft, analysisTemplate: event.target.value })}
                        />
                    </label>
                </section>
            ) : renameId === recipe.id ? (
                <input
                    className="production-recipe-rename"
                    value={renameValue}
                    onChange={(event) => onRenameValue(event.target.value)}
                    onBlur={onRenameCommit}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') onRenameCommit();
                    }}
                    autoFocus
                />
            ) : (
                <p className="production-history-panel__goal">{recipe.goal}</p>
            )}
            {!draft ? <div className="production-recipe-summary">
                <b>{shownRecipe.executionMode === 'agent-variant' ? tUi("智能套系") : tUi("直接复用")}</b>
                <span>{shownRecipe.executionMode === 'agent-variant' ? tUi("{0} 固定 · {1} 素材池", fixedNodes.length, poolNodes.length || '未设') : tUi("{0} 个素材", inputSlots.length)}</span>
                <i>→</i>
                <span>{shownRecipe.planningMode === 'agent' ? tUi("Agent 规划整套") : shownRecipe.planningMode === 'skill' ? tUi("Skill 规划") : tUi("{0} 张", shownRecipe.outputCount)}</span>
                <small>v{recipe.currentVersion}</small>
            </div> : null}
            {!draft ? <section className="production-recipe-setup">
                <h4>{tUi("开始前确认")}</h4>
                {shownRecipe.executionMode === 'agent-variant' ? (
                    <div className="production-recipe-readonly-flow">
                        <RecipeNodeStrip nodes={fixedNodes} emptyText={tUi("未设置固定参考")} />
                        <i>+</i>
                        <RecipeNodeStrip nodes={poolNodes} emptyText={tUi("未设置素材池")} />
                        <i>→</i>
                        <span><Sparkles size={13} />{tUi(" 规划、生成并检查整套内容")}</span>
                    </div>
                ) : inputSlots.length ? inputSlots.map(renderSlotBinding) : (
                    <div className="production-recipe-ready"><CheckCircle2 size={14} />{tUi(" 无需选择素材，可以直接运行")}</div>
                )}
                {outputSlots.length > 0 ? (
                    <div className="production-recipe-output-summary">
                        <span>{tUi("输出")}</span>
                        <strong>{shownRecipe.planningMode === 'agent' ? tUi("Agent 根据目标规划整套结果") : tUi("运行时创建 {0} 张", shownRecipe.outputCount)}</strong>
                    </div>
                ) : null}
            </section> : null}
            {draft ? <details className="production-recipe-advanced">
                <summary><span>{tUi("高级设置（通常不用改）")}</span><ChevronDown size={13} /></summary>
                <section className="production-recipe-advanced-slots">
                    <h4>{tUi("节点与模型")}</h4>
                    {shownRecipe.slots.map(renderSlotBinding)}
                </section>
                <section className="production-recipe-delivery">
                <h4>{tUi("成品保存")}</h4>
                    <div className="production-recipe-output-editor">
                        <label className="production-recipe-delivery-toggle">
                            <input
                                type="checkbox"
                                checked={draft.output.autoSave}
                                onChange={(event) => setDraft({
                                    ...draft,
                                    output: { ...draft.output, autoSave: event.target.checked },
                                })}
                            />
                            <span>{tUi("产物就绪后自动保存")}</span>
                        </label>
                        <div className="production-recipe-delivery-directory">
                            <input
                                value={draft.output.directory}
                                placeholder={tUi("选择成品输出目录")}
                                onChange={(event) => setDraft({
                                    ...draft,
                                    output: { ...draft.output, directory: event.target.value },
                                })}
                            />
                            <button
                                type="button"
                                onClick={() => {
                                    void pickProductionOutputDirectory().then((directory) => {
                                        if (!directory) return;
                                        setDraft((current) => current ? {
                                            ...current,
                                            output: { ...current.output, directory, autoSave: true },
                                        } : current);
                                    });
                                }}
                            >
                                <FolderOpen size={12} />{tUi(" 选择")}</button>
                        </div>
                        <div className="production-recipe-editor-grid">
                            <label className="production-recipe-editor-field">
                                <span>{tUi("文件名规则")}</span>
                                <input
                                    value={draft.output.fileNameTemplate}
                                    placeholder="{{recipeName}}_{{date}}_{{index}}"
                                    onChange={(event) => setDraft({
                                        ...draft,
                                        output: { ...draft.output, fileNameTemplate: event.target.value },
                                    })}
                                />
                            </label>
                            <label className="production-recipe-editor-field">
                                <span>{tUi("遇到重名")}</span>
                                <RecipeFieldDropdown
                                    scopeId={`recipe-collision-${recipe.id}`}
                                    dropdownType="collision"
                                    value={draft.output.collisionPolicy}
                                    options={[
                                        { value: 'increment', label: '自动编号' },
                                        { value: 'skip', label: '跳过已有文件' },
                                        { value: 'overwrite', label: '覆盖已有文件' },
                                    ]}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    onSelect={(value) => setDraft({
                                        ...draft,
                                        output: {
                                            ...draft.output,
                                            collisionPolicy: value as ProductionRecipe['output']['collisionPolicy'],
                                        },
                                    })}
                                />
                            </label>
                        </div>
                        <small>{tUi("可用变量：")}{'{{recipeName}}'}、{'{{outputLabel}}'}、{'{{date}}'}、{'{{time}}'}、{'{{index}}'}、{'{{runId}}'}</small>
                    </div>
                </section>
            </details> : null}
            {executionPlan.issues.length > 0 ? (
                <section className="production-recipe-validation" aria-label={tUi("模板运行检查")}>
                    <h4>{blockingIssues.length ? tUi("运行前需要处理") : tUi("运行提醒")}</h4>
                    {[...blockingIssues, ...warningIssues].map((issue, index) => (
                        <p key={`${issue.code}:${issue.slotId || issue.nodeId || index}`} className={`is-${issue.severity}`}>
                            {issue.severity === 'error' ? tUi("需处理") : tUi("提醒")} · {issue.message}
                        </p>
                    ))}
                </section>
            ) : null}
            {executionError ? <p className="production-recipe-run-error">{executionError}</p> : null}
            {!draft ? (
                <details className="production-recipe-info">
                    <summary><span>{tUi("查看流程详情")}</span><ChevronDown size={13} /></summary>
                    <div>
                        {recipe.steps.length > 0 ? (
                            <section>
                                <h4>{tUi("执行步骤")}</h4>
                                {recipe.steps.map((step, index) => (
                                    <p key={step.id}>{index + 1}. {step.summary}</p>
                                ))}
                            </section>
                        ) : null}
                        <section className="production-recipe-delivery">
                            <h4>{tUi("成品保存")}</h4>
                            <p>{recipe.output.autoSave
                                ? tUi("自动保存到 {0}", recipe.output.directory || '指定目录')
                                : tUi("不自动保存，产物会保留在画布中。")}</p>
                        </section>
                        {recipe.versions.length > 1 ? (
                            <section>
                                <h4>{tUi("版本记录")}</h4>
                                {recipe.versions.slice().reverse().map((item) => (
                                    <p key={item.version}>v{item.version} · {item.summary}</p>
                                ))}
                            </section>
                        ) : null}
                    </div>
                </details>
            ) : null}
            <div className="production-history-job__actions production-recipe-actions">
                {draft ? (
                    <>
                        <button type="button" onClick={() => setDraft(null)}><X size={12} />{tUi(" 取消")}</button>
                        <button
                            type="button"
                            className="is-primary"
                            onClick={() => {
                                const saved = saveProductionRecipeRevision(recipe.id, draft, '更新智能套系、素材池与验收方式');
                                if (saved) setDraft(null);
                            }}
                        >
                            <Save size={12} />{tUi(" 保存为 v")}{recipe.currentVersion + 1}
                        </button>
                    </>
                ) : (
                    <>
                <button
                    type="button"
                    title={tUi("设置固定参考、素材池和整套任务")}
                    onClick={() => setDraft(createVariantDraft(recipe))}
                >
                    <SlidersHorizontal size={12} />{tUi(" 设置")}</button>
                <details className="production-recipe-more">
                    <summary title={tUi("更多操作")}><MoreHorizontal size={14} />{tUi(" 更多")}</summary>
                    <div>
                        <button type="button" onClick={onRenameStart}><Pencil size={12} />{tUi(" 重命名")}</button>
                        <button type="button" onClick={() => duplicateSavedProductionRecipe(recipe.id)}><Copy size={12} />{tUi(" 复制流程")}</button>
                        <button type="button" onClick={() => bumpSavedProductionRecipeVersion(recipe.id, '手动保存新版本')}><BookCopy size={12} />{tUi(" 保存新版本")}</button>
                        <button
                            type="button"
                            onClick={() => {
                                const blob = new Blob([exportProductionRecipeJson(recipe)], { type: 'application/json' });
                                const url = URL.createObjectURL(blob);
                                const link = document.createElement('a');
                                link.href = url;
                                link.download = `${recipe.name}.recipe.json`;
                                link.click();
                                URL.revokeObjectURL(url);
                            }}
                        ><Download size={12} />{tUi(" 导出 JSON")}</button>
                        <button type="button" className="is-danger" onClick={() => deleteProductionRecipe(recipe.id)}><Trash2 size={12} />{tUi(" 删除流程")}</button>
                    </div>
                </details>
                <button
                    type="button"
                    className="is-primary"
                    title={blockingIssues.length > 0
                        ? tUi("请先处理必填输入和失效绑定")
                        : shownRecipe.executionMode === 'agent-variant'
                            ? tUi("让 Agent 重新看图、分析并生成本轮变种")
                            : tUi("预览确定性计划并运行")}
                    disabled={previewPending || running || blockingIssues.length > 0}
                    onClick={() => {
                        setExecutionError('');
                        const runtimeBindings = drawRecipeRuntimeBindings({
                            recipe: shownRecipe,
                            nodes,
                            bindings,
                        });
                        const runtimePlan = compileProductionRecipeExecution({
                            recipe: shownRecipe,
                            bindings,
                            resolvedInputBindings: runtimeBindings,
                            projectId,
                            nodes,
                            connections,
                        });
                        const runtimeBlocking = runtimePlan.issues.filter((issue) => issue.severity === 'error');
                        if (runtimeBlocking.length > 0) {
                            setExecutionError(runtimeBlocking.map((issue) => issue.message).join('；'));
                            return;
                        }
                        if (shownRecipe.executionMode === 'agent-variant') {
                            const brief = buildRecipeRunBrief(shownRecipe, runtimePlan.resolvedInputBindings);
                            window.dispatchEvent(new CustomEvent('productionRecipeRunRequested', { detail: { brief } }));
                            closeProductionRecipePanel();
                            return;
                        }
                        setRunning(true);
                        void runRecipe(runtimePlan)
                            .then((result) => {
                                if (result && !result.ok) setExecutionError(result.error || '模板执行失败');
                            })
                            .catch((error) => setExecutionError(error instanceof Error ? error.message : String(error)))
                            .finally(() => setRunning(false));
                    }}
                >
                    {shownRecipe.executionMode === 'agent-variant' ? <Shuffle size={12} /> : <Play size={12} />}
                    {previewPending
                        ? tUi("等待确认")
                        : running
                            ? tUi("正在提交")
                            : shownRecipe.executionMode === 'agent-variant'
                                ? tUi("开始整套生产")
                                : tUi("运行流程")}
                </button>
                    </>
                )}
            </div>
        </div>
    );
}

const RATIO_OPTIONS = ['', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9'];
const RESOLUTION_OPTIONS = ['', '1K', '2K', '4K', '720p', '1080p'];

function cloneRecipe(recipe: ProductionRecipe): ProductionRecipe {
    const inputSlots = recipe.slots.filter((slot) => slot.role === 'input');
    return {
        ...recipe,
        output: { ...recipe.output },
        slots: recipe.slots.map((slot) => ({
            ...slot,
            poolNodeIds: slot.poolNodeIds ? [...slot.poolNodeIds] : slot.poolNodeIds,
            generation: slot.generation ? {
                ...slot.generation,
                advanced: slot.generation.advanced ? { ...slot.generation.advanced } : undefined,
            } : undefined,
            references: slot.role === 'output'
                ? (slot.references ?? inputSlots.map((inputSlot) => ({
                    inputSlotId: inputSlot.id,
                    inputType: 'default',
                }))).map((reference) => ({ ...reference }))
                : undefined,
        })),
    };
}

function createVariantDraft(recipe: ProductionRecipe): ProductionRecipe {
    const draft = cloneRecipe(recipe);
    const inputs = draft.slots.filter((slot) => slot.role === 'input');
    const outputs = draft.slots.filter((slot) => slot.role === 'output');
    const suffix = Date.now().toString(36);
    const existingFixed = inputs.find((slot) => recipeInputMode(slot) === 'fixed')
        || inputs.find((slot) => recipeInputMode(slot) !== 'random-canvas');
    const fixed: RecipeSlot = existingFixed
        ? { ...existingFixed, inputMode: 'fixed', poolNodeIds: undefined }
        : {
            id: `slot-fixed-${suffix}`,
            role: 'input',
            kind: 'image',
            label: '固定参考',
            required: true,
            nodeType: 'input-image',
            inputMode: 'fixed',
        };
    const remaining = inputs.filter((slot) => slot.id !== existingFixed?.id).map((slot) => (
        recipeInputMode(slot) === 'random-canvas'
            ? { ...slot, poolNodeIds: slot.poolNodeIds ?? [] }
            : slot
    ));
    const hasRandomInput = remaining.some((slot) => recipeInputMode(slot) === 'random-canvas');
    const random: RecipeSlot[] = hasRandomInput ? [] : [{
        id: `slot-random-${suffix}`,
        role: 'input',
        kind: 'image',
        label: '变化素材',
        required: true,
        nodeType: 'input-image',
        inputMode: 'random-canvas',
        poolNodeIds: [],
    }];
    return {
        ...draft,
        executionMode: 'agent-variant',
        analysisTemplate: draft.analysisTemplate,
        planningMode: draft.executionMode === 'agent-variant' ? draft.planningMode : 'agent',
        reviewMode: draft.executionMode === 'agent-variant' ? draft.reviewMode : 'agent',
        slots: [fixed, ...remaining, ...random, ...outputs],
    };
}

function withCurrentOption(options: string[], value?: string): string[] {
    return value && !options.includes(value) ? [...options, value] : options;
}

function optionList(values: string[], emptyLabel = '自动'): NodeParamOption[] {
    return values.map((value) => ({ value, label: value || emptyLabel }));
}

function RecipeOutputEditor({
    slot,
    isDark,
    onChange,
}: {
    slot: RecipeSlot;
    isDark: boolean;
    onChange: (slot: RecipeSlot) => void;
}) {
    useUiLanguage();
    const generation = slot.generation || {};
    const patchGeneration = (patch: Partial<NonNullable<RecipeSlot['generation']>>) => {
        onChange({ ...slot, generation: { ...generation, ...patch } });
    };
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const platformGroups = useMemo(() => loadPlatformGroupTokens(), []);

    return (
        <div className="production-recipe-output-editor" onClick={(event) => event.stopPropagation()}>
            <div className="production-recipe-editor-grid">
                <label className="production-recipe-editor-field">
                    <span>{tUi("模型")}</span>
                    <input value={generation.model || ''} placeholder={tUi("模型默认")} onChange={(event) => patchGeneration({ model: event.target.value || undefined })} />
                </label>
                <label className="production-recipe-editor-field">
                    <span>{tUi("比例")}</span>
                    <RecipeFieldDropdown
                        scopeId={`recipe-ratio-${slot.id}`}
                        dropdownType="ratio"
                        value={generation.ratio || ''}
                        options={optionList(withCurrentOption(RATIO_OPTIONS, generation.ratio))}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(value) => patchGeneration({ ratio: value || undefined })}
                    />
                </label>
            </div>
            <label className="production-recipe-editor-field is-wide">
                <span>{tUi("提示词模板")}</span>
                <textarea
                    value={generation.promptTemplate || ''}
                    maxLength={1800}
                    placeholder={tUi("支持 {{goal}}、{{recipeName}}、{{outputLabel}}")}
                    onChange={(event) => patchGeneration({ promptTemplate: event.target.value || undefined })}
                />
            </label>
            <details className="production-recipe-advanced">
                <summary><span>{tUi("高级生成设置")}</span><ChevronDown size={13} /></summary>
                <div className="production-recipe-editor-grid">
                    <label className="production-recipe-editor-field">
                        <span>{tUi("节点类型")}</span>
                        <RecipeFieldDropdown
                            scopeId={`recipe-node-type-${slot.id}`}
                            dropdownType="node-type"
                            value={slot.nodeType || ''}
                            options={optionList(withCurrentOption(recipeNodeTypesForSlot(slot.kind, 'output'), slot.nodeType), 'gen-image')}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={(value) => onChange({ ...slot, nodeType: value })}
                        />
                    </label>
                    <label className="production-recipe-editor-field">
                        <span>{tUi("渠道")}</span>
                        <RecipeFieldDropdown
                            scopeId={`recipe-channel-${slot.id}`}
                            dropdownType="channel"
                            value={generation.platformGroup || ''}
                            options={[
                                { value: '', label: '自动' },
                                ...platformGroups.map((item) => ({
                                    value: item.group,
                                    label: item.name && item.name !== item.group ? `${item.name} · ${item.group}` : item.group,
                                })),
                                ...(generation.platformGroup && !platformGroups.some((item) => item.group === generation.platformGroup)
                                    ? [{ value: generation.platformGroup, label: generation.platformGroup }]
                                    : []),
                            ]}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={(value) => patchGeneration({ platformGroup: value || undefined })}
                        />
                    </label>
                    <label className="production-recipe-editor-field">
                        <span>{tUi("清晰度")}</span>
                        <RecipeFieldDropdown
                            scopeId={`recipe-resolution-${slot.id}`}
                            dropdownType="resolution"
                            value={generation.resolution || ''}
                            options={optionList(withCurrentOption(RESOLUTION_OPTIONS, generation.resolution))}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={(value) => patchGeneration({ resolution: value || undefined })}
                        />
                    </label>
                    <label className="production-recipe-editor-field">
                        <span>{tUi("时长")}</span>
                        <input value={generation.duration ?? ''} placeholder={tUi("如 5s")} onChange={(event) => patchGeneration({ duration: event.target.value || undefined })} />
                    </label>
                </div>
            </details>
        </div>
    );
}

function RecipeDiffApproval({ preview }: { preview: ProductionDiffPreview }) {
    useUiLanguage();
    return (
        <section className="production-recipe-preview" aria-label={tUi("Recipe 执行前预览")}>
            <div className="production-recipe-preview__head">
                <div>
                    <strong>{preview.title}</strong>
                    <span>{preview.summary || tUi("检查即将发生的画布改动")}</span>
                </div>
                <div className="production-recipe-preview__actions">
                    <button type="button" onClick={() => resolveProductionDiffPreview(preview.id, false)}>
                        <X size={12} />{tUi(" 取消")}</button>
                    <button
                        type="button"
                        className="is-primary"
                        onClick={() => resolveProductionDiffPreview(preview.id, true)}
                    >
                        <Play size={12} />{tUi(" 确认并运行")}</button>
                </div>
            </div>
            <ul>
                {preview.operations.slice(0, 8).map((operation) => (
                    <li key={operation.id}>
                        <span className={`is-${operation.kind}`}>{operation.kind}</span>
                        {tUi(operation.label)}
                    </li>
                ))}
                {preview.operations.length > 8 ? <li>{tUi("另有 ")}{preview.operations.length - 8}{tUi(" 项改动")}</li> : null}
            </ul>
        </section>
    );
}

async function runRecipe(plan: ProductionRecipeExecutionPlan) {
    if (!plan.valid) {
        return {
            ok: false,
            planId: plan.id,
            completedActionIds: [],
            outputNodeIds: plan.outputNodeIds,
            error: plan.issues.find((issue) => issue.severity === 'error')?.message || '模板运行检查未通过',
        };
    }
    const preview = recipeExecutionPlanToDiffPreview(plan);
    if (recipeNeedsGhostPreview(false)) {
        const approved = await requestProductionDiffPreview(preview);
        if (!approved) return null;
    }
    return requestProductionRecipeExecution(plan);
}
