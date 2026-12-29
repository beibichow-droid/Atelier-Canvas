import { invoke } from '@tauri-apps/api/core';
import { useSyncExternalStore } from 'react';
import { hasNativeShell } from './qdmCli';
import type { SessionToolDef } from './sessionHarness';

export type AppConnectorDocument = { id?: number; name: string; width: number; height: number; saved: boolean };
export type AppConnectorState = { version: string; documents: AppConnectorDocument[]; activeDocumentId?: number | null; activeDocumentName?: string | null; layers?: unknown[] };
/** 宿主软件内的桥接件（插件 / 包 / 首选项）；不需要时为 null。 */
export type AppConnectorPlugin = { name: string; installed: boolean; ready: boolean; detail: string };
export type AppConnectorResult = { installed?: boolean; running?: boolean; executable?: string; plugin?: AppConnectorPlugin | null; state?: AppConnectorState; value?: unknown; requestId?: string; preview?: { path: string; dataUrl: string } };

/** 本机设计软件连接器：exe 内原生桥（COM + ExtendScript），状态存本地，工具只在启用时下发。 */
export type AppConnector = {
    id: string;
    name: string;
    mention: string;
    changedEvent: string;
    tools: SessionToolDef[];
    enabled: () => boolean;
    setEnabled: (enabled: boolean) => void;
    subscribe: (listener: () => void) => () => void;
    command: (action: string, payload?: Record<string, unknown>, signal?: AbortSignal) => Promise<AppConnectorResult>;
    isTool: (name: string) => boolean;
    activeTools: () => SessionToolDef[];
    runTool: (name: string, args: Record<string, unknown>, workspaceRoot: string, signal?: AbortSignal) => Promise<AppConnectorResult>;
    activeDocumentLabel: (state?: AppConnectorState) => string;
    /** 连接前需要用户填写的设置（软件路径或访问令牌）；没有时为 undefined。 */
    setup?: AppConnectorSetup;
    /** 需要装进宿主软件的桥接件名称；不需要插件时为 undefined。 */
    plugin?: string;
    readSetup: () => string;
    writeSetup: (value: string) => void;
};

export type AppConnectorSetup = {
    /** 发给原生桥的字段名。 */
    field: 'executablePath' | 'token' | 'projectPath';
    label: string;
    placeholder: string;
    help: string;
    /** 令牌、工程路径必填；软件路径留空时自动查找。 */
    required: boolean;
    secret: boolean;
};

type Envelope = { ok: boolean; data: AppConnectorResult; error?: string };

export function createAppConnector(config: {
    id: string;
    name: string;
    command: string;
    storageKey: string;
    changedEvent: string;
    mention: string;
    tools: SessionToolDef[];
    /** 把模型参数转成原生桥的目标文档字段。 */
    target: (args: Record<string, unknown>) => Record<string, unknown>;
    setup?: AppConnectorSetup;
    plugin?: string;
}): AppConnector {
    const setupKey = `${config.storageKey}_setup`;
    const readSetup = () => {
        try { return localStorage.getItem(setupKey) || ''; } catch { return ''; }
    };
    const writeSetup = (value: string) => {
        if (value.trim()) localStorage.setItem(setupKey, value.trim());
        else localStorage.removeItem(setupKey);
        window.dispatchEvent(new Event(config.changedEvent));
    };
    const active = new Set<AbortController>();
    const enabled = () => {
        try { return hasNativeShell() && localStorage.getItem(config.storageKey) === '1'; } catch { return false; }
    };
    const subscribe = (listener: () => void) => {
        window.addEventListener(config.changedEvent, listener);
        window.addEventListener('storage', listener);
        return () => {
            window.removeEventListener(config.changedEvent, listener);
            window.removeEventListener('storage', listener);
        };
    };
    const setEnabled = (next: boolean) => {
        localStorage.setItem(config.storageKey, next ? '1' : '0');
        if (!next) for (const controller of active) controller.abort();
        window.dispatchEvent(new Event(config.changedEvent));
    };
    const native = async (request: Record<string, unknown>): Promise<AppConnectorResult> => {
        let envelope: Envelope;
        try { envelope = await invoke<Envelope>(config.command, { request }); }
        catch (reason) { throw new Error(reason instanceof Error ? reason.message : String(reason)); }
        if (!envelope.ok) throw new Error(envelope.error || `${config.name} 请求失败`);
        return envelope.data;
    };
    const command = async (action: string, payload: Record<string, unknown> = {}, signal?: AbortSignal) => {
        if (!hasNativeShell()) throw new Error(`连接 ${config.name} 需要 Windows 桌面应用`);
        signal?.throwIfAborted();
        const requestId = crypto.randomUUID();
        const cancel = () => { void native({ action: 'cancel', requestId }).catch(() => {}); };
        signal?.addEventListener('abort', cancel, { once: true });
        try {
            const setup = config.setup ? readSetup() : '';
            const data = await native({ ...payload, ...(setup ? { [config.setup!.field]: setup } : {}), action, requestId });
            signal?.throwIfAborted();
            return data;
        } finally { signal?.removeEventListener('abort', cancel); }
    };
    const prefix = `${config.id}_`;
    const isTool = (name: string) => config.tools.some(tool => tool.function.name === name);
    return {
        id: config.id, name: config.name, mention: config.mention, changedEvent: config.changedEvent, tools: config.tools,
        enabled, setEnabled, subscribe, command, isTool, setup: config.setup, plugin: config.plugin, readSetup, writeSetup,
        activeTools: () => enabled() ? config.tools : [],
        runTool: async (name, args, workspaceRoot, signal) => {
            if (!enabled() || !isTool(name)) throw new Error(`${config.name} 连接器未启用，请先在工具页连接`);
            const controller = new AbortController();
            const abort = () => controller.abort();
            signal?.throwIfAborted(); signal?.addEventListener('abort', abort, { once: true }); active.add(controller);
            try { return await command(name.slice(prefix.length), { code: args.code, ...config.target(args), workspaceRoot }, controller.signal); }
            finally { signal?.removeEventListener('abort', abort); active.delete(controller); }
        },
        activeDocumentLabel: state => state?.activeDocumentName || state?.documents.find(doc => doc.id !== undefined && doc.id === state.activeDocumentId)?.name || '',
    };
}

export function useAppConnectorEnabled(connector: AppConnector): boolean {
    return useSyncExternalStore(connector.subscribe, connector.enabled, connector.enabled);
}
