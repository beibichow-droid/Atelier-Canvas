import { Eraser, Focus, Expand, ScanLine, Sparkles, WandSparkles, Orbit } from 'lucide-react';
import { STUDIO_IMAGE_TOOLS, type StudioImageTool } from './studioImageTools';
import './studioGenerationImageTools.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const icons = { upscale: ScanLine, smart: WandSparkles, region: Focus, expand: Expand, eraser: Eraser, angle: Orbit, repair: Sparkles };
export function StudioGenerationImageToolbar({ disabled, onOpen }: { disabled: boolean; onOpen: (tool: StudioImageTool) => void }) {
    useUiLanguage();
    return <div className="sg-image-tool-bar" role="toolbar" aria-label={tUi("图片编辑工具")} onDoubleClick={event => event.stopPropagation()}>
        {STUDIO_IMAGE_TOOLS.map(tool => { const Icon = icons[tool.id]; return <button key={tool.id} type="button"
            aria-label={tUi(tool.label)} title={tUi(tool.label)} disabled={disabled} onClick={event => { event.stopPropagation(); onOpen(tool.id); }}><Icon size={15} /></button>; })}
    </div>;
}
