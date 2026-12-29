import React, { useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, Folder, Settings2, Sparkles, X } from 'lucide-react';
import type { CanvasNode } from '../../types';
import {
    closeProductionCenter,
    openProductionCenter,
    useProductionCenterState,
    type ProductionCenterState,
} from '../../stores/productionCenterStore';
import { setActiveProductionRunPermission, useActiveProductionRun } from '../../stores/productionRunStore';
import {
    CANVAS_PRODUCTION_PERMISSION_OPTIONS,
    loadCanvasProductionPermission,
    saveCanvasProductionPermission,
} from '../../utils/canvasProductionPermission';
import {
    AGENT_CROSS_CALL_OPTIONS,
    loadAgentRuntimePermission,
    saveAgentRuntimePermission,
    type AgentCrossCallAccess,
} from '../../utils/agentRuntimePermission';
import { loadLastLocalSkillRoot } from '../../utils/localSkillRoots';
import {
    buildProductionAgentBrief,
    buildProductionCenterSuggestions,
    formatProductionCanvasSummary,
    summarizeProductionCanvas,
} from '../../utils/productionCenterAssistant';
import { CanvasProductionCenterNav } from './CanvasProductionCenterNav';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type CanvasProductionCenterPanelProps = {
    isDark: boolean;
    projectId?: string | null;
    nodes: CanvasNode[];
    selectedNodeIds: Set<string>;
};

export function CanvasProductionCenterPanel(props: CanvasProductionCenterPanelProps) {
    useUiLanguage();
    const center = useProductionCenterState();
    const visible = center.open && (center.tab === 'current' || center.tab === 'permissions');
    if (!visible) return null;
    return <CanvasProductionCenterContent {...props} center={center} />;
}

