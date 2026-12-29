import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import {
    Activity, AlertCircle, AlertTriangle, ArrowUpRight, Check, ChevronDown, Copy, Eye, EyeOff,
    FolderOpen, Grid2X2, KeyRound, LoaderCircle, Plug, RefreshCw, Trash2, X,
} from 'lucide-react';
import windowIcon from '../../assets/window-icon.png';
// Original square asset from the brand center linked by open.workbuddy.cn/docs/third-party-app.
import workbuddyIcon from '../../assets/workbuddy-logo.svg';
import claudeIcon from '../../../logo/claudecode-color.webp';
import codexIcon from '../../../logo/openai.webp';
import cursorIcon from '../../assets/cursor-logo.png';
import traeIcon from '../../assets/trae-logo.png';
// Desktop application icon, preserving the installed Doubao brand artwork.
import doubaoIcon from '../../assets/doubao-logo.png';
import qwenworkIcon from '../../assets/qwenwork-logo.png';
// Original icon from the installed Grok Bot desktop app.
import grokbotIcon from '../../assets/grokbot-logo.png';
import deepseekIcon from '../../../logo/deepseek-color.webp';
// Original icon extracted from the installed Antigravity desktop app.
import antigravityIcon from '../../assets/antigravity-logo.png';
import {
    formatCanvasMcpConfig, formatDoubaoMcpFields, formatGrokBotPrompt,
    type CanvasMcpClientStatus, type CanvasMcpLaunch,
} from '../../utils/canvasMcpConfig';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import {
    ensureLocalBridge, getLocalBridgeInfo, resetLocalBridgeToken, type BridgeActionLog,
} from '../../utils/localBridge';
import { EXTENSION_BRIDGE_ORIGIN } from '../../config/extensionBridge';
import { openProviderWebsite } from '../../features/apiAccess/openProviderWebsite';
import {
    setProductionApiGatewayAccess, useProductionApiGatewayState, type ProductionApiScope,
} from '../../stores/productionApiGatewayStore';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { forgetConfiguredMcpClient, rememberConfiguredMcpClient } from '../../utils/canvasMcpAutoRepair';
import { sketchMcpInstructions, type SketchMcpTarget } from '../../features/sketchUi/sketchMcp';

const AGENTS = [
    {
        id: 'workbuddy', name: 'WorkBuddy', format: 'json',
        description: '把 Atelier 接入 WorkBuddy，在对话中看图、调整画布、生成内容。',
        setup: '一键配置自动写入本机连接并自检工具。首次使用请在 WorkBuddy 的自定义连接器中确认信任。',
        readyHint: '首次配置后重启 WorkBuddy，在自定义连接器中确认信任并启用即可。',
        guide: 'https://www.workbuddy.ai/docs/zh/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/MCP-Guide',
    },
    {
        id: 'codex', name: 'Codex', format: 'toml',
        description: '让 Codex 读取画布、调用已有模型与工具，把结果留在当前项目里。',
        setup: '自动查找 Codex CLI、安装连接并校验工具，无需手动编辑 config.toml。',
        readyHint: '在 Codex 新建对话加载连接；旧对话若提示 unknown MCP server，重启 Codex 即可。',
        guide: 'https://developers.openai.com/codex/mcp',
    },
    {
        id: 'deepseek', name: 'DeepSeek Harness', format: 'yaml',
        description: '让 DeepSeek Harness 读取画布、编辑节点，并调用 Atelier 模型继续创作。',
        setup: '自动写入 Harness 桌面版 YAML 配置并保留已有设置与注释。',
        readyHint: '已写入 Harness 桌面版配置。新建会话即可使用；若工具未出现，重开 DeepSeek Harness。',
        guide: 'https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/mcp/mcp-client/README.zh.md',
    },
    {
        id: 'antigravity', name: 'Antigravity', format: 'json',
        description: '在 Antigravity 对话中读取画布、查看原图、编辑节点并调用模型创作。',
        setup: '自动合并写入 ~/.gemini/config/mcp_config.json，所有项目通用。',
        readyHint: '新开对话粘贴项目提示词即可；若未看到工具，请在 MCP Servers 列表刷新或重开客户端。',
        guide: 'https://antigravity.google/docs/mcp',
    },
    {
        id: 'cursor', name: 'Cursor', format: 'json',
        description: '在 Cursor 对话中读取画布、调整生成比例，调用模型继续创作。',
        setup: '自动写入并触发 Cursor 热加载，无需重启或手填路径与密钥。',
        readyHint: 'Cursor 会自动加载更新。首次调用按提示确认授权即可。',
        guide: 'https://cursor.com/docs/mcp',
    },
    {
        id: 'trae', name: 'TRAE', format: 'json',
        description: '在 TRAE 本地任务中读取画布、查看原图、调整比例并调用模型创作。',
        setup: 'Windows 国内版：自动合并本机连接并自检工具，无需手填表单。',
        readyHint: '在 TRAE 新建本地任务并粘贴项目提示词即可，首次调用按客户端提示确认。',
        guide: 'https://docs.trae.cn/ide_add-mcp-servers',
    },
    {
        id: 'claude', name: 'Claude Code', format: 'json',
        description: '让 Claude Code 理解参考图片、编辑节点，并通过 Atelier 继续创作。',
        setup: '自动写入用户级配置（~/.claude.json），所有项目可用且保留已有连接。',
        readyHint: '新开 Claude Code 会话即可使用；已打开的会话输入 /mcp 重新连接。',
        guide: 'https://code.claude.com/docs/en/mcp',
    },
    {
        id: 'doubao', name: '豆包', format: 'json',
        description: '在豆包工作中读取画布、查看图片、调整生成比例，继续创作。',
        setup: '自动查找并注册本机连接。首次配置可能自动重启豆包，请先保存当前工作。',
        readyHint: '在豆包的本地电脑工作对话中直接描述画布创作需求即可。',
        guide: 'https://www.doubao.com/work/docs/zh-cn/articles/705018132598-plugins',
    },
    {
        id: 'qwenwork', name: '千问办公', format: 'json',
        description: '在千问办公中读取画布、查看原图、调整比例，并调用 Atelier 模型创作。',
        setup: '保持千问办公已登录并打开，一键准备连接。首次启用需在客户端确认信任。',
        readyHint: '在千问办公新建任务粘贴提示词即可；异常时点击检测并修复连接。',
        guide: 'https://docs.qwenwork.cn/features/connectors',
    },
    {
        id: 'grokbot', name: 'Grok Bot', format: 'json',
        description: '让 Grok Bot 通过本机命令读取画布、查看原图并调用模型继续创作。',
        setup: '准备本机连接后复制接入提示词，并在 Grok Bot 设置中允许本机执行。',
        readyHint: 'Grok Bot 通过本机命令调用同名画布工具，密钥仅保留在本机，不会出现在提示词中。',
        guide: 'https://docs.x.ai/grok-bot/faq',
    },
    {
        id: 'other', name: '更多 Agent', format: 'json',
        description: '用标准 STDIO MCP 协议，把任意兼容客户端连接到 Atelier。',
        setup: '切换 JSON / TOML / YAML 格式复制配置。仅接受远程 URL 的云端连接器暂不适用。',
        readyHint: '粘贴至目标客户端的本地 MCP 配置中，并确保 Atelier 桌面版处于开启状态。',
        guide: '',
    },
] as const;

type AgentId = typeof AGENTS[number]['id'];
type ConfigFormat = 'json' | 'toml' | 'yaml';
type PanelTab = 'overview' | 'config' | 'tools' | 'guide';
type ErrorRetryKind = 'load' | 'status' | 'probe' | 'install' | 'remove' | null;
type ProbeSnapshot = {
    toolCount: number;
    totalToolCount: number;
    tools: string[];
    canvasReady: boolean;
    latencyMs?: number;
    verifiedAt?: string;
};
type BridgeMeta = {
    bridgeRunning: boolean;
    capabilitiesAvailable: boolean;
    agentLinked: boolean;
    lastRequestAt: number | null;
    lastActionSummary: string | null;
    logs: BridgeActionLog[];
};

