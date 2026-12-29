import { apiConfigManager } from '../../config';
import { allowsLocalNoAuth } from '../../utils/localApiAuth';
import { conversationScopeKey } from '../../utils/conversationBinding';
import { harnessExecutionArchive } from '../../utils/harnessExecutionArchive';
import { agentWorkspaceSourceId } from '../../utils/agentRuntimePermission';
import { generateId } from '../../utils/helpers';
import { isAntigravityModel } from '../../config/antigravityModels';
import { isCodexChatModel } from '../../utils/codexChat';
import { loadCanvasLibrarySkill } from '../../utils/localSkillInstructions';
import { harnessSkillPackageTurn } from '../../utils/harnessSkillPackages';
import { getStudioHarnessSettings } from '../../utils/studioHarnessSettings';
import { readHarnessPluginConfig } from '../../utils/studioHarnessPlugins';
import { validateHarnessAnswers } from '../../utils/studioHarnessInteraction';
import type { ModelFailure } from '../../utils/localSkillRetry';
import { toastError } from '../../utils/toastStore';
import { runLocalSkillAgentLoop } from '../../services/localSkillAgent.service';
import type { ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';
import type { LocalSkillUserPart } from '../../utils/localSkillContext';
import { currentHarnessImagePrefs, currentHarnessVideoPrefs } from '../../app/studioShell/studioHarnessImages';
import { resolveStudioHomeApiKey } from '../../app/studioShell/studioHomeChat';
import { workspaceAudioContext, type StudioHomeChatAttachment } from '../../app/studioShell/studioHomeChatMessages';
import { resolveStudioComposerMedia, studioComposerAttachmentText } from '../../app/studioShell/studioHomeComposerMedia';
import { continuingHarnessWork, latestUserImageReferences, toLocalSkillHistory, type StudioHomeLocalSkillMessage } from '../../app/studioShell/studioHomeLocalSkillMessages';
import type { WorkspaceAskMode } from './workspaceHarnessTypes';
import type { WorkspaceFile } from './workspaceFiles';
import { workspaceAudioAttachment, workspaceImageAttachment } from './workspaceChatReference';
import { workspaceCanvasAgentPorts } from './workspaceCanvasAgent';
import { CREATIVE_DESK_PRESET, presetPlugins, resolveSessionPreset } from '../../utils/sessionHarness';
import {
    bumpWorkspaceFiles, getWorkspaceHarness, patchWorkspaceMessage, patchWorkspaceThread, resolveWorkspaceModelId,
    saveWorkspaceThreadNow, scheduleWorkspaceThreadSave, touchWorkspaceThread, workspaceChatModels, workspaceRuntime,
} from './workspaceHarnessStore';

/**
 * 三种执行方式。Flova 的「直接执行 / 必要时询问 / 生成前询问」在这里是给 Agent 的运行约束，
 * 实际的提问通过 Harness 的 ask_user_question 工具和问题卡完成。
 */
const ASK_MODE_RULES: Record<WorkspaceAskMode, string> = {
    direct: '执行方式：直接执行。生成和批量删除不额外确认；参数缺失时按项目已有素材和画布默认值补齐，不要停下来提问。',
    'when-needed': '执行方式：必要时询问。高消耗生成（多张、视频、高分辨率）或批量删除前，用 ask_user_question 确认一次；其余直接执行。',
    'before-generation': '执行方式：生成前询问。每次调用 generate_image、generate_video、generate_audio 或画布生成动作前，都先用 ask_user_question 让用户确认提示词、模型和数量。',
};

function workspaceInstructions(askMode: WorkspaceAskMode, rootPath: string): string {
    return [
        '你在「创作台」中工作：左栏是项目文件，中栏是预览，右栏是这段对话。',
        `项目文件夹：${rootPath}。新的文档写成 Markdown 文件放在这里，按用途分子文件夹（如 docs/、prompts/、storyboard/、skills/），文件夹名就是左栏的分组。生成的图片和视频自动保存到 outputs/。`,
        '用户从画布引用的文档正文和图片会随本轮消息提供。',
        '用户消息里的本机绝对路径用 list_dir 列出、view_image 看图，和标准 Harness 相同。工作区外的读取会弹出批准。不要说创作台没有列目录能力，也不要猜文件名。用户要求按项目里已有的角色、场景、道具来画时，reference_paths 填左栏这些文件夹里的原图，让人和道具对得上。不要只写文字，也不要提交缩略图地址。其他情况由你判断要不要图生图。每张成图填写 output_dir（角色/<名称>、场景/<名称> 或 道具/<名称>），生成成功后会下载进这个文件夹；OSS 地址也会显示在左栏。提交后会等到画面出来再交给你，下一步由你判断，不要提交完就当已经看过。同一轮把设定写进角色/、场景/、道具/ 下的设定.md。',
        '不要在画布上创建、修改或连接节点，也不要调用画布工具。用户要把文件放上画布时，让他们在项目文件里使用「发送到画布」。',
        ASK_MODE_RULES[askMode],
    ].join('\n');
}

function toAttachment(file: ChatPanelAttachmentFile) {
    return {
        name: file.displayName || file.name || '附件', type: file.type, size: file.size, content: file.content,
        _assetId: file._assetId, _documentAssetId: file._documentAssetId, preview: file.preview || file.url, url: file.url,
        _ossRemoteUrl: file._ossRemoteUrl,
        isImage: Boolean(file.isImage || file.type?.startsWith('image/')),
        isVideo: Boolean(file.isVideo || file.type?.startsWith('video/')),
    };
}

/** 发送一轮。会话正文、生图记录和中断都只属于这个会话，不碰画布 Chat 与首页会话。 */
export async function sendWorkspaceMessage(threadId: string, text: string, files: ChatPanelAttachmentFile[], mediaRefs: readonly WorkspaceFile[] = []): Promise<void> {
    const store = getWorkspaceHarness();
    const view = store.threads[threadId];
    const rootPath = store.rootPath;
    const trimmed = text.trim();
    if (!view?.loaded || (!trimmed && !files.length && !mediaRefs.length)) return;
    if (!rootPath) { toastError('工作区目录尚未就绪，请稍后再试'); return; }
    const runtime = workspaceRuntime(threadId);
    if (runtime.abort) { toastError('上一条还在执行，请等待完成或先停止'); return; }

    const settings = store.index.settings;
    const modelId = resolveWorkspaceModelId(settings.modelId);
    const config = workspaceChatModels(modelId).find(item => item.id === modelId);
    const userId = generateId(), assistantId = generateId();
    const scope = conversationScopeKey('studio-home', rootPath, threadId);
    const preset = resolveSessionPreset(settings.preset || CREATIVE_DESK_PRESET);
    const continuation = continuingHarnessWork(view.messages, trimmed);
    const otherFiles = files.filter(file => !file.isAudio);
    const user: StudioHomeLocalSkillMessage = { id: userId, role: 'user', content: trimmed, files: otherFiles.length ? otherFiles.map(toAttachment) : undefined, timestamp: Date.now() };
    const assistant: StudioHomeLocalSkillMessage = {
        id: assistantId, role: 'assistant', content: '', timestamp: Date.now(), statusDetail: '正在思考…',
        // 记下本轮实际用的预设，回复上的「会话插件」标签据此显示。
        presetId: preset.id, presetTitle: preset.title, presetPlugins: presetPlugins(preset.id, scope),
        outcome: 'running', toolSteps: [], plan: continuation.plan || [], checks: continuation.checks, localSkillEdits: [], agentMindTrace: [], imageSourceScope: scope,
    };
    const history = toLocalSkillHistory(view.messages);
    runtime.abort = new AbortController();
    const signal = runtime.abort.signal;
    const current = () => {
        const active = getWorkspaceHarness();
        return active.projectKey === store.projectKey ? active.threads[threadId] : undefined;
    };
    const currentAssistant = () => current()?.messages.find(message => message.id === assistantId);
    patchWorkspaceThread(threadId, { messages: [...view.messages, user, assistant], sending: true, statusDetail: '正在思考…' });
    touchWorkspaceThread(threadId, trimmed);
    void saveWorkspaceThreadNow(threadId);

    try {
        const audioAttachments: StudioHomeChatAttachment[] = [];
        const audioSources = [...mediaRefs.filter(file => file.kind === 'audio'), ...files.filter(file => file.isAudio)];
        for (const file of audioSources) {
            signal.throwIfAborted();
            audioAttachments.push(await workspaceAudioAttachment(rootPath, file, userId, audioAttachments.length + 1));
        }
        signal.throwIfAborted();
        let userWithAttachments = user;
        if (audioAttachments.length) {
            userWithAttachments = { ...user, files: [...audioAttachments, ...(user.files ?? [])] };
            if (currentAssistant()) {
                patchWorkspaceMessage(threadId, userId, { files: userWithAttachments.files });
                await saveWorkspaceThreadNow(threadId);
            }
        }

        if (!config) throw new Error('请先在设置里配置 Chat 模型');
        const isCodex = isCodexChatModel(config.id);
        const antigravity = isAntigravityModel(config.id);
        const capabilities = { ...config.chatCapabilities, ...getStudioHarnessSettings().inputCapabilities[config.id] };
        const baseUrl = antigravity ? '' : (apiConfigManager.getResolvedModelBaseUrl(config.id) || config.url || apiConfigManager.getGlobalBaseUrl()).replace(/\/+$/, '');
        const apiKey = antigravity ? '' : isCodex ? 'codex' : resolveStudioHomeApiKey(config, true, settings.platformGroup || undefined);
        if (!isCodex && !antigravity && !apiKey && !allowsLocalNoAuth(config, baseUrl)) throw new Error('请先在模型接口配置里填写 API Key');
        patchWorkspaceMessage(threadId, assistantId, { modelName: isCodex || antigravity ? config.id : config.modelName || config.id });

        const projectImages: ChatPanelAttachmentFile[] = [];
        for (const file of mediaRefs.filter(file => file.kind === 'image')) {
            signal.throwIfAborted();
            projectImages.push(await workspaceImageAttachment(rootPath, file, projectImages.length + 1));
        }
        signal.throwIfAborted();
        if (projectImages.length) {
            userWithAttachments = { ...userWithAttachments, files: [...projectImages.map(toAttachment), ...(userWithAttachments.files ?? [])] };
            if (currentAssistant()) patchWorkspaceMessage(threadId, userId, { files: userWithAttachments.files });
        }
        // 项目原图始终可供 Harness 工具读取，只有明确支持图片的模型才随文本直接接收它。
        const modelFiles = capabilities.images === true || ((isCodex || antigravity) && capabilities.images !== false) ? [...projectImages, ...otherFiles] : otherFiles;
        const media = await resolveStudioComposerMedia(modelFiles, { apiKey, baseUrl, codex: isCodex, antigravity, capabilities });
        const userText = [trimmed, workspaceAudioContext(audioAttachments), studioComposerAttachmentText(otherFiles)].filter(Boolean).join('\n\n');
        const userParts: LocalSkillUserPart[] = [{ type: 'text', text: userText || '请查看附件' }];
        for (const part of media.parts) {
            if (part.type === 'video_url') userParts.push({ type: 'video_url', video_url: { url: part.video_url.url }, fps: part.fps, media_resolution: part.media_resolution });
            else if (part.image_url?.url) userParts.push({ type: 'image_url', image_url: { url: part.image_url.url } });
        }
        const canvasPorts = workspaceCanvasAgentPorts();
        const skillPackage = settings.skillPackageId
            ? await harnessSkillPackageTurn(scope, rootPath, settings.skillPackageId, view.messages.length > 0)
            : null;
        if (skillPackage) {
            patchWorkspaceMessage(threadId, assistantId, { statusDetail: `技能包：${skillPackage.run.runDir}` });
            if (current()) bumpWorkspaceFiles();
        }
        const boundSkill = skillPackage?.boundSkill
            ?? (settings.canvasSkillId ? await loadCanvasLibrarySkill(`canvas:${settings.canvasSkillId}`) : null);
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

        const result = await runLocalSkillAgentLoop({
            coding: true,
            boundSkill,
            boundSkillIntro: skillPackage?.boundSkillIntro,
            preset: preset.id,
            rootPath, baseUrl, apiKey,
            modelId: config.id,
            modelName: isCodex || antigravity ? config.id : config.modelName || config.id,
            apiProtocol: config.chatProtocol,
            nativeChat: config.nativeChat,
            modelCapabilities: capabilities,
            channelGroups: config.channelGroups,
            reasoningEffort: settings.effort,
            userText, requestText: trimmed, userParts,
            historyMessages: history,
            apiHistory: view.apiHistory,
            facts: view.facts,
            ...continuation,
            codexThreadId: view.codexThreadId,
            contextLog: view.contextLog,
            memorySessionId: threadId,
            permission: 'ask',
            skillId: agentWorkspaceSourceId(rootPath),
            projectId: canvasPorts?.projectId ?? null,
            harnessScope: scope,
            harnessLimits: readHarnessPluginConfig(scope),
            companionInstructions: workspaceInstructions(settings.askMode, rootPath),
            harnessImages: {
                workspaceRoot: rootPath, scope, messageId: assistantId,
                ...latestUserImageReferences([...view.messages, userWithAttachments]),
                prefs: currentHarnessImagePrefs(),
                videoPrefs: currentHarnessVideoPrefs(),
                onCreated: async reference => {
                    const message = currentAssistant();
                    if (!message) throw new Error('原始对话消息已移除，尚未提交生成');
                    patchWorkspaceMessage(threadId, assistantId, { imageGenerations: [...(message.imageGenerations || []).filter(item => item.requestId !== reference.requestId), reference] });
                    await saveWorkspaceThreadNow(threadId);
                },
            },
            onCodexThread: async codexThreadId => {
                if (!currentAssistant()) return;
                patchWorkspaceThread(threadId, { codexThreadId });
                await saveWorkspaceThreadNow(threadId);
            },
            signal,
            callbacks: {
                ...harnessExecutionArchive(`project-workspace:${scope}`, assistantId),
                onStatus: (_status, detail) => {
                    if (!currentAssistant()) return;
                    patchWorkspaceThread(threadId, { statusDetail: detail || '' });
                    patchWorkspaceMessage(threadId, assistantId, { statusDetail: detail || '' });
                },
                onTextDraft: content => patchWorkspaceMessage(threadId, assistantId, { content, firstTokenAt: currentAssistant()?.firstTokenAt || (content ? Date.now() : undefined) }, true),
                onTextUpdate: content => patchWorkspaceMessage(threadId, assistantId, { content }, true),
                onReasoning: (text, block) => {
                    if (!text) return;
                    const trace = { id: block ? `reasoning-${block.id}` : 'reasoning-live', kind: 'thought' as const, label: '模型公开思考', preview: text, startedAt: block?.startedAt || Date.now(), status: 'running' as const };
                    const traces = currentAssistant()?.agentMindTrace || [];
                    patchWorkspaceMessage(threadId, assistantId, { agentMindTrace: [...traces.filter(item => item.id !== trace.id), trace] }, true);
                },
                onMindTrace: item => {
                    const traces = currentAssistant()?.agentMindTrace || [];
                    patchWorkspaceMessage(threadId, assistantId, { agentMindTrace: [...traces.filter(trace => trace.id !== item.id), item] });
                },
                onToolStepStart: step => {
                    const steps = currentAssistant()?.toolSteps || [];
                    patchWorkspaceMessage(threadId, assistantId, { toolSteps: [...steps.filter(item => item.id !== step.id), { ...step, ok: true, status: 'running' }], statusDetail: step.summary });
                },
                onToolStep: step => {
                    const steps = currentAssistant()?.toolSteps || [];
                    patchWorkspaceMessage(threadId, assistantId, { toolSteps: [...steps.filter(item => item.id !== step.id), step] });
                },
                onFileEdit: edit => {
                    const edits = currentAssistant()?.localSkillEdits || [];
                    patchWorkspaceMessage(threadId, assistantId, { localSkillEdits: [...edits.filter(item => item.undoId !== edit.undoId), edit] });
                    if (current()) bumpWorkspaceFiles();
                },
                onPlan: plan => patchWorkspaceMessage(threadId, assistantId, { plan }),
                onChecks: checks => patchWorkspaceMessage(threadId, assistantId, { checks }),
                onFacts: facts => { if (currentAssistant()) patchWorkspaceThread(threadId, { facts }); },
                onTaskResult: taskResult => patchWorkspaceMessage(threadId, assistantId, { taskResult }),
                onCheckpoint: async apiHistory => {
                    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
                    if (!currentAssistant()) return;
                    patchWorkspaceThread(threadId, { apiHistory: structuredClone(apiHistory) });
                    await saveWorkspaceThreadNow(threadId);
                },
                onContextLogUpdate: contextLog => { if (currentAssistant()) patchWorkspaceThread(threadId, { contextLog }); },
                onOpenRouterInfo: openRouterReply => patchWorkspaceMessage(threadId, assistantId, { openRouterReply }),
                onUserQuestions: (request, questionSignal = signal) => {
                    if (currentAssistant()) patchWorkspaceThread(threadId, { questions: request });
                    return new Promise((resolve, reject) => {
                        const abort = () => reject(new DOMException('Aborted', 'AbortError'));
                        runtime.answer = answers => {
                            try {
                                const valid = validateHarnessAnswers(request.questions, answers);
                                questionSignal.removeEventListener('abort', abort);
                                resolve(valid);
                            } catch (error) { toastError(error instanceof Error ? error.message : '回答无效'); }
                        };
                        questionSignal.addEventListener('abort', abort, { once: true });
                    }).finally(() => { runtime.answer = undefined; if (currentAssistant()) patchWorkspaceThread(threadId, { questions: undefined }); }) as Promise<never>;
                },
            },
        });
        patchWorkspaceMessage(threadId, assistantId, {
            content: result.content || '模型没有返回最终说明。', outcome: result.outcome || 'answered',
            toolSteps: result.toolSteps, localSkillEdits: result.edits, statusDetail: '', endedAt: Date.now(), codeDrafts: [],
        });
    } catch (error) {
        const aborted = signal.aborted;
        const failure = error instanceof Error ? error as ModelFailure : undefined;
        let message = failure?.message ?? '发送失败';
        if (failure?.code === 'INSUFFICIENT_BALANCE') {
            const model = config?.provider || config?.modelName;
            message = `${model ? `「${model}」` : '当前模型'}的 API 渠道余额不足。请检查输入框下方「Key」对应的账户，补充余额或切换到可用渠道后发送「继续」。`;
            if (failure.requestId) message += `\n\n请求 ID：${failure.requestId}`;
        }
        const body = currentAssistant()?.content.trim();
        patchWorkspaceMessage(threadId, assistantId, {
            outcome: aborted ? 'cancelled' : 'failed', endedAt: Date.now(), statusDetail: '',
            content: aborted ? (body || '已停止') : `发送失败：${message}`,
        });
        if (!aborted) toastError(message);
    } finally {
        const traces = currentAssistant()?.agentMindTrace;
        if (traces?.some(trace => trace.status === 'running')) {
            patchWorkspaceMessage(threadId, assistantId, { agentMindTrace: traces.map(trace => (trace.status === 'running' ? { ...trace, status: 'done' as const, endedAt: Date.now() } : trace)) });
        }
        runtime.abort = null;
        if (currentAssistant()) {
            patchWorkspaceThread(threadId, { sending: false, statusDetail: '', questions: undefined });
            touchWorkspaceThread(threadId);
            bumpWorkspaceFiles();
            scheduleWorkspaceThreadSave(threadId);
            await saveWorkspaceThreadNow(threadId);
        }
    }
}