function CanvasProductionCenterContent({
    isDark,
    nodes,
    selectedNodeIds,
    center,
}: CanvasProductionCenterPanelProps & { center: ProductionCenterState }) {
    useUiLanguage();
    const run = useActiveProductionRun();
    const [goal, setGoal] = useState('');
    const [permission, setPermission] = useState(loadCanvasProductionPermission);
    const [runtimePermission, setRuntimePermission] = useState(loadAgentRuntimePermission);
    const canvasSummary = useMemo(
        () => summarizeProductionCanvas(nodes, selectedNodeIds),
        [nodes, selectedNodeIds],
    );
    const suggestions = useMemo(
        () => buildProductionCenterSuggestions(canvasSummary),
        [canvasSummary],
    );
    const workspace = loadLastLocalSkillRoot();
    const startWithAgent = (nextGoal: string) => {
        const brief = buildProductionAgentBrief(nextGoal, canvasSummary);
        if (!brief) return;
        window.dispatchEvent(new CustomEvent('productionRecipeRunRequested', {
            detail: { brief, canvasReferenceNodeIds: [...selectedNodeIds] },
        }));
        setGoal('');
        closeProductionCenter();
    };
    const setCrossCall = (key: 'skillCanvasAccess' | 'canvasFileAccess', value: AgentCrossCallAccess) => {
        const next = saveAgentRuntimePermission({ [key]: value });
        setRuntimePermission(next);
    };

    return (
        <aside className={`production-history-panel production-center-panel ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi("智能生产")}>
            <header className="production-history-panel__head">
                <strong><Sparkles size={15} />{tUi(" 智能生产")}</strong>
                <button type="button" className="production-panel-close" onClick={closeProductionCenter} title={tUi("关闭")}>
                    <X size={14} />
                </button>
            </header>
            <CanvasProductionCenterNav />
            {center.tab === 'current' ? (
                <div className="production-center-current">
                    <ProductionStartHome
                        goal={goal}
                        onGoalChange={setGoal}
                        onStart={startWithAgent}
                        canvasSummary={formatProductionCanvasSummary(canvasSummary)}
                        suggestions={suggestions}
                    />
                </div>
            ) : (
                <div className="production-center-permissions">
                    <section className="production-center-settings-intro">
                        <h4>{tUi("选择 Agent 可以自动做到哪一步")}</h4>
                        <p>{tUi("建议先用“受监督”：确认一次方案后，安全步骤由 Agent 自动完成。")}</p>
                    </section>
                    <section>
                        <h4>{tUi("画布操作方式")}</h4>
                        <div className="production-center-permission-grid">
                            {CANVAS_PRODUCTION_PERMISSION_OPTIONS.map((option) => (
                                <button
                                    key={option.value}
                                    type="button"
                                    className={permission === option.value ? 'is-selected' : ''}
                                    onClick={() => {
                                        setPermission(option.value);
                                        if (run) setActiveProductionRunPermission(run.id, option.value);
                                        else saveCanvasProductionPermission(option.value);
                                    }}
                                >
                                    <strong>{option.title}</strong>
                                    <span>{option.description}</span>
                                </button>
                            ))}
                        </div>
                    </section>
                    <section>
                        <h4>{tUi("跨功能访问")}</h4>
                        <PermissionSelect
                            label={tUi("Local Skill 使用画布")}
                            value={runtimePermission.skillCanvasAccess}
                            onChange={(value) => setCrossCall('skillCanvasAccess', value)}
                        />
                        <PermissionSelect
                            label={tUi("画布 Agent 使用本地文件")}
                            value={runtimePermission.canvasFileAccess}
                            onChange={(value) => setCrossCall('canvasFileAccess', value)}
                        />
                    </section>
                    <section className="production-center-workspace">
                        <h4><Folder size={12} />{tUi(" 当前文件工作区")}</h4>
                        <p title={workspace}>{workspace || tUi("尚未绑定；可在 Local Skill 中选择目录")}</p>
                    </section>
                </div>
            )}
        </aside>
    );
}

function ProductionStartHome({
    goal,
    onGoalChange,
    onStart,
    canvasSummary,
    suggestions,
}: {
    goal: string;
    onGoalChange: (value: string) => void;
    onStart: (goal: string) => void;
    canvasSummary: string;
    suggestions: ReturnType<typeof buildProductionCenterSuggestions>;
}) {
    useUiLanguage();
    return (
        <>
            <section className="production-center-start-hero">
                <div className="production-center-howto" aria-label={tUi("使用步骤")}>
                    <span><b>1</b>{tUi(" 选中参考素材")}</span>
                    <i />
                    <span><b>2</b>{tUi(" 描述想要的结果")}</span>
                    <i />
                    <span><b>3</b>{tUi(" 开始")}</span>
                </div>
                <div className="production-center-start-hero__title">
                    <span><Sparkles size={15} /></span>
                    <div>
                        <strong>{tUi("描述你想完成的内容")}</strong>
                        <small>{canvasSummary}</small>
                    </div>
                </div>
                <textarea
                    value={goal}
                    onChange={(event) => onGoalChange(event.target.value)}
                    onKeyDown={(event) => {
                        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') onStart(goal);
                    }}
                    placeholder={tUi("例如：用选中的两张参考图，生成三版黑猫主题海报")}
                    aria-label={tUi("描述你想完成的内容")}
                    title={tUi("拖动右下角可调整输入框高度；Ctrl+Enter 开始")}
                    rows={4}
                    autoFocus
                />
                <div className="production-center-start-actions">
                    <span>{tUi("Agent 会读取选中的素材并在画布执行")}</span>
                    <button type="button" className="is-primary" disabled={!goal.trim()} onClick={() => onStart(goal)}>
                        {tUi("开始 ")}<ArrowRight size={14} />
                    </button>
                </div>
            </section>

            <details className="production-center-suggestions">
                <summary>
                    <span><Sparkles size={13} />{tUi(" 不知道怎么写？试试推荐任务")}</span>
                    <ChevronDown size={13} />
                </summary>
                <div className="production-center-suggestion-grid">
                    {suggestions.map((suggestion) => (
                        <button key={suggestion.id} type="button" onClick={() => onGoalChange(suggestion.prompt)}>
                            <span>
                                <strong>{suggestion.title}</strong>
                                <small>{suggestion.description}</small>
                            </span>
                            <ArrowRight size={13} />
                        </button>
                    ))}
                </div>
            </details>

            <section className="production-center-home-links">
                <button type="button" onClick={() => openProductionCenter('permissions')}>
                    <Settings2 size={15} />
                    <span><strong>{tUi("Agent 权限")}</strong><small>{tUi("设置哪些步骤可以自动执行")}</small></span>
                    <ArrowRight size={13} />
                </button>
            </section>
        </>
    );
}

function PermissionSelect({
    label,
    value,
    onChange,
}: {
    label: string;
    value: AgentCrossCallAccess;
    onChange: (value: AgentCrossCallAccess) => void;
}) {
    useUiLanguage();
    return (
        <div className="production-center-cross-call">
            <span>{label}</span>
            <div>
                {AGENT_CROSS_CALL_OPTIONS.map((option) => (
                    <button
                        key={option.value}
                        type="button"
                        className={value === option.value ? 'is-selected' : ''}
                        title={tUi(option.description)}
                        onClick={() => onChange(option.value)}
                    >
                        {tUi(option.title)}
                    </button>
                ))}
            </div>
        </div>
    );
}