const LAST_AGENT_KEY = 'atelier_last_canvas_mcp_agent';
const AUTO_SETUP = new Set<AgentId>([
    'codex', 'workbuddy', 'cursor', 'trae', 'claude', 'doubao', 'qwenwork', 'grokbot', 'deepseek', 'antigravity',
]);
const AUTO_SETUP_LIST = [...AUTO_SETUP];
const TOOL_GROUPS: Array<{ label: string; summary: string; match: (name: string) => boolean }> = [
    { label: '画布核心', summary: '状态读取、节点编辑与图像保存', match: name => name.startsWith('canvas_') && !name.startsWith('canvas_psd_') && !name.startsWith('canvas_director') },
    { label: 'PSD 切图', summary: '规范校验、规则覆盖与导出', match: name => name.startsWith('psd_ui_') },
    { label: 'PSD 工作台', summary: '图层读取与批量方案修改', match: name => name.startsWith('canvas_psd_') },
    { label: '游戏工具', summary: '像素角色与自由动作序列', match: name => name.startsWith('game_') },
    { label: '3D 导演台', summary: '场景编排与机位截图', match: name => name.startsWith('canvas_director') },
    { label: 'UI 精绘', summary: '草图逐层精绘与入库', match: name => name.startsWith('sketch_ui_') },
];

// Session-scoped cache avoids re-spawning installer checks on every modal open.
const statusCache: Partial<Record<AgentId, CanvasMcpClientStatus>> = {};
let lastProbeSnapshot: ProbeSnapshot | null = null;

function lastAgent(): AgentId | null {
    try {
        const value = localStorage.getItem(LAST_AGENT_KEY);
        return AGENTS.find(agent => agent.id === value)?.id || null;
    } catch { return null; }
}

function redactSecret(text: string, token?: string): string {
    if (!token) return text;
    return text.replaceAll(token, '[已隐藏]');
}

function formatClockTime(value?: string | number | null): string {
    if (!value) return '—';
    try {
        return new Intl.DateTimeFormat(getUiLocale(), {
            hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
        }).format(new Date(value));
    } catch { return '—'; }
}

function groupTools(tools: string[]): Array<{ label: string; summary: string; items: string[] }> {
    const used = new Set<string>();
    const groups = TOOL_GROUPS.map(group => {
        const items = tools.filter(name => group.match(name));
        items.forEach(item => used.add(item));
        return { label: group.label, summary: group.summary, items };
    }).filter(group => group.items.length > 0);
    const extra = tools.filter(name => !used.has(name));
    if (extra.length > 0) groups.push({ label: '扩展工具', summary: '其他已注册工具', items: extra });
    return groups;
}

function AgentIcon({ id }: { id: AgentId }) {
    return <span className={`ac-icon is-${id}`} aria-hidden="true">
        {id === 'claude' ? <img src={claudeIcon} alt="" draggable={false} />
            : id === 'codex' ? <img src={codexIcon} alt="" draggable={false} />
                : id === 'deepseek' ? <img src={deepseekIcon} alt="" draggable={false} />
                    : id === 'antigravity' ? <img src={antigravityIcon} alt="" draggable={false} />
                        : id === 'cursor' ? <img src={cursorIcon} alt="" draggable={false} />
                            : id === 'trae' ? <img src={traeIcon} alt="" draggable={false} />
                                : id === 'doubao' ? <img src={doubaoIcon} alt="" draggable={false} />
                                    : id === 'qwenwork' ? <img src={qwenworkIcon} alt="" draggable={false} />
                                        : id === 'grokbot' ? <img src={grokbotIcon} alt="" draggable={false} />
                                            : id === 'workbuddy' ? <img src={workbuddyIcon} alt="" draggable={false} />
                                                : <Grid2X2 strokeWidth={1.5} />}
    </span>;
}

export type PsdUiMcpTarget = {
    psdPath?: string;
    psdName?: string;
    workdir?: string;
    outDir?: string;
    artboardId?: number | null;
    artboardName?: string | null;
    sliceCount?: number;
    nineSliceCount?: number;
};

