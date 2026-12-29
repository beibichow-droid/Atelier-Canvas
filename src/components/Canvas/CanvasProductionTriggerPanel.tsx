import React, { useEffect, useMemo, useState } from 'react';
import { Clock, FolderOpen, Plus, Trash2, X, Bell, BellOff, Play, Pause, Copy, Link2, RotateCcw, ShieldX } from 'lucide-react';
import {
    closeProductionTriggerPanel,
    useProductionTriggerPanelOpen,
} from '../../stores/productionTriggerPanelOpenStore';
import {
    addScheduleTrigger,
    addWatchFolderTrigger,
    deleteProductionTrigger,
    setProductionFailureNotify,
    updateProductionTrigger,
    useProductionTriggerState,
} from '../../stores/productionTriggerStore';
import { useProductionRecipes } from '../../stores/productionRecipeStore';
import { pickLocalSkillDirectory } from '../../utils/localSkillWorkspace';
import {
    productionTriggerKindLabel,
    productionTriggerNextRunAt,
    productionTriggerRunStatusLabel,
} from '../../utils/productionTrigger';
import {
    requestProductionNotificationPermission,
    runProductionTriggerNow,
    startProductionTriggerRuntime,
} from '../../stores/productionTriggerRuntime';
import { NodeParamDropdown, type NodeDropdownActive } from '../UI/NodeParamDropdown';
import { CanvasProductionCenterNav } from './CanvasProductionCenterNav';
import { toastError, toastSuccess } from '../../utils/toastStore';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import {
    setProductionApiGatewayEnabled,
    toggleProductionApiScope,
    useProductionApiGatewayState,
    type ProductionApiScope,
} from '../../stores/productionApiGatewayStore';
import { retryProductionApiWebhook, startProductionApiGatewayRuntime } from '../../stores/productionApiGatewayRuntime';
import { PRODUCTION_API_BASE_URL } from '../../config/extensionBridge';
import { ensureLocalBridge, getLocalBridgeInfo, resetLocalBridgeToken } from '../../utils/localBridge';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { invoke } from '@tauri-apps/api/core';
import { formatCanvasMcpConfig, type CanvasMcpLaunch } from '../../utils/canvasMcpConfig';
import { buildCodexLocalBridgeInstructions } from '../../utils/codexBridgeInstructionsFormat';


const INTERVAL_OPTIONS = [
    { value: '15', label: '每 15 分钟' },
    { value: '30', label: '每 30 分钟' },
    { value: '60', label: '每 1 小时' },
    { value: '120', label: '每 2 小时' },
];

function formatTriggerTime(value?: number | null): string {
    if (!value) return '';
    return new Intl.DateTimeFormat(getUiLocale(), {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }).format(value);
}

function webhookStatusLabel(status?: string): string {
    if (status === 'delivering') return '发送中';
    if (status === 'delivered') return '已送达';
    if (status === 'failed') return '发送失败';
    return '等待结果';
}

function webhookHost(value?: string): string {
    try {
        return value ? new URL(value).host : '';
    } catch {
        return value || '';
    }
}

