import { Sparkles } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import { fillPreviewPosition, type PhotoCraftFillPreview } from './fill';
import type { PhotoCraftSelection } from './persistence';

export function PhotoCraftFillProgress({ selection, preview, progress }: {
    selection: PhotoCraftSelection; preview: PhotoCraftFillPreview | null; progress: number | null;
}) {
    const v = selection.viewport, s = selection.screen;
    const left = Math.max(0, s.x - v.x), right = Math.min(v.width, s.x + s.width - v.x);
    const top = Math.max(0, s.y - v.y), bottom = Math.min(v.height, s.y + s.height - v.y);
    return <div className="pc-fill-progress" style={{ left: v.x, top: v.y, width: v.width, height: v.height }}>
        {preview && <img alt="" draggable={false} src={preview.url} style={fillPreviewPosition(selection, preview.crop)} />}
        <span role="status" style={{ left: Math.max(60, Math.min(v.width - 60, (left + right) / 2)), top: Math.max(16, Math.min(v.height - 16, (top + bottom) / 2)) }}>
            <Sparkles size={13} />{tUi('生成中')}{progress != null && <small>{progress}%</small>}
        </span>
    </div>;
}
