export type NodeGroupId = 'core' | 'storyboard' | 'legacy' | 'media' | 'tools';

const CORE = new Set(['input-image', 'text-node', 'preview', 'gen-image', 'gen-video']);
const STORYBOARD = new Set(['storyboard-node', 'storyboard-chart-node', 'video-analyze', 'shot-breakdown', 'script-parse', 'video-input', 'video-timeline']);
const LEGACY = new Set([
    'novel-input',
    'extract-characters-scenes',
    'character-description',
    'scene-description',
    'generate-character-image',
    'generate-scene-image',
    'generate-character-video',
    'generate-scene-video',
    'create-character',
    'create-scene',
]);
const MEDIA = new Set([
    'image-compare',
    'image-tile',
    'inpaint-crop',
    'inpaint-stitch',
    'local-save',
    'global-perspective',
    'jimeng-super-resolution',
    'topaz-upscale',
    'image-wash',
    'image-upscale',
    'fal-rembg',
    'virtual-try-on',
]);
const TOOLS = new Set([
    'motion-control',
    'video-relight',
    'camera-movement',
    'professional-camera',
    'gen-music',
    'gen-speech',
    'custom-agent',
    'canvas-node',
    'rh-app',
    'rh-comfy',
    'table-editor-node',
    'doodle-canvas',
    'director-3d',
    'previs-stage',
    'gen-3d',
    'world-3d',
    'three-d-studio',
]);

export function resolveNodeGroupId(nodeType: string): NodeGroupId | null {
    if (CORE.has(nodeType)) return 'core';
    if (STORYBOARD.has(nodeType)) return 'storyboard';
    if (LEGACY.has(nodeType)) return 'legacy';
    if (MEDIA.has(nodeType)) return 'media';
    if (TOOLS.has(nodeType)) return 'tools';
    return null;
}
