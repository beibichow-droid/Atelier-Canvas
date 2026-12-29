import type { CanvasNode, ChatSession, HistoryItem } from '../types';
import type { ProductionRecipe } from '../utils/productionRecipe';
import type { ProjectMemoryEvidence } from '../stores/projectMemoryStore';
import { createCanvasNodeIndex } from './nodeServices/canvasNodeIndex';

type Sources = {
    currentProjectId: string | null;
    history: HistoryItem[];
    nodes: CanvasNode[];
    productionRecipes: ProductionRecipe[];
    projectMemorySourceSession?: ChatSession;
};

/** Read-only evidence selection; memory persistence remains in the existing store. */
export function collectProjectMemoryEvidence({ currentProjectId, history, nodes, productionRecipes, projectMemorySourceSession }: Sources): ProjectMemoryEvidence[] {
        const result: ProjectMemoryEvidence[] = [];
        const seen = new Set<string>();
        const add = (evidence: ProjectMemoryEvidence) => {
            // 一条用户消息可携带多张参考图；chat 必须保留附件级身份，不能只按消息去重。
            const key = evidence.type === 'chat'
                ? `${evidence.type}:${evidence.sourceId}:${evidence.id}`
                : `${evidence.type}:${evidence.sourceId}`;
            if (seen.has(key)) return;
            seen.add(key);
            result.push(evidence);
        };
        const nodeThumb = (nodeId?: string): string | undefined => {
            if (!nodeId) return undefined;
            const node = createCanvasNodeIndex(nodes).firstById.get(String(nodeId));
            if (!node) return undefined;
            const extra = node as unknown as Record<string, unknown>;
            const settings = (node.settings || {}) as Record<string, unknown>;
            const candidates = [
                settings._ossThumbnailUrl,
                node.thumbnailUrl,
                extra.selectedPreviewImage,
                settings._ossRemoteUrl,
                extra.imageUrl,
                extra.previewUrl,
            ];
            return candidates.find((value): value is string => (
                typeof value === 'string'
                && /^(?:https?:|file:|asset:)/i.test(value)
                && !value.startsWith('data:')
                && !value.startsWith('blob:')
            ));
        };

        const session = projectMemorySourceSession;
        const run = session?.agentProductionRun;
        if (run) {
            const artifact = [...run.artifacts].reverse().find((item) => item.status === 'ready')
                ?? run.artifacts[run.artifacts.length - 1];
            add({
                id: `evidence-run-${run.id}`,
                type: 'production_run',
                sourceId: run.id,
                label: run.name || run.goal || '生产任务',
                thumbnailUrl: nodeThumb(artifact?.nodeId),
            });
        }

        const recentVisualMessages = (session?.messages ?? [])
            .filter((message) => message.files?.some((file) => file.isImage))
            .slice(-3)
            .reverse();
        for (const message of recentVisualMessages) {
            const images = (message.files ?? []).filter((file) => file.isImage);
            images.forEach((image, imageIndex) => {
                const referenceIndex = imageIndex + 1;
                const name = image.name?.replace(/\.[^.]+$/, '') || message.content.slice(0, 32) || '对话参考';
                add({
                    id: `evidence-chat-${message.id}-${referenceIndex}`,
                    type: 'chat',
                    sourceId: message.id,
                    sessionId: session?.id,
                    label: name,
                    assetId: image._assetId,
                    thumbnailUrl: [image.preview, image._ossRemoteUrl, image.url].find((value): value is string => (
                        typeof value === 'string' && /^(?:https?:|file:|asset:)/i.test(value)
                    )),
                });
            });
        }

        const relevantNodeIds = new Set<string>([
            ...(session?.agentCreativeProject?.styleBible.referenceNodeIds ?? []),
            ...(run?.artifacts.map((artifact) => artifact.nodeId) ?? []),
        ].map(String));
        for (const item of (relevantNodeIds.size ? history : []).filter((candidate) => (
            candidate.status === 'completed' && candidate.sourceNodeId && relevantNodeIds.has(String(candidate.sourceNodeId))
        )).slice(0, 4)) {
            const mjIndex = Math.max(0, item.selectedMjImageIndex ?? 0);
            add({
                id: `evidence-history-${item.id}`,
                type: 'history',
                sourceId: String(item.id),
                // 历史产物不是 @N 输入参考，避免把含“@3”的 prompt 错标到生成结果缩略图上。
                label: item.modelName ? `${item.modelName} · 历史产物` : '历史产物',
                thumbnailUrl: [item.thumbnailUrl, item.mjThumbnails?.[mjIndex], item.videoPosterUrl].find((value): value is string => (
                    typeof value === 'string' && /^(?:https?:|file:|asset:)/i.test(value)
                )),
            });
        }

        for (const recipe of productionRecipes.filter((item) => (
            (item.projectId ?? null) === (currentProjectId ?? null)
        )).slice(0, 3)) {
            add({
                id: `evidence-recipe-${recipe.id}`,
                type: 'recipe',
                sourceId: recipe.id,
                label: recipe.name,
            });
        }
        return result.slice(0, 12);
}

/** Evidence identity only changes when the values consumed by memory seeding change. */
export function reuseProjectMemoryEvidence(previous: ProjectMemoryEvidence[], next: ProjectMemoryEvidence[]): ProjectMemoryEvidence[] {
    return previous.length === next.length && next.every((item, index) => {
        const before = previous[index];
        return before.id === item.id && before.type === item.type && before.sourceId === item.sourceId &&
            before.sessionId === item.sessionId && before.label === item.label && before.thumbnailUrl === item.thumbnailUrl && before.assetId === item.assetId;
    }) ? previous : next;
}

export function selectProjectMemorySourceSession(chatSessions: ChatSession[], currentChatId: string | null, currentProjectId: string | null): ChatSession | undefined {
        const current = chatSessions.find((session) => session.id === currentChatId);
        if (current?.agentCreativeProject || current?.agentContextLog || current?.agentProductionRun) return current;
        for (let index = chatSessions.length - 1; index >= 0; index -= 1) {
            const session = chatSessions[index];
            if (
                session.mode === 'agent' &&
                (session.projectId ?? null) === (currentProjectId ?? null) &&
                (session.agentCreativeProject || session.agentContextLog || session.agentProductionRun)
            ) return session;
        }
        return undefined;
}
