import React from 'react';
import {
    Image as ImageIcon,
    Palette,
    Video,
    Eye,
    Music,
    AudioLines,
    Text,
    Scissors,
    LayoutGrid,
    Table,
    Pencil,
    Bot,
    Cloud,
    Workflow,
    GitCompare,
    Grid3X3,
    Globe,
    Sparkles,
    Maximize,
    Save,
    Orbit,
    Box,
    Boxes,
    Upload,
    Clapperboard,
} from 'lucide-react';
import { resolveInputImageHeaderKind } from './nodeTitleLabels';

/**
 * 节点标题左侧图标：与画布插入菜单 `CanvasContextMenu` 中 `NODE_TYPES` 的 icon 字段一致（不按模型变 logo）。
 * 图片输入节点按空态/图片/视频/音频切换图标。
 */
export function canvasNodeMenuTypeIcon(
    node: { type: string; content?: string; settings?: Record<string, unknown> },
    _isDark: boolean
): React.ReactNode {
    const cls = '';
    const s = 12;
    const sw = 1.75;
    let inner: React.ReactNode = null;
    switch (node.type) {
        case 'input-image': {
            const kind = resolveInputImageHeaderKind(node);
            if (kind === 'video') {
                // 与节点空态占位一致：摄像机图标（非胶片）
                inner = <Video size={s} strokeWidth={sw} className={cls} />;
            } else if (kind === 'audio') {
                inner = <Music size={s} strokeWidth={sw} className={cls} />;
            } else if (kind === 'image') {
                inner = <ImageIcon size={s} strokeWidth={sw} className={cls} />;
            } else {
                inner = <Upload size={s} strokeWidth={sw} className={cls} />;
            }
            break;
        }
        case 'text-node':
            // 素材连入后仍保持默认文字图标，不切换为眼睛
            inner = <Text size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'video-input':
            inner = <Video size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'video-analyze':
            inner = <Scissors size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'shot-breakdown':
            inner = <Clapperboard size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'script-parse':
            inner = <Text size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'video-timeline':
        case 'inpaint-crop':
        case 'inpaint-stitch':
            inner = <Scissors size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'storyboard-node':
        case 'storyboard-chart-node':
            inner = <LayoutGrid size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'table-editor-node':
            inner = <Table size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'doodle-canvas':
            inner = <Pencil size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'previs-stage':
            inner = <Clapperboard size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'director-3d':
            inner = <Orbit size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'gen-3d':
        case 'three-d-studio':
            inner = <Box size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'world-3d':
            inner = <Boxes size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'gen-image':
            inner = <Palette size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'gen-video':
        case 'motion-control':
        case 'video-relight':
            // 与视频空态占位一致：摄像机图标
            inner = <Video size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'gen-music':
        case 'gen-speech':
            inner = <AudioLines size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'custom-agent':
            inner = <Bot size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'rh-app':
            inner = <Cloud size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'rh-comfy':
            inner = <Workflow size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'image-compare':
            inner = <GitCompare size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'image-tile':
            inner = <Grid3X3 size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'global-perspective':
            inner = <Globe size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'image-upscale':
            inner = <Maximize size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'image-wash':
        case 'jimeng-super-resolution':
            inner = <Sparkles size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'topaz-upscale':
            inner =
                (node.settings as { superResMode?: string } | undefined)?.superResMode === 'video' ? (
                    <Video size={s} strokeWidth={sw} className={cls} />
                ) : (
                    <ImageIcon size={s} strokeWidth={sw} className={cls} />
                );
            break;
        case 'fal-rembg':
            inner = <ImageIcon size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'virtual-try-on':
            inner = <ImageIcon size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'preview':
            inner = <Eye size={s} strokeWidth={sw} className={cls} />;
            break;
        case 'local-save':
            inner = <Save size={s} strokeWidth={sw} className={cls} />;
            break;
        default:
            return null;
    }
    return <span className="inline-flex shrink-0 items-center" aria-hidden>{inner}</span>;
}