export default function AgentConnectionDialog({ isDark, canvasActive, psdTarget, psdUiTarget, sketchUiTarget, onClose }: {
    isDark: boolean; canvasActive: boolean; onClose: () => void;
    psdTarget?: { projectId: string | null; documentSessionId: string; id?: string; name?: string };
    psdUiTarget?: PsdUiMcpTarget;
    sketchUiTarget?: SketchMcpTarget;
}) {
    useUiLanguage();
    const dialog = useRef<HTMLDialogElement>(null);
    const alive = useRef(true);
    const attemptedChecksRef = useRef<Set<AgentId>>(new Set());
    const [lastUsed, setLastUsed] = useState(lastAgent);
    const [selected, setSelected] = useState<AgentId>(lastUsed || 'codex');
    const [tab, setTab] = useState<PanelTab>('overview');
    const [customFormat, setCustomFormat] = useState<ConfigFormat>('json');
    const [revealSecret, setRevealSecret] = useState(false);
    const [showRawTools, setShowRawTools] = useState(false);
    const [confirmRemove, setConfirmRemove] = useState(false);
    const [confirmRotate, setConfirmRotate] = useState(false);

    const [connection, setConnection] = useState<{ token: string; launch: CanvasMcpLaunch } | null>(null);
    const [bridgeMeta, setBridgeMeta] = useState<BridgeMeta | null>(null);
    const [loading, setLoading] = useState(true);
    const [busyAction, setBusyAction] = useState<'' | 'access' | 'install' | 'remove' | 'probe' | 'rotate' | 'copy'>('');
    const [refreshingAll, setRefreshingAll] = useState(false);
    const [checkingClients, setCheckingClients] = useState<Partial<Record<AgentId, boolean>>>({});
    const [clientStatus, setClientStatusState] = useState<Partial<Record<AgentId, CanvasMcpClientStatus>>>(() => ({ ...statusCache }));
    const [probeData, setProbeData] = useState<ProbeSnapshot | null>(lastProbeSnapshot);

    const [error, setError] = useState('');
    const [retryKind, setRetryKind] = useState<ErrorRetryKind>(null);
    const [notice, setNotice] = useState('');
    const [target, setTarget] = useState<{ projectId: string | null; documentSessionId: string; projectName: string } | null>(null);
    const [psdCount, setPsdCount] = useState<number | null>(null);

    const scopeProject = sketchUiTarget?.projectId ?? psdTarget?.projectId;
    const scopeSession = sketchUiTarget?.documentSessionId ?? psdTarget?.documentSessionId;
    const psdId = psdTarget?.id;
    const sketch = !!sketchUiTarget;
    const { settings } = useProductionApiGatewayState();

    const busy = busyAction !== '';
    const hasRead = settings.scopes.includes('read');
    const hasRun = settings.scopes.includes('run');
    const hasControl = settings.scopes.includes('control');
    const writesEnabled = hasRun && hasControl;
    const partialWrites = settings.enabled && hasRun !== hasControl;
    const ready = !!connection && settings.enabled && hasRead;

    const agent = AGENTS.find(item => item.id === selected)!;
    const autoSetup = AUTO_SETUP.has(selected);
    const currentStatus = clientStatus[selected];
    const checkingCurrent = !!checkingClients[selected];
    const activeFormat: ConfigFormat = selected === 'other' ? customFormat : agent.format;

    const setClientStatus = useCallback((client: AgentId, status: CanvasMcpClientStatus | undefined) => {
        if (status) statusCache[client] = status;
        else delete statusCache[client];
        if (alive.current) {
            setClientStatusState(previous => {
                const next = { ...previous };
                if (status) next[client] = status;
                else delete next[client];
                return next;
            });
        }
    }, []);

    const showError = useCallback((raw: unknown, kind: ErrorRetryKind, token?: string) => {
        const message = raw instanceof Error ? raw.message : String(raw);
        if (!alive.current) return;
        setNotice('');
        setRetryKind(kind);
        setError(redactSecret(message, token ?? connection?.token));
    }, [connection?.token]);

    const close = () => { dialog.current?.close(); onClose(); };

    const syncBridgeInfo = useCallback(async (overrideToken?: string) => {
        const info = await getLocalBridgeInfo();
        if (!alive.current) return info;
        setBridgeMeta({
            bridgeRunning: info.bridgeRunning,
            capabilitiesAvailable: Boolean(info.capabilitiesAvailable),
            agentLinked: Boolean(info.agentLinked),
            lastRequestAt: info.lastRequestAt ?? null,
            lastActionSummary: info.lastActionSummary ?? null,
            logs: Array.isArray(info.logs) ? info.logs : [],
        });
        if (overrideToken && info.token) {
            setConnection(prev => (prev ? { ...prev, token: overrideToken } : prev));
        }
        return info;
    }, []);

    const loadConnection = useCallback(async () => {
        setLoading(true); setError(''); setRetryKind(null);
        try {
            if (!await ensureLocalBridge()) throw new Error('请在桌面版中使用连接器；若已打开，请完整重启应用后重试。');
            const [info, launch] = await Promise.all([
                getLocalBridgeInfo(),
                invoke<CanvasMcpLaunch>('canvas_mcp_launch_info'),
            ]);
            if (!info.token || !info.bridgeRunning) throw new Error('本机服务暂未就绪，请重试。');
            if (alive.current) {
                setConnection({ token: info.token, launch });
                setBridgeMeta({
                    bridgeRunning: info.bridgeRunning,
                    capabilitiesAvailable: Boolean(info.capabilitiesAvailable),
                    agentLinked: Boolean(info.agentLinked),
                    lastRequestAt: info.lastRequestAt ?? null,
                    lastActionSummary: info.lastActionSummary ?? null,
                    logs: Array.isArray(info.logs) ? info.logs : [],
                });
            }
        } catch (reason) {
            if (alive.current) setConnection(null);
            showError(`本机连接检查失败：${reason instanceof Error ? reason.message : String(reason)}`, 'load');
        } finally {
            if (alive.current) setLoading(false);
        }
    }, [showError]);

    const checkClient = useCallback(async (client: AgentId, surfaceError = false) => {
        if (!AUTO_SETUP.has(client)) return;
        attemptedChecksRef.current.add(client);
        if (alive.current) setCheckingClients(prev => ({ ...prev, [client]: true }));
        try {
            const status = await invoke<CanvasMcpClientStatus>('canvas_mcp_client_setup', { client, operation: 'status' });
            setClientStatus(client, status);
        } catch (reason) {
            setClientStatus(client, undefined);
            if (surfaceError) {
                showError(`客户端检测失败：${reason instanceof Error ? reason.message : String(reason)}`, 'status');
            }
        } finally {
            if (alive.current) setCheckingClients(prev => ({ ...prev, [client]: false }));
        }
    }, [setClientStatus, showError]);

    const refreshAllClients = useCallback(async () => {
        if (!connection || refreshingAll) return;
        attemptedChecksRef.current.clear();
        setRefreshingAll(true);
        setError(''); setRetryKind(null);
        // Check selected client first, then scan the remaining ones in small batches to avoid CPU spikes.
        const ordered = [selected, ...AUTO_SETUP_LIST.filter(id => id !== selected)].filter(id => AUTO_SETUP.has(id));
        const queue = [...ordered];
        const worker = async () => {
            while (queue.length > 0 && alive.current) {
                const next = queue.shift();
                if (next) await checkClient(next, false);
            }
        };
        await Promise.all([worker(), worker(), worker()]);
        void syncBridgeInfo().catch(() => {});
        if (alive.current) setRefreshingAll(false);
    }, [connection, refreshingAll, selected, checkClient, syncBridgeInfo]);

    useEffect(() => {
        alive.current = true;
        dialog.current?.showModal();
        void loadConnection();
        return () => { alive.current = false; };
    }, [loadConnection]);

    // Check uncached statuses in the background once the bridge is ready so sidebar dots reflect reality.
    useEffect(() => {
        if (!connection) return;
        const missing = AUTO_SETUP_LIST.filter(id => !statusCache[id]);
        if (!missing.length) return;
        const ordered = [selected, ...missing.filter(id => id !== selected)].filter(id => !statusCache[id]);
        let cancelled = false;
        const run = async () => {
            for (const id of ordered) {
                if (cancelled || !alive.current) return;
                await checkClient(id, id === selected);
            }
        };
        void run();
        return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [connection]);

    useEffect(() => {
        if (!autoSetup || !connection || statusCache[selected] || attemptedChecksRef.current.has(selected)) return;
        void checkClient(selected, true);
    }, [selected, autoSetup, connection, checkClient]);

    useEffect(() => {
        setTarget(null); setPsdCount(null);
        if (!canvasActive || !ready || !connection) return;
        const controller = new AbortController();
        const timeout = window.setTimeout(() => {
            showError('读取画布超时，请检查目标画布和本机连接后重试。', 'load');
            controller.abort();
        }, 10000);
        const read = async (operation: 'state' | 'psd') => {
            const response = await fetch(`${EXTENSION_BRIDGE_ORIGIN}/canvas/v1/request`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${connection.token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    operation, projectId: scopeProject, documentSessionId: scopeSession,
                    ...(operation === 'psd' ? { payload: { id: psdId } } : {}),
                }),
                signal: controller.signal,
            });
            const data = await response.json();
            if (!response.ok || data.ok === false) throw new Error(data.error || '读取失败');
            return data;
        };
        void read('state').then(async state => {
            if (!state.documentSessionId || !('projectId' in state)) throw new Error('canvas_not_ready');
            if (sketch && (state.projectId !== scopeProject || state.documentSessionId !== scopeSession)) {
                throw new Error('目标画布或会话不匹配');
            }
            if (scopeSession && !sketch) {
                const psd = await read('psd');
                if (psdId ? psd.id !== psdId || !Number.isInteger(psd.count) : !Array.isArray(psd.documents)) {
                    throw new Error('PSD 文档未就绪');
                }
                if (!controller.signal.aborted) setPsdCount(psdId ? psd.count : psd.documents.length);
            }
            if (!controller.signal.aborted) setTarget(state);
        }).catch(reason => {
            if (alive.current && !controller.signal.aborted) {
                const detail = reason instanceof Error ? reason.message : String(reason);
                showError(
                    sketch ? `精绘画布连接失败：${detail}`
                        : scopeSession ? `PSD 连接检查失败：${detail}`
                            : '当前画布尚未就绪，请打开目标画布后重试。',
                    'load',
                );
            }
        }).finally(() => window.clearTimeout(timeout));
        return () => { controller.abort(); window.clearTimeout(timeout); };
    }, [canvasActive, ready, connection, scopeProject, scopeSession, psdId, sketch, showError]);

    const saveAccess = async (enabled: boolean, nextWrites: boolean) => {
        setBusyAction('access'); setError(''); setRetryKind(null); setNotice('');
        const scopes: ProductionApiScope[] = nextWrites ? ['read', 'run', 'control'] : ['read'];
        try {
            await invoke('production_api_gateway_configure', { enabled, scopes });
            setProductionApiGatewayAccess(enabled, scopes);
            if (alive.current) {
                const toggledEnabled = enabled !== settings.enabled;
                setNotice(
                    enabled
                        ? nextWrites ? '本机服务已开启，允许读取、编辑与生成。' : '本机服务已开启（当前为只读模式）。'
                        : toggledEnabled
                            ? '本机服务已暂停，所有外部连接将暂不可用。'
                            : nextWrites ? '已设为允许生成与编辑（开启本机服务后生效）。' : '已设为仅读取（开启本机服务后生效）。',
                );
            }
        } catch (reason) {
            showError(reason instanceof Error ? reason.message : '连接设置未保存，请重试。', 'load');
        } finally {
            if (alive.current) setBusyAction('');
        }
    };

    const remember = (id: AgentId) => {
        try { localStorage.setItem(LAST_AGENT_KEY, id); } catch { /* optional preference */ }
        setLastUsed(id);
    };

    const buildPrompt = (status = clientStatus[selected]) => {
        if (psdUiTarget) {
            const lines = ['请使用 qiaodoumayi-canvas MCP 的 PSD 转 Unity UI 切图工具处理当前设计稿：'];
            if (psdUiTarget.psdPath) lines.push(`- PSD 路径：${psdUiTarget.psdPath}`);
            if (psdUiTarget.workdir) lines.push(`- 共享工作目录（workdir）：${psdUiTarget.workdir}`);
            if (psdUiTarget.outDir) lines.push(`- 导出目录（outDir）：${psdUiTarget.outDir}`);
            if (psdUiTarget.artboardId != null) {
                lines.push(`- 目标画板：${psdUiTarget.artboardName || psdUiTarget.artboardId}（artboard=${psdUiTarget.artboardId}）`);
            }
            lines.push(
                '请按以下闭环流程执行：',
                '1. 先调用 psd_ui_rules 读取游戏 UI 切图规范；',
                psdUiTarget.workdir
                    ? `2. 调用 psd_ui_summary（workdir=${JSON.stringify(psdUiTarget.workdir)}${psdUiTarget.artboardId != null ? `, artboard=${psdUiTarget.artboardId}` : ''}）检查当前切片方案、动态占位、文字与体检问题；`
                    : '2. 调用 psd_ui_inspect 解析目标 PSD 并读取方案摘要；',
                '3. 按规范使用 psd_ui_override 修正不合规项（技能/头像等动态内容用 exportMode="slot"，可本地化按钮文字用 hideText=true，列表重复项只留模板其余 skip，底框/进度条/按钮底开 nineSlice，对称花纹 mirror，框与压边控件拆组；按命名规范用 file 改名：<模块>_<属性>_<名称>、按钮 btn_<属性>、公共资源 common_<属性>_<名称>，小写下划线，同类 _01/_02，直到没有 NAME_UNTRANSLATED/NAME_STYLE）；',
                `4. 调用 psd_ui_export 导出切图${psdUiTarget.outDir ? `到 outDir=${JSON.stringify(psdUiTarget.outDir)}` : ''}${psdUiTarget.artboardId != null ? `（artboard=${psdUiTarget.artboardId}）` : ''}；`,
                '5. 调用 psd_ui_view（target="contact"）查看总览图复检，若仍有残字、粘连或未九宫项，继续 psd_ui_override 并重导直到完全符合规范。',
            );
            const prompt = lines.join('\n');
            return selected === 'grokbot'
                ? status?.configured && status.localCommand ? formatGrokBotPrompt(status.localCommand, prompt) : ''
                : prompt;
        }
        if ((canvasActive || sketch) && !target) return '';
        const scope = target && canvasActive
            ? `目标项目：${JSON.stringify(target.projectName || '未命名项目')}。projectId=${JSON.stringify(target.projectId)}，documentSessionId=${JSON.stringify(target.documentSessionId)}。请先将这两个标识一起传给 canvas_get_state 核对目标；目标画布无需在前台打开。若前台显示其他画布，请继续按上述标识在后台读取、编辑和生成，不要切换或修改其他画布。只有目标不存在或指定会话校验失败时，才停下告知我，不要擅自替换标识。`
            : '请先调用 canvas_get_state，告诉我当前项目名称与 projectId，确认目标后再继续。';
        const instructions = psdTarget
            ? `通过 canvas_capabilities 核对 PSD 工具，调用 canvas_psd_read ${psdId ? `读取当前文档 ${JSON.stringify(psdTarget.name)}，id=${JSON.stringify(psdId)}` : '列出这个画布已导入的 PSD'}。已知图层名称用 query 定位，已知图层 ID 用 layerId，读取目标与修订号。按我的要求用 canvas_psd_edit 修改。同一图层的批量生图一次传有序 rows，每行填 label 和 prompt，整批查一个任务回执。需要看合成图传 view=preview，显隐用 kind=visibility 和 visible。`
            : '先通过 canvas_capabilities 了解可用工具，需要看图时调用 canvas_read_image。若目标画布仍为「未命名项目/未命名画布」且正在为特定人物角色生成或写入资料，请优先调用 canvas_execute(action="rename_project", payload={name:"<角色名>", onlyIfUntitled:true})（或在 canvas_execute 的 payload 中附带 projectName:"<角色名>"）自动将画布改名为对应角色名。按我的后续要求编辑和生成。';
        const prompt = `请使用 qiaodoumayi-canvas MCP 连接本机 Atelier。\n${scope}\n${sketchUiTarget ? sketchMcpInstructions(sketchUiTarget) : instructions}使用稳定的 requestId，提交后通过 canvas_get_task 查询，只有 completed=true 才算完成。`;
        return selected === 'grokbot'
            ? status?.configured && status.localCommand ? formatGrokBotPrompt(status.localCommand, prompt) : ''
            : prompt;
    };

    const runProbe = async () => {
        if (!connection) return;
        setBusyAction('probe'); setError(''); setRetryKind(null); setNotice('');
        try {
            const clientArg = autoSetup ? selected : 'workbuddy';
            const res = await invoke<CanvasMcpClientStatus>('canvas_mcp_client_setup', { client: clientArg, operation: 'probe' });
            if (!alive.current) return;
            const snap: ProbeSnapshot = {
                toolCount: res.toolCount || 0,
                totalToolCount: res.totalToolCount || res.toolCount || 0,
                tools: Array.isArray(res.tools) ? res.tools : [],
                canvasReady: Boolean(res.canvasReady),
                latencyMs: res.latencyMs,
                verifiedAt: res.verifiedAt,
            };
            lastProbeSnapshot = snap;
            setProbeData(snap);
            setTab('tools');
            void syncBridgeInfo().catch(() => {});
        } catch (reason) {
            showError(reason instanceof Error ? reason.message : String(reason), 'probe');
        } finally {
            if (alive.current) setBusyAction('');
        }
    };

    const install = async () => {
        setBusyAction('install'); setError(''); setRetryKind(null); setNotice('');
        const targetWrites = (!settings.enabled && hasRun && !hasControl) ? true : writesEnabled;
        const scopes: ProductionApiScope[] = targetWrites ? ['read', 'run', 'control'] : ['read'];
        try {
            await invoke('production_api_gateway_configure', { enabled: true, scopes });
            setProductionApiGatewayAccess(true, scopes);
            const result = await invoke<CanvasMcpClientStatus>('canvas_mcp_client_setup', { client: selected, operation: 'install' });
            if (!alive.current) return;
            setClientStatus(selected, result);
            if (Array.isArray(result.tools) && result.tools.length > 0) {
                const snap: ProbeSnapshot = {
                    toolCount: result.toolCount || 0,
                    totalToolCount: result.totalToolCount || result.tools.length,
                    tools: result.tools,
                    canvasReady: Boolean(result.canvasReady),
                    latencyMs: result.latencyMs,
                    verifiedAt: result.verifiedAt,
                };
                lastProbeSnapshot = snap;
                setProbeData(snap);
            }
            remember(selected);
            rememberConfiguredMcpClient(selected);
            const prompt = buildPrompt(result);
            const copied = !!prompt && await copyTextToClipboard(prompt, dialog.current || undefined).then(() => true, () => false);
            if (!alive.current) return;
            const totalCount = result.totalToolCount || result.toolCount || 0;
            if (selected === 'grokbot') {
                setNotice(`本机连接已准备，${totalCount} 项工具自检通过。${copied ? '接入提示词已复制，粘贴到 Grok Bot 后允许本机执行即可。' : '打开目标画布后复制接入提示词即可。'}`);
                return;
            }
            setNotice(
                `${result.changed ? '配置已写入并保留原有连接。' : '配置已核对，无需重复写入。'} `
                + `${totalCount} 项工具自检通过`
                + `${result.latencyMs != null ? `（${result.latencyMs} ms）` : ''}。`
                + `${result.refreshRequested ? `${agent.name} 将自动重载配置。` : ''}`
                + `${copied ? '项目提示词已自动复制。' : result.canvasReady ? '' : '打开目标画布后再复制提示词。'}`,
            );
        } catch (reason) {
            showError(reason instanceof Error ? reason.message : String(reason), 'install');
        } finally {
            if (alive.current) setBusyAction('');
        }
    };

    const removeClient = async () => {
        setConfirmRemove(false);
        setBusyAction('remove'); setError(''); setRetryKind(null); setNotice('');
        try {
            const result = await invoke<CanvasMcpClientStatus>('canvas_mcp_client_setup', { client: selected, operation: 'remove' });
            if (!alive.current) return;
            setClientStatus(selected, result);
            forgetConfiguredMcpClient(selected);
            setNotice(result.removed
                ? `已从 ${agent.name} 移除 Atelier 连接，原配置已自动备份并保留其他服务。`
                : `${agent.name} 中未发现 Atelier 连接条目。`);
        } catch (reason) {
            showError(reason instanceof Error ? reason.message : String(reason), 'remove');
        } finally {
            if (alive.current) setBusyAction('');
        }
    };

    const rotateToken = async () => {
        setConfirmRotate(false);
        setBusyAction('rotate'); setError(''); setRetryKind(null); setNotice('');
        try {
            const nextToken = await resetLocalBridgeToken();
            if (!alive.current) return;
            attemptedChecksRef.current.clear();
            Object.keys(statusCache).forEach(key => { delete statusCache[key as AgentId]; });
            setClientStatusState({});
            setConnection(prev => (prev ? { ...prev, token: nextToken } : prev));
            setNotice('本机访问密钥已重置。所有已接入的客户端需重新点击「检测并修复连接」以同步新密钥。');
            void syncBridgeInfo(nextToken).catch(() => {});
            const queue = [...AUTO_SETUP_LIST];
            void (async () => {
                for (const id of queue) {
                    if (!alive.current) return;
                    await checkClient(id, false);
                }
            })();
        } catch (reason) {
            showError(reason instanceof Error ? reason.message : '重置访问密钥失败，请重试。', 'load');
        } finally {
            if (alive.current) setBusyAction('');
        }
    };

    const copy = async (kind: 'config' | 'prompt' | 'path') => {
        setBusyAction('copy'); setError(''); setRetryKind(null); setNotice('');
        try {
            let text = '';
            if (kind === 'path') {
                text = currentStatus?.configPath || '';
                if (!text) throw new Error('暂未获取到配置文件路径。');
            } else if (kind === 'prompt') {
                text = buildPrompt();
                if (!text) throw new Error('当前画布尚未就绪，请稍后重试。');
            } else {
                text = fullConfig;
                if (!text) throw new Error('连接配置尚未就绪。');
            }
            await copyTextToClipboard(text, dialog.current || undefined);
            if (!alive.current) return;
            if (kind !== 'path') remember(selected);
            setNotice(kind === 'path' ? '配置文件路径已复制。'
                : kind === 'config' ? selected === 'grokbot' ? '接入说明已复制，可直接粘贴到 Grok Bot。' : '完整配置已复制（含本机访问密钥），请勿公开分享。'
                    : selected === 'grokbot' ? '接入提示词已复制，粘贴到 Grok Bot 并允许本机执行。' : '项目提示词已复制，直接粘贴到 Agent 对话即可。');
        } catch (reason) {
            showError(reason instanceof Error ? reason.message : '复制失败，请重试。', null);
        } finally {
            if (alive.current) setBusyAction('');
        }
    };

    const copyField = async (label: string, value: string) => {
        setError(''); setRetryKind(null); setNotice('');
        try {
            await copyTextToClipboard(value, dialog.current || undefined);
            if (alive.current) setNotice(`${label}已复制。`);
        } catch { showError('复制失败，请重试。', null); }
    };

    const revealConfig = async () => {
        const path = currentStatus?.configPath;
        if (!path) return;
        try {
            await invoke('open_folder_in_explorer', { path });
        } catch (reason) {
            showError(reason instanceof Error ? reason.message : '无法打开文件位置，可能是配置目录尚未创建。', null);
        }
    };

    const handleRetry = () => {
        if (retryKind === 'install') void install();
        else if (retryKind === 'probe') void runProbe();
        else if (retryKind === 'status') void checkClient(selected, true);
        else if (retryKind === 'remove') void removeClient();
        else void loadConnection();
    };

    const fullConfig = useMemo(() => {
        if (selected === 'grokbot') {
            return clientStatus.grokbot?.configured && clientStatus.grokbot.localCommand
                ? formatGrokBotPrompt(clientStatus.grokbot.localCommand, '') : '';
        }
        return connection ? formatCanvasMcpConfig(connection.launch, connection.token, activeFormat) : '';
    }, [selected, clientStatus.grokbot, connection, activeFormat]);

    const displayedConfig = useMemo(() => {
        if (selected === 'grokbot') return fullConfig;
        return connection
            ? formatCanvasMcpConfig(connection.launch, connection.token, activeFormat, { redactToken: !revealSecret })
            : '';
    }, [selected, fullConfig, connection, activeFormat, revealSecret]);

    const doubaoFields = useMemo(
        () => (connection ? formatDoubaoMcpFields(connection.launch, connection.token) : []),
        [connection],
    );

    const groupedTools = useMemo(() => groupTools(probeData?.tools || []), [probeData]);
    const recentLogs = useMemo(() => (bridgeMeta?.logs || []).slice(-20).reverse(), [bridgeMeta]);

    const primaryAgents = AGENTS.filter(item => item.id !== 'other');
    const otherAgent = AGENTS.find(item => item.id === 'other')!;

    const renderNavItem = (item: typeof AGENTS[number]) => {
        const status = clientStatus[item.id];
        const checking = !!checkingClients[item.id];
        const dotClass = !AUTO_SETUP.has(item.id)
            ? ''
            : status?.configured
                ? 'is-ready'
                : (status?.stale || status?.issue)
                    ? 'is-warn'
                    : '';
        return (
            <button
                key={item.id}
                type="button"
                className="ac-nav-item"
                aria-pressed={selected === item.id}
                disabled={busy}
                onClick={() => {
                    setSelected(item.id);
                    setError(''); setRetryKind(null); setNotice('');
                    setConfirmRemove(false); setConfirmRotate(false);
                    if (tab === 'guide') setTab('overview');
                }}
            >
                <AgentIcon id={item.id} />
                <span className="ac-nav-label">{tUi(item.name)}</span>
                {lastUsed === item.id && <span className="ac-nav-tag">{tUi('上次使用')}</span>}
                {checking
                    ? <LoaderCircle size={11} className="agent-connection-spin" aria-hidden="true" />
                    : dotClass && <span className={`ac-dot ${dotClass}`} title={dotClass === 'is-ready' ? tUi('已就绪') : tUi('需修复')} aria-hidden="true" />}
            </button>
        );
    };

    const canCopyPrompt = (ready || !!psdUiTarget)
        && !busy
        && (!autoSetup || !!currentStatus?.configured)
        && (!(canvasActive || sketch) || !!target);

    const tabs = (
        <div className="ac-tabs" role="tablist" aria-label={tUi('连接面板视图')}>
            <button type="button" role="tab" className="ac-tab" aria-selected={tab === 'overview'} onClick={() => setTab('overview')}>
                {tUi('概览')}
            </button>
            <button type="button" role="tab" className="ac-tab" aria-selected={tab === 'config'} onClick={() => setTab('config')}>
                {tUi('配置')}
            </button>
            <button type="button" role="tab" className="ac-tab" aria-selected={tab === 'tools'} onClick={() => setTab('tools')}>
                {tUi('工具')}
            </button>
        </div>
    );

    const activeContextText = sketch
        ? (target ? (target.projectName || scopeProject || '') : '')
        : psdTarget
            ? (psdCount !== null ? (psdId ? `${psdTarget.name || 'PSD'} · ${psdCount} 层` : `${psdCount} 份 PSD`) : '')
            : psdUiTarget
                ? (psdUiTarget.psdName || tUi('PSD 切图'))
                : canvasActive && target
                    ? (target.projectName || '')
                    : '';

    return createPortal(
        <dialog
            ref={dialog}
            className={`agent-connection-dialog ${isDark ? 'is-dark' : 'is-light'}`}
            aria-labelledby="agent-connection-title"
            onCancel={event => { event.preventDefault(); close(); }}
            onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget && event.detail === 1) close(); }}
            onPointerDown={event => event.stopPropagation()}
            onDoubleClick={event => event.stopPropagation()}
            onKeyDown={event => event.stopPropagation()}
        >
            <div className="ac-layout">
                <aside className="ac-sidebar">
                    <div className="ac-sidebar-head">
                        <div>
                            <h2 id="agent-connection-title">{tUi('连接 Agent')}</h2>
                            <p className="ac-eyebrow">ATELIER · MCP</p>
                        </div>
                        <button
                            type="button"
                            className="ac-icon-btn"
                            disabled={!connection || refreshingAll || busy}
                            title={tUi('重新检测全部客户端状态')}
                            aria-label={tUi('重新检测全部客户端状态')}
                            onClick={() => void refreshAllClients()}
                        >
                            <RefreshCw size={13} className={refreshingAll ? 'agent-connection-spin' : undefined} />
                        </button>
                    </div>
                    <nav className="ac-nav" aria-label={tUi('选择 Agent')}>
                        {primaryAgents.map(renderNavItem)}
                        <div className="ac-nav-divider" aria-hidden="true" />
                        {renderNavItem(otherAgent)}
                    </nav>
                    <div className="ac-sidebar-foot">
                        <button
                            type="button"
                            className="ac-about-btn"
                            aria-pressed={tab === 'guide'}
                            onClick={() => setTab(prev => (prev === 'guide' ? 'overview' : 'guide'))}
                        >
                            <span>{tUi('了解 Atelier MCP')}</span>
                            <ArrowUpRight size={13} />
                        </button>
                    </div>
                </aside>

                <main className="ac-main">
                    {tab === 'overview' ? (
                        <>
                            <button type="button" className="ac-close is-floating" aria-label={tUi('关闭连接面板')} onClick={close}>
                                <X size={18} />
                            </button>
                            <div className="ac-hero" aria-hidden="true">
                                <div className="ac-hero-pair">
                                    <div className="ac-brand">
                                        <img src={windowIcon} alt="" draggable={false} />
                                        <span>Atelier</span>
                                    </div>
                                    <div className="ac-hero-bridge" data-ready={(ready && (!autoSetup || !!currentStatus?.configured)) || undefined}>
                                        {/* GPU-composited subtle flowing light rails (immune to SVG zero-height gradient quirks) */}
                                        <span className="ac-beam-rail is-left" aria-hidden="true"><i /></span>
                                        <span className="ac-beam-rail is-right" aria-hidden="true"><i /></span>
                                        <svg className="ac-hero-svg" viewBox="0 0 180 48" fill="none" aria-hidden="true">
                                            {/* Continuous minimal horizontal wire */}
                                            <path className="ac-cable" d="M 0 24 L 61 24" />
                                            <path className="ac-cable" d="M 119 24 L 180 24" />
                                            {/* Contact seam shimmer when signal crosses the coupler */}
                                            <line className="ac-coupler-spark" x1="91.5" y1="16" x2="91.5" y2="32" />
                                            {/* Frameless machined horizontal plug (left half) */}
                                            <g className="ac-coupler-left">
                                                <line className="ac-coupler-stroke" x1="60" y1="24" x2="70" y2="24" />
                                                <rect className="ac-coupler-body" x="70" y="17.5" width="14" height="13" rx="3.5" />
                                                <line className="ac-coupler-detail" x1="74.5" y1="20.5" x2="74.5" y2="27.5" />
                                                <line className="ac-coupler-pin" x1="84" y1="21" x2="90.5" y2="21" />
                                                <line className="ac-coupler-pin" x1="84" y1="27" x2="90.5" y2="27" />
                                            </g>
                                            {/* Matching precision socket (right half) */}
                                            <g className="ac-coupler-right">
                                                <path className="ac-coupler-body" d="M 94 17.5 H 104.5 A 3.5 3.5 0 0 1 108 21 V 27 A 3.5 3.5 0 0 1 104.5 30.5 H 94 A 1.5 1.5 0 0 1 92.5 29 V 19 A 1.5 1.5 0 0 1 94 17.5 Z" />
                                                <line className="ac-coupler-detail" x1="103" y1="20.5" x2="103" y2="27.5" />
                                                <line className="ac-coupler-stroke" x1="108" y1="24" x2="120" y2="24" />
                                            </g>
                                        </svg>
                                    </div>
                                    <div className="ac-brand">
                                        <AgentIcon id={selected} />
                                        <span>{tUi(agent.name)}</span>
                                    </div>
                                </div>
                                <div className="ac-hero-caption">{tUi('从一句想法，到画布上的作品')}</div>
                            </div>
                        </>
                    ) : (
                        <header className="ac-compact-head">
                            <div className="ac-compact-identity">
                                <AgentIcon id={selected} />
                                <h3>{tab === 'guide' ? tUi('了解 Atelier MCP') : selected === 'other' ? tUi('标准 MCP 客户端') : agent.name}</h3>
                            </div>
                            <div className="ac-compact-right">
                                {tabs}
                                <button type="button" className="ac-close" aria-label={tUi('关闭连接面板')} onClick={close}>
                                    <X size={17} />
                                </button>
                            </div>
                        </header>
                    )}

                    <div className="ac-content">
                        {tab === 'overview' && (
                            <div className="ac-view">
                                <div className="ac-title-bar">
                                    <h3>{selected === 'other' ? tUi('用你喜欢的 Agent 继续创作') : `${tUi('在')} ${agent.name} ${tUi('里使用 Atelier')}`}</h3>
                                    {tabs}
                                </div>
                                <p className="ac-lead">{tUi(agent.description)}</p>

                                <div className="ac-rows">
                                    <div className="ac-row">
                                        <div className="ac-access-row">
                                            <span className="ac-status-inline">
                                                <span className={`ac-dot ${ready ? 'is-ready' : 'is-idle'}`} aria-hidden="true" />
                                                {tUi(loading ? '检测中…' : !connection ? '服务不可用' : ready ? '本机服务就绪' : '连接已关闭')}
                                            </span>
                                            <button
                                                type="button"
                                                className="ac-subtle-btn"
                                                disabled={loading || busy || !connection}
                                                onClick={() => void saveAccess(!(settings.enabled && hasRead), writesEnabled)}
                                            >
                                                {tUi(settings.enabled && hasRead ? '关闭连接' : '开启连接')}
                                            </button>
                                            {activeContextText && <span className="ac-status-note">{activeContextText}</span>}
                                            <div className="ac-access-right">
                                                {partialWrites && (
                                                    <button
                                                        type="button"
                                                        className="ac-text-btn is-warn"
                                                        disabled={busy || !connection}
                                                        onClick={() => void saveAccess(true, true)}
                                                    >
                                                        {tUi('补齐权限')}
                                                    </button>
                                                )}
                                                <label className="ac-switch-label">
                                                    <button
                                                        type="button"
                                                        role="switch"
                                                        className="ac-switch"
                                                        aria-checked={writesEnabled}
                                                        disabled={loading || busy || !connection}
                                                        onClick={() => void saveAccess(settings.enabled, !writesEnabled)}
                                                    >
                                                        <span />
                                                    </button>
                                                    {tUi('允许生成与编辑')}
                                                </label>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="ac-row">
                                        <div className="ac-row-head">
                                            <strong>
                                                {!autoSetup
                                                    ? tUi('手动配置标准 MCP')
                                                    : busyAction === 'install'
                                                        ? tUi(selected === 'grokbot' ? '正在准备本机连接…' : '正在自动配置…')
                                                        : checkingCurrent
                                                            ? tUi('正在检测…')
                                                            : currentStatus?.configured
                                                                ? tUi(selected === 'grokbot' ? '本机连接已就绪' : '客户端配置已就绪')
                                                                : currentStatus?.stale
                                                                    ? tUi('配置需重新同步')
                                                                    : currentStatus?.issue
                                                                        ? tUi('配置异常')
                                                                        : tUi('尚未配置')}
                                            </strong>
                                            {autoSetup && (
                                                <div className="ac-row-actions">
                                                    <button
                                                        type="button"
                                                        className="ac-text-btn is-faint"
                                                        disabled={!connection || busy || checkingCurrent}
                                                        onClick={() => void checkClient(selected, true)}
                                                    >
                                                        <RefreshCw size={11} className={checkingCurrent ? 'agent-connection-spin' : undefined} />
                                                        {tUi('刷新')}
                                                    </button>
                                                    {currentStatus?.present && selected !== 'doubao' && (
                                                        confirmRemove ? (
                                                            <>
                                                                <button type="button" className="ac-subtle-btn is-danger" disabled={busy} onClick={() => void removeClient()}>
                                                                    {tUi('确认移除')}
                                                                </button>
                                                                <button type="button" className="ac-text-btn" disabled={busy} onClick={() => setConfirmRemove(false)}>
                                                                    {tUi('取消')}
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                className="ac-text-btn is-faint"
                                                                disabled={!connection || busy}
                                                                title={tUi('仅移除 Atelier 条目并自动备份原文件')}
                                                                onClick={() => setConfirmRemove(true)}
                                                            >
                                                                <Trash2 size={11} />
                                                                {tUi('移除')}
                                                            </button>
                                                        )
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        <p className="ac-row-text">
                                            {!autoSetup
                                                ? tUi(agent.setup)
                                                : currentStatus?.configured
                                                    ? tUi(agent.readyHint)
                                                    : tUi(agent.setup)}
                                        </p>

                                        {autoSetup && currentStatus?.issue && (
                                            <div className="ac-issue-line" role="note">
                                                <AlertTriangle size={13} />
                                                <span>{currentStatus.issue}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        {tab === 'config' && (
                            <div className="ac-view">
                                <div className="ac-config-bar">
                                    {selected === 'other' ? (
                                        <div className="ac-segmented" role="group" aria-label={tUi('配置格式')}>
                                            {(['json', 'toml', 'yaml'] as ConfigFormat[]).map(fmt => (
                                                <button key={fmt} type="button" aria-pressed={customFormat === fmt} onClick={() => setCustomFormat(fmt)}>
                                                    {fmt.toUpperCase()}
                                                </button>
                                            ))}
                                        </div>
                                    ) : (
                                        <span className="ac-format-label">
                                            {selected === 'doubao' ? 'STDIO FIELDS' : selected === 'grokbot' ? 'LOCAL COMMAND' : activeFormat.toUpperCase()}
                                        </span>
                                    )}
                                    <div className="ac-row-actions">
                                        {selected !== 'grokbot' && (
                                            <button type="button" className="ac-text-btn" onClick={() => setRevealSecret(v => !v)}>
                                                {revealSecret ? <EyeOff size={12} /> : <Eye size={12} />}
                                                {tUi(revealSecret ? '隐藏密钥' : '显示密钥')}
                                            </button>
                                        )}
                                        <button type="button" className="ac-subtle-btn" disabled={!fullConfig || busy} onClick={() => void copy('config')}>
                                            <Copy size={12} />
                                            {tUi('复制')}
                                        </button>
                                    </div>
                                </div>

                                {selected === 'doubao' ? (
                                    <dl className="ac-fields">
                                        {doubaoFields.map(field => {
                                            const isSecret = 'secret' in field && field.secret;
                                            const shown = isSecret && !revealSecret ? `${field.value.slice(0, 4)}••••••••${field.value.slice(-4)}` : field.value;
                                            return (
                                                <div key={field.label} className="ac-field-item">
                                                    <dt>{field.label}</dt>
                                                    <dd><code title={isSecret && !revealSecret ? undefined : field.value}>{shown}</code></dd>
                                                    <button type="button" className="ac-icon-btn" aria-label={`${tUi('复制')} ${field.label}`} onClick={() => void copyField(field.label, field.value)}>
                                                        <Copy size={12} />
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </dl>
                                ) : (
                                    <div className="ac-code-box">
                                        <pre>{displayedConfig || tUi(selected === 'grokbot' ? '点击右下角「准备本机连接」后生成。' : '本机连接尚未就绪。')}</pre>
                                    </div>
                                )}

                                <div className="ac-kv-list">
                                    {autoSetup && currentStatus?.configPath && (
                                        <div className="ac-kv-row">
                                            <span className="ac-kv-label">{tUi('配置文件')}</span>
                                            <div className="ac-kv-value">
                                                <code title={currentStatus.configPath}>{currentStatus.configPath}</code>
                                                <button type="button" className="ac-icon-btn" title={tUi('复制路径')} aria-label={tUi('复制路径')} onClick={() => void copy('path')}>
                                                    <Copy size={12} />
                                                </button>
                                                {currentStatus.configExists && (
                                                    <button type="button" className="ac-icon-btn" title={tUi('打开所在位置')} aria-label={tUi('打开所在位置')} onClick={() => void revealConfig()}>
                                                        <FolderOpen size={12} />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                    <div className="ac-kv-row">
                                        <span className="ac-kv-label">{tUi('访问密钥')}</span>
                                        <div className="ac-kv-value">
                                            {confirmRotate ? (
                                                <>
                                                    <button type="button" className="ac-subtle-btn is-danger" disabled={busy} onClick={() => void rotateToken()}>
                                                        {tUi('确认重置')}
                                                    </button>
                                                    <button type="button" className="ac-text-btn" disabled={busy} onClick={() => setConfirmRotate(false)}>
                                                        {tUi('取消')}
                                                    </button>
                                                </>
                                            ) : (
                                                <button type="button" className="ac-text-btn" disabled={!connection || busy} onClick={() => setConfirmRotate(true)}>
                                                    <KeyRound size={12} />
                                                    {tUi('重置密钥')}
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {tab === 'tools' && (
                            <div className="ac-view">
                                <div className="ac-probe-head">
                                    <div className="ac-probe-metric">
                                        <span className="ac-probe-num">{probeData ? probeData.totalToolCount : '—'}</span>
                                        <span className="ac-probe-unit">{tUi('项工具')}</span>
                                        {probeData && (
                                            <span className="ac-probe-meta">
                                                {probeData.latencyMs != null ? `${probeData.latencyMs} ms · ` : ''}
                                                {tUi(probeData.canvasReady ? '画布就绪' : '待打开画布')}
                                            </span>
                                        )}
                                    </div>
                                    <button type="button" className="ac-subtle-btn" disabled={!connection || busy} onClick={() => void runProbe()}>
                                        {busyAction === 'probe' ? <LoaderCircle size={12} className="agent-connection-spin" /> : <Activity size={12} />}
                                        {tUi(probeData ? '重新自检' : '运行自检')}
                                    </button>
                                </div>

                                {probeData && groupedTools.length > 0 ? (
                                    <>
                                        <div className="ac-cap-grid">
                                            {groupedTools.map(group => (
                                                <div key={group.label} className="ac-cap-cell">
                                                    <div className="ac-cap-top">
                                                        <strong>{tUi(group.label)}</strong>
                                                        <span>{group.items.length}</span>
                                                    </div>
                                                    <p>{tUi(group.summary)}</p>
                                                </div>
                                            ))}
                                        </div>
                                        <div className="ac-raw-toggle">
                                            <button type="button" className="ac-text-btn is-faint" aria-expanded={showRawTools} onClick={() => setShowRawTools(v => !v)}>
                                                <ChevronDown size={13} style={{ transform: showRawTools ? 'rotate(180deg)' : undefined, transition: 'transform .16s ease' }} />
                                                {tUi(showRawTools ? '收起工具标识' : '查看工具标识')}
                                            </button>
                                        </div>
                                        {showRawTools && (
                                            <div className="ac-raw-names">
                                                {probeData.tools.map(name => <span key={name}>{name}</span>)}
                                            </div>
                                        )}
                                    </>
                                ) : (
                                    <div className="ac-cap-grid">
                                        {TOOL_GROUPS.map(group => (
                                            <div key={group.label} className="ac-cap-cell">
                                                <div className="ac-cap-top">
                                                    <strong>{tUi(group.label)}</strong>
                                                </div>
                                                <p>{tUi(group.summary)}</p>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                <section className="ac-section">
                                    <div className="ac-section-head">
                                        <strong>{tUi('调用记录')}</strong>
                                        <button
                                            type="button"
                                            className="ac-text-btn is-faint"
                                            disabled={!connection}
                                            onClick={() => void syncBridgeInfo().catch(reason => showError(reason, null))}
                                        >
                                            <RefreshCw size={11} />
                                            {tUi('刷新')}
                                        </button>
                                    </div>
                                    {recentLogs.length === 0 ? (
                                        <div className="ac-log-empty">{tUi('暂无记录')}</div>
                                    ) : (
                                        <div className="ac-log-list">
                                            {recentLogs.map((entry, idx) => (
                                                <div key={`${entry.at}-${entry.action}-${idx}`} className="ac-log-row">
                                                    <span className="ac-log-time">{formatClockTime(entry.at)}</span>
                                                    <span className="ac-log-action">
                                                        <code>{entry.action}</code>
                                                        {entry.nodeId ? <span>{entry.nodeId}</span> : entry.error ? <span>{entry.error}</span> : null}
                                                    </span>
                                                    <span className={`ac-dot is-${entry.ok ? 'ready' : 'warn'}`} title={entry.ok ? tUi('成功') : (entry.error || tUi('失败'))} />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </section>
                            </div>
                        )}

                        {tab === 'guide' && (
                            <div className="ac-view">
                                <div className="ac-guide-list">
                                    <article className="ac-guide-item">
                                        <strong>{tUi('读取')}</strong>
                                        <p>{tUi('读取画布状态、模型渠道与原图，支持后台项目会话。')}</p>
                                    </article>
                                    <article className="ac-guide-item">
                                        <strong>{tUi('创作')}</strong>
                                        <p>{tUi('编辑节点、调用生成模型，以及 PSD 与游戏工具链。')}</p>
                                    </article>
                                    <article className="ac-guide-item">
                                        <strong>{tUi('安全')}</strong>
                                        <p>{tUi('仅限本机回环访问，密钥校验保护，写入前自动备份。')}</p>
                                    </article>
                                </div>
                                <div className="ac-section">
                                    <ol className="ac-steps">
                                        <li><b>01</b><span>{tUi('选择左侧客户端，点击「一键配置」完成写入与自检。')}</span></li>
                                        <li><b>02</b><span>{tUi('如需只读模式，关闭「允许生成与编辑」。')}</span></li>
                                        <li><b>03</b><span>{tUi('复制项目提示词粘贴至对话，结果保留在原项目中。')}</span></li>
                                    </ol>
                                </div>
                            </div>
                        )}
                    </div>

                    {(error || notice) && (
                        <div className={`ac-feedback ${error ? 'is-error' : 'is-success'}`} aria-live="polite" role={error ? 'alert' : 'status'}>
                            {error ? <AlertCircle size={13} /> : <Check size={13} />}
                            <span className="ac-feedback-text">{error || tUi(notice)}</span>
                            {error && retryKind && (
                                <button type="button" className="ac-feedback-btn" disabled={loading || busy} onClick={handleRetry}>
                                    <RefreshCw size={11} />
                                    {tUi('重试')}
                                </button>
                            )}
                            <button type="button" className="ac-feedback-btn" aria-label={tUi('关闭提示')} onClick={() => { setError(''); setRetryKind(null); setNotice(''); }}>
                                <X size={11} />
                            </button>
                        </div>
                    )}

                    <footer className="ac-footer">
                        <div className="ac-footer-links">
                            {agent.guide && (
                                <button
                                    type="button"
                                    className="ac-text-btn is-faint"
                                    onClick={() => void openProviderWebsite(agent.guide).catch(() => showError('无法打开浏览器，请稍后重试。', null))}
                                >
                                    {tUi('接入指南')}
                                    <ArrowUpRight size={13} />
                                </button>
                            )}
                        </div>

                        <button
                            type="button"
                            className="ac-btn-secondary"
                            disabled={!canCopyPrompt}
                            onClick={() => void copy('prompt')}
                        >
                            <Copy size={14} />
                            {tUi(selected === 'grokbot' ? '复制接入提示词' : sketch ? '复制精绘提示词' : psdUiTarget ? '复制切图提示词' : '复制项目提示词')}
                        </button>

                        <button
                            type="button"
                            className="ac-btn-primary"
                            disabled={!connection || busy || loading || (autoSetup && checkingCurrent)}
                            onClick={() => void (autoSetup ? install() : copy('config'))}
                        >
                            {busyAction === 'install'
                                ? <LoaderCircle size={14} className="agent-connection-spin" />
                                : autoSetup ? <Plug size={14} /> : <Copy size={14} />}
                            {autoSetup
                                ? currentStatus?.configured
                                    ? tUi('检测并修复连接')
                                    : selected === 'grokbot'
                                        ? tUi('准备本机连接')
                                        : currentStatus?.stale
                                            ? tUi('修复并同步')
                                            : `${tUi('一键配置')} ${agent.name}`
                                : tUi('复制 MCP 配置')}
                        </button>
                    </footer>
                </main>
            </div>
        </dialog>,
        document.body,
    );
}

