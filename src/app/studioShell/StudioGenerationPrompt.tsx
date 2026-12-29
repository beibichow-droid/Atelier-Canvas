import { useEffect, useMemo, useState, type RefObject } from 'react';
import type { CanvasNode } from '../../types';
import { PromptInputWithTags } from '../../components/nodes/genImageVideo/PromptInputWithTags';
import { getCompactGenResultEntries, isSafeMediaElementSrc } from '../../utils/compactGenVersions';
import { resolveLocalCachedDisplayUrlLease } from '../../utils/historyLocalAssetResolve';
import { studioReferenceKind, type StudioGenerationDraft } from './studioGeneration';
import { StudioPromptReferencePreview } from './StudioPromptReferencePreview';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** Use the canvas editor's reference tokens and pills inside the independent workspace. */
export function StudioGenerationPrompt({ draft, nodes, editorRef, onChange, onSubmit, isDark }: {
    draft: StudioGenerationDraft;
    nodes: CanvasNode[];
    editorRef: RefObject<HTMLDivElement>;
    onChange: (prompt: string) => void;
    onSubmit: () => void;
    isDark: boolean;
}) {
    useUiLanguage();
    const sources = useMemo(() => draft.references.flatMap(ref => {
        const node = nodes.find(item => item.id === ref.nodeId);
        if (!node) return [];
        const entry = getCompactGenResultEntries(node)[0];
        const mediaType = studioReferenceKind(node);
        const thumb = mediaType === 'video' ? entry?.videoPosterUrl : mediaType === 'image' ? entry?.thumbnailUrl || entry?.content : '';
        return [{ position1Based: ref.label, mediaType, nodeName: node.nodeName || `${mediaType === 'image' ? '图片' : mediaType === 'video' ? '视频' : '音频'}${ref.label}`,
            thumbSrc: thumb && isSafeMediaElementSrc(thumb) ? thumb : '', assetId: entry?.assetId }];
    }), [draft.references, nodes]);
    const [localThumbs, setLocalThumbs] = useState<Record<string, string>>({});
    useEffect(() => {
        let active = true;
        const releases: Array<() => void> = [];
        const ids = [...new Set(sources.filter(item => item.mediaType === 'image').map(item => item.assetId).filter((id): id is string => !!id))];
        void Promise.all(ids.map(async id => {
            const lease = await resolveLocalCachedDisplayUrlLease(id, { allowOriginalAsDisplay: true }).catch(() => null);
            if (!lease) return [id, ''] as const;
            if (!active) { lease.release(); return [id, ''] as const; }
            releases.push(lease.release);
            return [id, lease.displayUrl] as const;
        })).then(entries => { if (active) setLocalThumbs(Object.fromEntries(entries)); });
        return () => { active = false; releases.forEach(release => release()); };
    }, [sources]);
    const references = useMemo(() => sources.map(({ assetId, ...item }) => ({ ...item, displayLabel: item.nodeName, thumbSrc: assetId && localThumbs[assetId] || item.thumbSrc })), [sources, localThumbs]);
    return <div className="sg-rich-prompt" onKeyDownCapture={event => { if (event.nativeEvent.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) event.stopPropagation(); }}>
        <PromptInputWithTags nodeId="studio-generation-prompt" nodeType={`gen-${draft.kind}`} value={draft.prompt} onChange={onChange}
            placeholder={draft.kind === 'music' ? (draft.lyricMode === 'custom' ? tUi("输入歌词。未填标题时会用第一行作为标题…") : draft.lyricMode === 'instrumental' ? tUi("描述纯音乐，例如轻快的夏日城市流行乐…") : tUi("描述风格、情绪和乐器，例如温暖的钢琴与轻柔弦乐…")) : draft.kind === '3d' ? tUi("描述要生成的物体，或添加一张参考图…") : draft.kind === 'image' ? tUi("描述画面，输入 @ 引用图片，或直接拖入参考素材…") : tUi("描述镜头与动作，输入 @ 引用参考素材…")}
            isDark={isDark} editorRef={editorRef} editorLabel={tUi('创作提示词')} atMentionVariant="studio" atMentionPreferAbove promptReferenceItems={references}
            compactFloatingPromptPanel expandControlOnReferenceStrip onCmdEnterSubmit={onSubmit} />
        <StudioPromptReferencePreview editorRef={editorRef} references={references} />
    </div>;
}
