export type Box1000 = [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0..1000

export interface DetectedSegment {
    id: string;
    label: string;
    box: Box1000;
    priority: number;
    manual?: boolean;
}

export type SegmentEditOp =
    | { id: string; kind: 'prompt'; segment: DetectedSegment; prompt: string; refImageUrl?: string }
    | { id: string; kind: 'color'; segment: DetectedSegment; hex: string }
    | { id: string; kind: 'remove'; segment: DetectedSegment }
    | { id: string; kind: 'move'; segment: DetectedSegment; targetBox: Box1000; rotationDeg: number };

export interface SmartEditHistoryEntry {
    id: string;
    url: string;
    width: number;
    height: number;
    label: string;
    isExtract?: boolean;
    createdAt: number;
    segments?: DetectedSegment[];
}

export type SmartEditPopoverTab = 'edit' | 'extract' | 'color';

export type SmartEditToolMode = 'select' | 'marquee';

export const MAX_PENDING_EDITS = 5;

export const COLOR_SWATCH_PRESETS = [
    '#EF4444', '#F97316', '#FACC15', '#10B981',
    '#06B6D4', '#3B82F6', '#8B5CF6', '#EC4899',
    '#FFFFFF', '#18181B', '#A16207', '#FDE68A',
];

export const SMART_EDIT_VISION_MODEL_KEY = 'smart_object_edit_vision_model_v1';
export const SMART_EDIT_IMAGE_MODEL_KEY = 'smart_object_edit_image_model_v1';
export const SMART_EDIT_FLOW_RES_KEY = 'smart_object_edit_flow_res_v1';
export const SMART_EDIT_FLOW_THINKING_KEY = 'smart_object_edit_flow_thinking_v1';
