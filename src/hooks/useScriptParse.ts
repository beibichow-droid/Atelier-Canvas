import { getCustomModelConfig } from '../config/customModelTemplates';
import { useCallback, type Dispatch, type SetStateAction } from 'react';
import type { CanvasNode, Connection, NodeGroup } from '../types';
import { resolveNodeApiKey } from '../utils/nodeApiKeyResolver';
import { PLATFORM_GROUP_AUTO } from '../utils/platformGroupTokens';
import { getModelSettings } from '../utils/modelSettingsMemory';
import {
    extractGeminiOfficialText,
    isGeminiChatModel,
    normalizeGeminiApiFormat,
    type AgentChatMessage,
} from '../utils/geminiChatApi';
import { postAgentChatRequest } from '../utils/agentChatStream';
import { allowsLocalNoAuth } from '../utils/localApiAuth';
import { resolveMergedChatModelSelection, resolveReasoningEffortForModel } from '../utils/reasoningEffort';
import {
    applySmartPrompts,
    bindAssetNodeIds,
    buildScriptParseSmartPrompt,
    buildScriptParseSystemPrompt,
    concatAllPrompts,
    markPromptsGenerating,
    parseScriptParseResult,
    parseSmartPromptPayload,
    readScriptParseConstraints,
    readScriptParseResult,
    readScriptParseShotCount,
    replacePromptVisualStyle,
    scriptParseMissingArtCounts,
    scriptParsePromptDoneCount,
    type ScriptParsePromptMode,
} from '../utils/scriptParse';
import { findScriptParseTextSource, resolveScriptParseText } from '../utils/scriptParseSource';
import { planScriptParseGrid, type ScriptParseGridMode } from '../utils/scriptParseGrid';

interface ApiConfig {
    id: string;
    type: string;
    provider?: string;
    modelName?: string;
    key?: string;
    url?: string;
    savedApiKeyId?: string;
}

interface UseScriptParseParams {
    nodesMap: Map<string, CanvasNode>;
    connections: Connection[];
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setGroups: Dispatch<SetStateAction<NodeGroup[]>>;
    generateId: () => string;
    deleteNodes?: (nodeIds: string[]) => boolean;
    setSettingsOpen: Dispatch<SetStateAction<boolean>>;
    notifyCanvas?: (message: string, kind: 'success' | 'error') => void;
}

function resolveScriptParseChatConfig(node: CanvasNode, apiConfigs: ApiConfig[]) {
    const rawId =
        (node.settings?.chatModel as string) || (node.settings?.model as string) || 'gemini-3-pro';
    const merged = resolveMergedChatModelSelection(rawId);
    const chatModelId = merged.id;
    let config = apiConfigs.find((c) => c.id === chatModelId && c.type === 'Chat');
    if (!config) config = apiConfigs.find((c) => c.id === 'gemini-3-pro' && c.type === 'Chat');
    if (!config) config = apiConfigs.find((c) => c.type === 'Chat');
    return { config, chatModelId, mergedEffort: merged.effort };
}

function resolvePlatformGroup(node: CanvasNode, chatModelId: string): string {
    const saved = String((node.settings as Record<string, unknown> | undefined)?.platformGroup ?? '').trim();
    if (saved) return saved;
    return getModelSettings(chatModelId)?.platformGroup || PLATFORM_GROUP_AUTO;
}

function resolveApiKey(
    node: CanvasNode,
    config: ApiConfig | undefined,
    chatModelId: string,
    globalApiKey: string,
    platformGroup: string,
): string {
    const baseUrl = (config?.url || 'https://api.openai.com').replace(/\/+$/, '');
    return resolveNodeApiKey(
        config?.key,
        globalApiKey,
        (node.settings as Record<string, unknown> | undefined)?.savedApiKeyId as string | undefined,
        {
            platformGroup,
            modelName: config?.modelName || chatModelId,
            modelId: config?.id || chatModelId,
            baseUrl,
            modelSavedApiKeyId: config?.savedApiKeyId,
        },
    );
}

function extractAiContent(data: unknown, useGeminiOfficial: boolean): string {
    if (useGeminiOfficial) return extractGeminiOfficialText(data);
    const payload = data as {
        choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
        data?: { choices?: Array<{ message?: { content?: string } }>; content?: string };
        content?: string;
    };
    let aiContent =
        payload.choices?.[0]?.message?.content ||
        payload.data?.choices?.[0]?.message?.content ||
        payload.content ||
        payload.data?.content ||
        '';
    if (Array.isArray(aiContent)) {
        aiContent = aiContent
            .map((item) =>
                item && typeof item === 'object' && item.type === 'text'
                    ? item.text
                    : typeof item === 'string'
                      ? item
                      : '',
            )
            .join('');
    }
    return typeof aiContent === 'string' ? aiContent : '';
}

