import { useSyncExternalStore } from 'react';
import type { AppConnector, AppConnectorResult } from './appConnector';
import { illustratorConnector } from './illustratorConnector';
import { photoshopConnector } from './photoshopConnector';
import { afterEffectsConnector, blenderConnector, mayaConnector, unityConnector, unrealConnector } from './scriptedConnectors';
import type { SessionToolDef } from './sessionHarness';

/** 所有本机设计软件连接器；智能体只经这里取工具和派发，不按软件名分支。 */
export const DESIGN_CONNECTORS: AppConnector[] = [photoshopConnector, illustratorConnector, afterEffectsConnector, blenderConnector, mayaConnector, unrealConnector, unityConnector];

export const DESIGN_CONNECTOR_TOOL_NAMES: string[] = DESIGN_CONNECTORS.flatMap(connector => connector.tools.map(tool => tool.function.name));

export function designConnectorForTool(name: string): AppConnector | undefined {
    return DESIGN_CONNECTORS.find(connector => connector.isTool(name));
}

export function isDesignConnectorTool(name: string): boolean {
    return Boolean(designConnectorForTool(name));
}

/** 会修改本机文档的工具，需要按命令执行走授权。 */
export function isDesignConnectorExecuteTool(name: string): boolean {
    return isDesignConnectorTool(name) && name.endsWith('_execute');
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @Blender，或直接写软件名（Blender、After Effects、AfterEffects、Unreal Engine、Unreal）。 */
function mentioned(connector: AppConnector, text: string): boolean {
    const names = [...new Set([connector.mention.slice(1), connector.name, connector.name.split(' ')[0]])];
    return names.some(name => new RegExp(`(?<![A-Za-z])${escape(name)}(?![A-Za-z])`, 'i').test(text));
}

export function mentionedDesignConnectors(text: string): AppConnector[] {
    return DESIGN_CONNECTORS.filter(connector => mentioned(connector, text));
}

/** 已启用连接器的工具；传 text 时只给文中提到的连接器。 */
export function designConnectorTools(text?: string): SessionToolDef[] {
    return DESIGN_CONNECTORS.filter(connector => text === undefined || mentioned(connector, text)).flatMap(connector => connector.activeTools());
}

export function runDesignConnectorTool(name: string, args: Record<string, unknown>, workspaceRoot: string, signal?: AbortSignal): Promise<AppConnectorResult> {
    const connector = designConnectorForTool(name);
    if (!connector) return Promise.reject(new Error(`未知连接器工具：${name}`));
    return connector.runTool(name, args, workspaceRoot, signal);
}

export function designConnectorToolLabel(name: string): string {
    const connector = designConnectorForTool(name);
    if (!connector) return name;
    const action = name.slice(connector.id.length + 1);
    return `${connector.name} · ${action === 'execute' ? '执行脚本' : action === 'preview' ? '检查预览' : '读取文档'}`;
}

function subscribeDesignConnectors(listener: () => void): () => void {
    const stops = DESIGN_CONNECTORS.map(connector => connector.subscribe(listener));
    return () => stops.forEach(stop => stop());
}
const enabledSnapshot = () => DESIGN_CONNECTORS.filter(connector => connector.enabled()).map(connector => connector.id).join(',');

/** 当前已启用的连接器 id（逗号分隔，便于作为 memo 依赖）。 */
export function useEnabledDesignConnectorIds(): string {
    return useSyncExternalStore(subscribeDesignConnectors, enabledSnapshot, enabledSnapshot);
}

/** 告诉模型已连接哪些软件、怎样在软件里完成并自检；没有已连接软件时为空。 */
export function designConnectorGuidance(tools: SessionToolDef[]): string {
    const connected = DESIGN_CONNECTORS.filter(connector => tools.some(tool => connector.isTool(tool.function.name)));
    if (!connected.length) return '';
    const list = connected.map(connector => `${connector.name}（${connector.tools.map(tool => tool.function.name).join(' / ')}）`).join('、');
    return `\n\n【已连接的本机软件】${list}。这些工具直接操作用户电脑上正在打开的软件窗口，用户能实时看到每一步。任务涉及这些软件时：先调用 *_inspect 读取当前场景或文档；再用 *_execute 分步在软件里完成，每次只做一部分；每完成关键一步调用 *_preview 查看真实画面，对照用户需求检查构图、比例、材质、灯光和文字，不符合就继续修改，符合后再交付并说明改了什么。不要用 run_command 查找进程或安装路径，也不要只写脚本文件让用户自己运行。工具返回“未运行”或“插件未安装”时，如实告诉用户打开软件或到连接器页安装插件，不要改成离线脚本。`;
}
