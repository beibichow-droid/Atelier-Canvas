import { memo, useEffect, useState } from 'react';
import { loadFusionMemberUrl, peekFusionMemberUrl } from '../../../services/imageFusionBoard';

/** content 可能是 local-asset / content_ref / OSS 地址；同一 content 的显示地址全局复用，重挂载不闪。 */
export const LayerPicture = memo(function LayerPicture({ content, name }: { content: string; name: string }) {
    const [src, setSrc] = useState(() => peekFusionMemberUrl(content) || '');
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const ready = peekFusionMemberUrl(content);
        if (ready) { setSrc(ready); return; }
        let live = true;
        setFailed(false);
        void loadFusionMemberUrl(content).then(url => { if (live) setSrc(url); }).catch(() => { if (live) setFailed(true); });
        return () => { live = false; };
    }, [content]);
    if (src) return <img src={src} alt={name} draggable={false} decoding="sync" />;
    return <span className="fusion-image-loading" role="status">{failed ? '图片读取失败' : '加载中'}</span>;
});