function patchNode(
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>,
    nodeId: string,
    patch: Partial<CanvasNode> & { settingsPatch?: Record<string, unknown> },
) {
    const { settingsPatch, ...rest } = patch;
    setNodes((prev) =>
        prev.map((n) => {
            if (n.id !== nodeId) return n;
            return {
                ...n,
                ...rest,
                settings: settingsPatch ? { ...n.settings, ...settingsPatch } : n.settings,
            };
        }),
    );
}

function asIdList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
}

export const useScriptParse = ({
    nodesMap,
    connections,
    apiConfigs,
    globalApiKey,
    setNodes,
    setConnections,
    setGroups,
    generateId,
    deleteNodes,
    setSettingsOpen,
    notifyCanvas,
}: UseScriptParseParams) => {
    const runChatJson = useCallback(async (node: CanvasNode, systemPrompt: string, userText: string) => {
        const { config, chatModelId, mergedEffort } = resolveScriptParseChatConfig(node, apiConfigs);
        const platformGroup = resolvePlatformGroup(node, chatModelId);
        const apiKey = resolveApiKey(node, config, chatModelId, globalApiKey, platformGroup);
        const baseUrl = (config?.url || 'https://api.openai.com').replace(/\/+$/, '');
        if (!apiKey && !allowsLocalNoAuth(config, baseUrl)) {
            setSettingsOpen(true);
            throw new Error('请先在 API 设置中配置 Key');
        }
        const modelName = config?.modelName || config?.id || 'gemini-3-pro-preview';
        const geminiApiFormat = normalizeGeminiApiFormat(node.settings?.scriptParseGeminiApiFormat);
        const useGeminiOfficial = !getCustomModelConfig(chatModelId)?.nativeChat && isGeminiChatModel(chatModelId, modelName) && geminiApiFormat === 'gemini-official';
        const reasoningEffort = resolveReasoningEffortForModel(
            chatModelId,
            mergedEffort ?? (node.settings?.scriptParseReasoningEffort as string | undefined),
            modelName,
        );
        const apiMessages: AgentChatMessage[] = [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userText },
        ];
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 180000);
        try {
            const response = await postAgentChatRequest({
                modelId: chatModelId,
                format: useGeminiOfficial ? 'gemini-official' : 'openai',
                baseUrl,
                apiKey,
                modelName,
                messages: apiMessages,
                signal: controller.signal,
                stream: false,
                reasoningEffort,
                maxTokens: 16000,
            });
            if (!response.ok) {
                let errText = '';
                try {
                    errText = await response.text();
                } catch {
                    errText = `HTTP ${response.status}`;
                }
                throw new Error(errText || `API Error: ${response.status}`);
            }
            const data = await response.json();
            const aiContent = extractAiContent(data, useGeminiOfficial);
            if (!aiContent.trim()) throw new Error('API 返回内容为空');
            return { aiContent, modelName };
        } finally {
            clearTimeout(timeoutId);
        }
    }, [apiConfigs, globalApiKey, setSettingsOpen]);

    const handleScriptParse = useCallback(async (nodeId: string) => {
        const node = nodesMap.get(nodeId);
        if (!node || node.type !== 'script-parse') return;
        const source = findScriptParseTextSource(nodeId, connections, nodesMap);
        const scriptText = resolveScriptParseText(node, source);
        if (!scriptText.trim()) {
            patchNode(setNodes, nodeId, {
                isGenerating: false,
                errorMsg: '请先连接文本节点或粘贴剧本',
                settingsPatch: { scriptParseStatus: 'failed' },
            });
            return;
        }

        patchNode(setNodes, nodeId, {
            isGenerating: true,
            errorMsg: undefined,
            settingsPatch: { scriptParseStatus: 'running', scriptParseProgress: 0.08 },
        });

        try {
            const shotCount = readScriptParseShotCount(node.settings as Record<string, unknown> | undefined);
            const extra = String(node.settings?.customAnalysisPrompt || '').trim();
            const constraints = readScriptParseConstraints(node.settings as Record<string, unknown> | undefined);
            const { aiContent, modelName } = await runChatJson(
                node,
                buildScriptParseSystemPrompt(shotCount, extra, constraints),
                scriptText,
            );
            const result = parseScriptParseResult(aiContent, { model: modelName, shotCount, constraints });
            patchNode(setNodes, nodeId, {
                isGenerating: false,
                nodeName: result.scriptTitle || node.nodeName,
                settingsPatch: {
                    scriptParseResult: result,
                    scriptParseStatus: 'done',
                    scriptParseProgress: 1,
                    scriptParseStage: 'confirm',
                },
            });
            notifyCanvas?.(`已拆解 ${result.rows.length} 个镜头`, 'success');
        } catch (error: unknown) {
            const err = error as Error;
            const message = err.name === 'AbortError' ? '请求超时，请稍后重试' : err.message || '脚本解析失败，请重试';
            patchNode(setNodes, nodeId, {
                isGenerating: false,
                errorMsg: message,
                settingsPatch: { scriptParseStatus: 'failed' },
            });
            notifyCanvas?.(message, 'error');
        }
    }, [connections, nodesMap, notifyCanvas, runChatJson, setNodes]);

    const handleScriptParseCompose = useCallback(async (nodeId: string, mode: ScriptParsePromptMode, shotNo?: number) => {
        const node = nodesMap.get(nodeId);
        if (!node || node.type !== 'script-parse') return;
        const current = readScriptParseResult(node.settings as Record<string, unknown> | undefined);
        if (!current || current.rows.length === 0) {
            notifyCanvas?.('请先解析脚本', 'error');
            return;
        }
        if (mode === 'concat') {
            const constraints = readScriptParseConstraints(node.settings as Record<string, unknown> | undefined);
            const next = concatAllPrompts(current, shotNo, constraints);
            patchNode(setNodes, nodeId, {
                settingsPatch: { scriptParseResult: next, scriptParseStage: 'prompts' },
            });
            notifyCanvas?.(
                shotNo != null ? `已本地拼接第 ${shotNo} 镜` : `已本地拼接 ${scriptParsePromptDoneCount(next)} 条提示词`,
                'success',
            );
            return;
        }

        const generating = markPromptsGenerating(current, shotNo);
        patchNode(setNodes, nodeId, {
            isGenerating: true,
            errorMsg: undefined,
            settingsPatch: { scriptParseResult: generating, scriptParseStatus: 'running', scriptParseStage: 'prompts' },
        });
        try {
            const constraints = readScriptParseConstraints(node.settings as Record<string, unknown> | undefined);
            const { aiContent } = await runChatJson(
                node,
                buildScriptParseSmartPrompt(generating, shotNo, constraints),
                shotNo != null ? `请为第 ${shotNo} 镜合成双轨提示词。` : '请为全部镜头合成双轨提示词。',
            );
            const next = applySmartPrompts(generating, parseSmartPromptPayload(aiContent), shotNo, constraints);
            patchNode(setNodes, nodeId, {
                isGenerating: false,
                settingsPatch: {
                    scriptParseResult: next,
                    scriptParseStatus: 'done',
                    scriptParseStage: 'prompts',
                },
            });
            notifyCanvas?.(
                shotNo != null ? `已智能合成第 ${shotNo} 镜` : `已智能合成 ${scriptParsePromptDoneCount(next)} 条提示词`,
                'success',
            );
        } catch (error: unknown) {
            const err = error as Error;
            const message = err.name === 'AbortError' ? '请求超时，请稍后重试' : err.message || '提示词合成失败';
            patchNode(setNodes, nodeId, {
                isGenerating: false,
                errorMsg: message,
                settingsPatch: { scriptParseStatus: 'failed' },
            });
            notifyCanvas?.(message, 'error');
        }
    }, [nodesMap, notifyCanvas, runChatJson, setNodes]);

    const handleScriptParseCreateGrid = useCallback((nodeId: string, mode: ScriptParseGridMode, assetKey?: string) => {
        const node = nodesMap.get(nodeId);
        if (!node || node.type !== 'script-parse') return;
        const result = readScriptParseResult(node.settings as Record<string, unknown> | undefined);
        const onlyAssetKey = typeof assetKey === 'string' && assetKey.trim() ? assetKey.trim() : undefined;
        if (!result) {
            notifyCanvas?.('请先解析脚本', 'error');
            return;
        }
        if (mode !== 'assets' && scriptParsePromptDoneCount(result) === 0) {
            notifyCanvas?.(
                mode === 'video' ? '请先合成提示词后再创建视频生成器组' : '请先合成提示词后再创建分镜图生成器组',
                'error',
            );
            return;
        }
        if (mode === 'video') {
            const missing = scriptParseMissingArtCounts(result);
            if (missing.characters + missing.scenes + missing.props > 0) {
                notifyCanvas?.('请先生成所有资产图后再创建视频生成器组', 'error');
                return;
            }
        }
        if (mode === 'assets') {
            const total = result.assets.characters.length + result.assets.scenes.length + result.assets.props.length;
            if (total === 0) {
                notifyCanvas?.('没有可生成的资产', 'error');
                return;
            }
            if (onlyAssetKey) {
                const hit = [...result.assets.characters, ...result.assets.scenes, ...result.assets.props].find((item) => item.key === onlyAssetKey);
                if (hit?.nodeId && nodesMap.has(hit.nodeId)) {
                    const prompt = replacePromptVisualStyle(String(hit.prompt || '').trim(), result.globalStyle);
                    setNodes((prev) =>
                        prev.map((item) =>
                            item.id === hit.nodeId ? { ...item, prompt, settings: { ...item.settings, prompt } } : item,
                        ),
                    );
                    notifyCanvas?.('已更新资产节点提示词，可在画布生成', 'success');
                    return;
                }
            }
        }
        const prevNodeIds = asIdList(
            mode === 'image'
                ? node.settings?.scriptParseImageGridNodeIds
                : mode === 'video'
                  ? node.settings?.scriptParseVideoGridNodeIds
                  : node.settings?.scriptParseAssetGridNodeIds,
        );
        const prevGroupIds = asIdList(
            mode === 'image'
                ? node.settings?.scriptParseImageGridGroupIds
                : mode === 'video'
                  ? node.settings?.scriptParseVideoGridGroupIds
                  : node.settings?.scriptParseAssetGridGroupIds,
        );
        const replaceAll = !(mode === 'assets' && onlyAssetKey);
        const plan = planScriptParseGrid({
            sourceNode: node,
            result,
            mode,
            generateId,
            existingNodes: Array.from(nodesMap.values()).filter((item) => !replaceAll || !prevNodeIds.includes(item.id)),
            assetKey: mode === 'assets' ? onlyAssetKey : undefined,
        });
        if (!plan.nodes.length) {
            notifyCanvas?.('没有可创建的格子', 'error');
            return;
        }
        if (replaceAll && prevNodeIds.length) {
            if (deleteNodes) deleteNodes(prevNodeIds);
            else {
                const drop = new Set(prevNodeIds);
                setNodes((prev) => prev.filter((item) => !drop.has(item.id)));
                setConnections((prev) => prev.filter((c) => !drop.has(c.from) && !drop.has(c.to)));
            }
        }
        if (replaceAll && prevGroupIds.length) {
            const dropGroups = new Set(prevGroupIds);
            setGroups((prev) => prev.filter((g) => !dropGroups.has(g.id)));
        }
        setNodes((prev) => [...prev, ...plan.nodes]);
        setConnections((prev) => [...prev, ...plan.connections]);
        if (plan.groups.length) setGroups((prev) => [...prev, ...plan.groups]);
        const idKey =
            mode === 'image'
                ? 'scriptParseImageGridNodeIds'
                : mode === 'video'
                  ? 'scriptParseVideoGridNodeIds'
                  : 'scriptParseAssetGridNodeIds';
        const groupKey =
            mode === 'image'
                ? 'scriptParseImageGridGroupIds'
                : mode === 'video'
                  ? 'scriptParseVideoGridGroupIds'
                  : 'scriptParseAssetGridGroupIds';
        const nextIds = replaceAll ? plan.outputNodeIds : [...prevNodeIds, ...plan.outputNodeIds];
        const nextGroups = replaceAll ? plan.outputGroupIds : prevGroupIds;
        const nextResult =
            mode === 'assets'
                ? bindAssetNodeIds(
                      result,
                      plan.assetKeys.map((key, i) => ({ key, nodeId: plan.outputNodeIds[i] })),
                  )
                : result;
        patchNode(setNodes, nodeId, {
            settingsPatch: {
                [idKey]: nextIds,
                [groupKey]: nextGroups,
                ...(mode === 'assets' ? { scriptParseResult: nextResult } : {}),
            },
        });
        const label = mode === 'image' ? '分镜图格子' : mode === 'video' ? '视频格子' : '资产格子';
        notifyCanvas?.(
            mode === 'assets'
                ? `已创建 ${plan.nodes.length} 个${label}，请在格子上点生成`
                : `已创建 ${plan.nodes.length} 个${label}并连上参考，请在格子上点生成`,
            'success',
        );
    }, [deleteNodes, generateId, nodesMap, notifyCanvas, setConnections, setGroups, setNodes]);

    return { handleScriptParse, handleScriptParseCompose, handleScriptParseCreateGrid };
};
