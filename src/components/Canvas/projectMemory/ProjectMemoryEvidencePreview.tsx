import { useEffect, useState, type ReactEventHandler } from 'react';
import { FileText, ImageOff, MessageSquare } from 'lucide-react';
import type { ProjectMemoryEvidence } from '../../../stores/projectMemoryStore';
import { assetStore } from '../../../utils/assetStore';

export function ProjectMemoryEvidencePreview({ source, onLoad }: { source: ProjectMemoryEvidence; onLoad?: ReactEventHandler<HTMLImageElement> }) {
    const [local, setLocal] = useState('');
    const [failed, setFailed] = useState<string[]>([]);
    useEffect(() => {
        let disposed = false;
        let release: (() => void) | undefined;
        setLocal(''); setFailed([]);
        if (source.assetId) void (async () => {
            const lease = await assetStore.acquireAssetUrl(`${source.assetId}_thumbnail`) || await assetStore.acquireAssetUrl(source.assetId!);
            if (disposed) lease?.release();
            else { release = lease?.release; setLocal(lease?.url || ''); }
        })().catch(() => {});
        return () => { disposed = true; release?.(); };
    }, [source.assetId, source.thumbnailUrl]);
    const url = [local, source.thumbnailUrl].find(value => value && !failed.includes(value));
    if (url) return <img src={url} alt={source.label} draggable={false} loading="lazy" onLoad={onLoad} onError={() => setFailed(values => [...values, url])} />;
    if (source.assetId || source.thumbnailUrl) return <span title="图片暂不可用，仍可查看来源"><ImageOff size={18} /></span>;
    return <span title="文字来源">{['chat', 'bot_chat', 'harness_chat'].includes(source.type) ? <MessageSquare size={18} /> : <FileText size={18} />}</span>;
}
