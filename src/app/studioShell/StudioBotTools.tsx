import { useEffect, useMemo } from 'react';
import { LoaderCircle } from 'lucide-react';
import { conversationScopeKey } from '../../utils/conversationBinding';
import { sameLocalSkillRoot } from '../../utils/localSkillRoots';
import { toastError } from '../../utils/toastStore';
import { StudioDocumentPreview } from './StudioDocumentPreview';
import { StudioHomeToolsPane } from './StudioHomeTools';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import { StudioHarnessImageGallery } from './StudioHarnessImageGallery';
import { harnessConversationImages } from './StudioHarnessImagePanel';
import { harnessImagePhase, hydrateHarnessImages, useHarnessImages } from './studioHarnessImages';
import { botRunScope } from './studioBotRuntime';
import type { BotConversation, BotProfile, BotTask } from './studioBots';
import type { BotResource } from './studioBotPresentation';
import { useStudioContentTheme } from './studioContentTheme';

export type BotToolRequest = BotResource & { token: number; chatId: string };

function BotImages({ tasks }: { tasks: BotTask[] }) {
    const records = useHarnessImages();
    const references = JSON.stringify(tasks.map(task => [task.rootPath, task.runs.map(run => [run.id, run.rootPath, run.images])]));
    useEffect(() => {
        for (const task of tasks) for (const run of task.runs) if (run.images.length) void hydrateHarnessImages(botRunScope(task, run), run.images).catch(error => toastError(String(error)));
    }, [references]);
    const images = tasks.flatMap(task => task.runs.flatMap(run => harnessConversationImages(botRunScope(task, run), run.images, records, true)));
    const ids = new Set(tasks.flatMap(task => task.runs.flatMap(run => run.images.flatMap(reference => reference.historyIds))));
    const pending = records.filter(record => ids.has(record.item.id) && (record.item.status !== 'completed' || !record.saved));
    return <div className="studio-bot-tool-images">{pending.map(record => <p className="studio-bot-detail" role="status" key={record.item.id}>{record.item.status !== 'failed' && <LoaderCircle size={12} className="studio-bot-spin" />}{harnessImagePhase(record)}{record.error && ` · ${record.error}`}</p>)}<StudioHarnessImageGallery images={[...new Map(images.map(image => [image.entry.id, image])).values()]} loaded layout="grid" thumbSize={180} /></div>;
}

export function StudioBotTools({ request, chat, bot, tasks, fallbackRoot, occluded, onOpen, onClose, onPickWorkspace }: {
    request: BotToolRequest; chat: BotConversation; bot: BotProfile; tasks: BotTask[]; fallbackRoot: string; occluded: boolean;
    onOpen: (resource: BotResource) => void; onClose: () => void; onPickWorkspace: () => void;
}) {
    const { isDark } = useStudioContentTheme();
    const rootPath = request.rootPath || chat.rootPath || bot.rootPath || fallbackRoot;
    const runs = tasks.flatMap(task => task.runs.map(run => ({ task, run }))).filter(({ run, task }) => sameLocalSkillRoot(run.rootPath || task.rootPath, rootPath));
    const active = runs.find(({ run }) => run.id === request.runId) || [...runs].reverse().find(({ run }) => request.kind === 'browser' && run.steps.some(step => step.tool === 'browser')) || runs.at(-1);
    const scope = active ? botRunScope(active.task, active.run) : conversationScopeKey('studio-home', rootPath, `bot-chat:${chat.id}`);
    const messages = useMemo<StudioHomeLocalSkillMessage[]>(() => tasks.flatMap(task => [
        { id: task.id, role: 'user' as const, content: task.prompt, files: task.files, timestamp: task.createdAt },
        ...task.runs.map(run => ({ id: run.id, role: 'assistant' as const, content: run.content, timestamp: run.startedAt, localSkillEdits: run.edits, toolSteps: run.steps, imageGenerations: run.images })),
    ]), [tasks]);
    const attachment = request.kind === 'attachment' && request.file;
    return <div className="studio-bot-tools" onKeyDown={event => {
        if (event.key === 'Escape' && !event.defaultPrevented && event.currentTarget.contains(event.target as Node) && !document.querySelector('dialog[open]')) { event.stopPropagation(); onClose(); }
    }}>
        <StudioHomeToolsPane tool={request.kind === 'attachment' ? 'files' : request.kind} rootPath={rootPath} threadId={active?.run.id || `bot-chat:${chat.id}`} messages={messages} isDark={isDark}
            initialUrl={request.url || ''} browserScope={scope} browserRequestId={request.token} browserOccluded={occluded}
            filesRequest={{ relPath: request.path || '.', token: request.token }}
            filesPane={attachment ? <StudioDocumentPreview key={request.token} file={attachment} onClose={() => onOpen({ kind: 'files', rootPath })} /> : undefined}
            imagesPane={<BotImages tasks={tasks} />}
            onOpen={kind => onOpen({ kind, rootPath, runId: active?.run.id })} onClose={onClose} onPickWorkspace={onPickWorkspace}
            onPreview={url => onOpen({ kind: 'browser', url, rootPath, runId: active?.run.id })} />
    </div>;
}