export function CanvasProductionTriggerPanel({ isDark }: { isDark: boolean }) {
    useUiLanguage();
    const open = useProductionTriggerPanelOpen();
    const state = useProductionTriggerState();
    const apiState = useProductionApiGatewayState();
    const recipes = useProductionRecipes();
    const [recipeDropdown, setRecipeDropdown] = useState<NodeDropdownActive>(null);
    const [intervalDropdown, setIntervalDropdown] = useState<NodeDropdownActive>(null);
    const [recipeId, setRecipeId] = useState(recipes[0]?.id || '');
    const [minutes, setMinutes] = useState('30');
    const [runningNowIds, setRunningNowIds] = useState<Set<string>>(() => new Set());
    const [retryingWebhookIds, setRetryingWebhookIds] = useState<Set<string>>(() => new Set());

    useEffect(() => {
        if (!recipeId && recipes[0]) setRecipeId(recipes[0].id);
    }, [recipeId, recipes]);

    const recipeOptions = useMemo(
        () => recipes.map((item) => ({ value: item.id, label: item.name })),
        [recipes],
    );
    const webhookRequests = useMemo(
        () => apiState.requests.filter((item) => Boolean(item.callbackUrl)).slice(0, 4),
        [apiState.requests],
    );

    const handleRetryWebhook = (commandId: string) => {
        setRetryingWebhookIds((current) => new Set(current).add(commandId));
        void retryProductionApiWebhook(commandId)
            .then(() => toastSuccess('Webhook 已重新送达'))
            .catch((error) => toastError(error instanceof Error ? error.message : 'Webhook 重试失败'))
            .finally(() => {
                setRetryingWebhookIds((current) => {
                    const next = new Set(current);
                    next.delete(commandId);
                    return next;
                });
            });
    };

    const handleRunNow = (triggerId: string) => {
        setRunningNowIds((current) => new Set(current).add(triggerId));
        void runProductionTriggerNow(triggerId)
            .catch((error) => toastError(error instanceof Error ? error.message : '启动自动任务失败'))
            .finally(() => {
                setRunningNowIds((current) => {
                    const next = new Set(current);
                    next.delete(triggerId);
                    return next;
                });
            });
    };

    const copyCanvasConnection = (format: 'json' | 'toml' | 'cli') => {
        void (async () => {
            if (!await ensureLocalBridge()) throw new Error('本机服务尚未启动，请完整重启桌面应用');
            const { token } = await getLocalBridgeInfo();
            if (!token) throw new Error('没有可用的本机访问密钥');
            const text = format === 'cli' ? buildCodexLocalBridgeInstructions(token)
                : formatCanvasMcpConfig(await invoke<CanvasMcpLaunch>('canvas_mcp_launch_info'), token, format);
            await navigator.clipboard.writeText(text);
            toastSuccess('已复制连接配置');
        })().catch(error => toastError(error instanceof Error ? error.message : '复制失败'));
    };

    const copyApiAccess = () => {
        void (async () => {
            const ready = await ensureLocalBridge();
            if (!ready) throw new Error('本机服务尚未启动，请完整重启桌面应用后再试');
            const info = await getLocalBridgeInfo();
            if (!info.token) throw new Error('没有可用的本机访问密钥');
            const firstRecipe = recipes[0]?.id || '<recipe-id>';
            const sample = [
                `Base URL: ${PRODUCTION_API_BASE_URL}`,
                `Authorization: Bearer ${info.token}`,
                '',
                '启动常用流程：',
                `curl.exe -X POST "${PRODUCTION_API_BASE_URL}/runs" -H "Authorization: Bearer ${info.token}" -H "Content-Type: application/json" -H "Idempotency-Key: my-task-001" -d "{\\\"recipeId\\\":\\\"${firstRecipe}\\\"}"`,
                '可选：在 JSON 中加入 "callbackUrl":"https://你的服务/webhook"，完成或失败时接收回调。',
                'Webhook 使用同一本机访问密钥生成 HMAC-SHA256 签名；验证 X-QDM-Timestamp + "." + 原始请求体。',
                '',
                `查询状态：curl.exe "${PRODUCTION_API_BASE_URL}/state" -H "Authorization: Bearer ${info.token}"`,
                `查询请求：GET ${PRODUCTION_API_BASE_URL}/commands/<commandId>`,
                `控制任务：POST ${PRODUCTION_API_BASE_URL}/runs/<runId>/{pause|resume|cancel|retry}`,
                '所有 POST 都必须携带新的 Idempotency-Key；重复键只返回原请求，不会重复执行。',
                '',
                'MCP（受控生产工具）：',
                'command: node',
                'args: ["<项目目录>/scripts/qiaodoumayi-production-mcp.mjs"]',
                `env: { "QDM_PRODUCTION_API_TOKEN": "${info.token}" }`,
                '完整配置见 docs/production-mcp.md。',
            ].join('\n');
            await navigator.clipboard.writeText(sample);
            toastSuccess('已复制本机 API 接入信息');
        })().catch((error) => toastError(error instanceof Error ? error.message : '复制接入信息失败'));
    };

    const revokeApiAccess = () => {
        if (!window.confirm(tUi("撤销当前访问密钥？已连接的浏览器、MCP 和外部客户端会立即失效，需要重新复制接入信息。"))) return;
        void resetLocalBridgeToken()
            .then(() => toastSuccess('旧访问密钥已撤销，请为需要保留的客户端重新接入'))
            .catch((error) => toastError(error instanceof Error ? error.message : '撤销访问密钥失败'));
    };

    if (!open) return null;

    return (
        <aside className={`production-history-panel production-trigger-panel ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi("自动运行")}>
            <header className="production-history-panel__head">
                <strong><Clock size={14} />{tUi(" 自动运行")}</strong>
                <span className="production-trigger-panel__engine">{tUi("桌面后台 · 防重复")}</span>
                <button
                    type="button"
                    className={state.notifyOnFailure ? 'is-on' : ''}
                    title={state.notifyOnFailure ? tUi("完成和失败时通知") : tUi("生产通知已关闭")}
                    onClick={() => {
                        const enabled = !state.notifyOnFailure;
                        setProductionFailureNotify(enabled);
                        if (!enabled) return;
                        void requestProductionNotificationPermission().then((permission) => {
                            // 桌面壳走 Windows 通知开关；WebView 常误报 denied，不能据此提示“已关闭”
                            if (permission === 'denied' && !isTauriEnvironment()) {
                                toastError('系统通知权限已被关闭，请在 Windows 设置中允许通知');
                            }
                        });
                    }}
                >
                    {state.notifyOnFailure ? <Bell size={14} /> : <BellOff size={14} />}
                </button>
                <button type="button" className="production-panel-close" onClick={closeProductionTriggerPanel} title={tUi("关闭")}>
                    <X size={14} />
                </button>
            </header>
            <CanvasProductionCenterNav />
            <div className="production-history-panel__filters">
                <NodeParamDropdown
                    scopeId="production-trigger-recipe"
                    dropdownType="recipe"
                    value={recipeId || recipeOptions[0]?.value || ''}
                    options={recipeOptions.length > 0 ? recipeOptions : [{ value: '', label: '先保存一个模板' }]}
                    isDark={isDark}
                    activeDropdown={recipeDropdown}
                    setActiveDropdown={setRecipeDropdown}
                    onSelect={setRecipeId}
                    className="production-history-status-filter"
                    menuPlacement="below"
                    minMenuWidth={160}
                    menuZIndex={10400}
                    disabled={recipeOptions.length === 0}
                />
                <NodeParamDropdown
                    scopeId="production-trigger-interval"
                    dropdownType="interval"
                    value={minutes}
                    options={INTERVAL_OPTIONS}
                    isDark={isDark}
                    activeDropdown={intervalDropdown}
                    setActiveDropdown={setIntervalDropdown}
                    onSelect={setMinutes}
                    className="production-history-status-filter"
                    menuPlacement="below"
                    minMenuWidth={128}
                    menuZIndex={10400}
                />
                <button
                    type="button"
                    className="production-trigger-add-btn"
                    disabled={!recipeId && !recipes[0]}
                    onClick={() => addScheduleTrigger({
                        recipeId: recipeId || recipes[0]?.id || '',
                        everyMinutes: Number(minutes),
                    })}
                >
                    <Plus size={12} />{tUi(" 定时")}</button>
                <button
                    type="button"
                    className="production-trigger-add-btn"
                    disabled={!recipeId && !recipes[0]}
                    onClick={() => {
                        void pickLocalSkillDirectory().then((folderPath) => {
                            if (!folderPath) return;
                            addWatchFolderTrigger({
                                recipeId: recipeId || recipes[0]?.id || '',
                                folderPath,
                            });
                        });
                    }}
                >
                    <FolderOpen size={12} />{tUi(" 监视文件夹")}</button>
            </div>
            <section className={`production-trigger-panel__api ${apiState.settings.enabled ? 'is-enabled' : ''}`}>
                <div className="production-trigger-panel__api-head">
                    <span className="production-trigger-panel__api-title">
                        <Link2 size={13} />
                        <span><b>{tUi("本机 API / MCP")}</b><small>{tUi("外部智能体读取画布、看图和执行任务")}</small></span>
                    </span>
                    <button
                        type="button"
                        className={apiState.settings.enabled ? 'is-on' : ''}
                        onClick={() => setProductionApiGatewayEnabled(!apiState.settings.enabled)}
                    >
                        {apiState.settings.enabled ? tUi("已开启") : tUi("开启")}
                    </button>
                </div>
                {apiState.settings.enabled ? (
                    <>
                        <div className="production-trigger-panel__api-options">
                            <span className="production-trigger-panel__api-url" title={PRODUCTION_API_BASE_URL}>127.0.0.1:47328</span>
                            {([
                                ['read', '查询'],
                                ['run', '启动'],
                                ['control', '控制'],
                            ] as Array<[ProductionApiScope, string]>).map(([scope, label]) => (
                                <button
                                    key={scope}
                                    type="button"
                                    className={apiState.settings.scopes.includes(scope) ? 'is-on' : ''}
                                    onClick={() => toggleProductionApiScope(scope)}
                                >
                                    {label}
                                </button>
                            ))}
                            <button type="button" onClick={copyApiAccess} title={tUi("复制地址、访问密钥和调用示例")}>
                                <Copy size={11} />{tUi(" 接入信息")}</button>
                            <button type="button" onClick={() => copyCanvasConnection('json')} title={tUi("复制 WorkBuddy / Claude 的本地 MCP JSON 配置；写入需开启查询、启动、控制")}>MCP JSON</button>
                            <button type="button" onClick={() => copyCanvasConnection('toml')} title={tUi("复制 Codex 的 MCP TOML 配置")}>Codex MCP</button>
                            <button type="button" onClick={() => copyCanvasConnection('cli')} title={tUi("复制旧版 Agent CLI 所需的四行连接说明")}>CLI</button>
                            <button type="button" onClick={revokeApiAccess} title={tUi("撤销所有已连接客户端的旧密钥")}>
                                <ShieldX size={11} />{tUi(" 撤销密钥")}</button>
                        </div>
                        {webhookRequests.length > 0 ? (
                            <div className="production-trigger-panel__webhooks" aria-label={tUi("Webhook 回调记录")}>
                                <div className="production-trigger-panel__webhook-heading">
                                    <span>{tUi("回调记录")}</span><small>{tUi("HMAC-SHA256 已签名")}</small>
                                </div>
                                {webhookRequests.map((request) => {
                                    const retrying = retryingWebhookIds.has(request.commandId);
                                    return (
                                        <div className="production-trigger-panel__webhook" key={request.commandId}>
                                            <span title={request.callbackUrl}>{webhookHost(request.callbackUrl)}</span>
                                            <small className={`is-${request.webhookStatus || 'pending'}`}>
                                                {webhookStatusLabel(request.webhookStatus)}
                                                {request.webhookAttempts ? tUi(" · {0} 次", request.webhookAttempts) : ''}
                                            </small>
                                            {request.webhookStatus === 'failed' ? (
                                                <button
                                                    type="button"
                                                    disabled={retrying}
                                                    onClick={() => handleRetryWebhook(request.commandId)}
                                                    title={request.webhookError || tUi("重新发送回调")}
                                                >
                                                    <RotateCcw size={10} className={retrying ? 'is-spinning' : ''} />
                                                    {retrying ? tUi("重试中") : tUi("重试")}
                                                </button>
                                            ) : null}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : null}
                    </>
                ) : null}
            </section>
            <div className="production-history-panel__body production-trigger-panel__body">
                <ul className="production-history-panel__list">
                    {state.items.length === 0 ? <li className="is-empty">{tUi("还没有自动任务。你可以定时运行常用流程，或在文件夹出现新素材时自动开始。")}</li> : null}
                    {state.items.map((item) => {
                        const nextRunAt = productionTriggerNextRunAt(item);
                        const runningNow = runningNowIds.has(item.id) || item.lastRunStatus === 'running';
                        const status = item.enabled ? productionTriggerRunStatusLabel(item.lastRunStatus) : '已暂停';
                        return (
                            <li key={item.id}>
                                <div className="production-trigger-panel__summary">
                                    <div className="production-trigger-panel__title-row">
                                        <b>{productionTriggerKindLabel(item.kind)}</b>
                                        <span className={`production-trigger-panel__status is-${item.enabled ? item.lastRunStatus || 'idle' : 'paused'}`}>{status}</span>
                                    </div>
                                    <small>
                                        {recipes.find((recipe) => recipe.id === item.recipeId)?.name || tUi("未绑定常用流程")}
                                        {item.kind === 'schedule' ? tUi(" · 每 {0} 分钟", item.everyMinutes) : ''}
                                    </small>
                                    {item.folderPath ? <small title={item.folderPath}>{tUi("目录：")}{item.folderPath}</small> : null}
                                    <small>
                                        {nextRunAt ? tUi("下次 {0}", formatTriggerTime(nextRunAt)) : ''}
                                        {item.lastCompletedAt ? tUi("{0}上次 {1}", nextRunAt ? ' · ' : '', formatTriggerTime(item.lastCompletedAt)) : ''}
                                        {item.pendingFiles?.length ? tUi(" · {0} 个素材已就绪", item.pendingFiles.length) : ''}
                                    </small>
                                    {item.lastImportedFiles?.length ? <small>{tUi("最近导入：")}{item.lastImportedFiles.join('、')}</small> : null}
                                    {item.lastError ? <small className="production-trigger-panel__error">{item.lastError}</small> : null}
                                </div>
                                <div className="production-trigger-panel__actions">
                                    <button
                                        type="button"
                                        title={item.lastRunStatus === 'failed' || item.lastRunStatus === 'interrupted' ? tUi("重新运行") : tUi("立即运行")}
                                        aria-label={item.lastRunStatus === 'failed' || item.lastRunStatus === 'interrupted' ? tUi("重新运行") : tUi("立即运行")}
                                        disabled={!item.enabled || runningNow}
                                        onClick={() => handleRunNow(item.id)}
                                    >
                                        <Play size={12} />
                                    </button>
                                    <button
                                        type="button"
                                        title={item.enabled ? tUi("暂停自动运行") : tUi("启用自动运行")}
                                        aria-label={item.enabled ? tUi("暂停自动运行") : tUi("启用自动运行")}
                                        onClick={() => updateProductionTrigger(item.id, { enabled: !item.enabled })}
                                    >
                                        {item.enabled ? <Pause size={12} /> : <Play size={12} />}
                                    </button>
                                    <button type="button" title={tUi("删除")} aria-label={tUi("删除自动任务")} onClick={() => deleteProductionTrigger(item.id)}>
                                        <Trash2 size={12} />
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            </div>
        </aside>
    );
}

export function CanvasProductionTriggerRuntime() {
    useEffect(() => {
        const stopTriggers = startProductionTriggerRuntime();
        const stopApi = startProductionApiGatewayRuntime();
        return () => {
            stopApi();
            stopTriggers();
        };
    }, []);
    return null;
}
