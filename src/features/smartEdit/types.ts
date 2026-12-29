export const SMART_EDIT_COLORS = [
    '#e51739',
    '#ffc944',
    '#66d675',
    '#3eadff',
    '#111111',
    '#ffffff',
] as const;

export const SMART_EDIT_MARKER_CHROME = '#009EFA';
export const SMART_EDIT_DEFAULT_COLOR = SMART_EDIT_COLORS[0];
export const SMART_EDIT_MAX_MARKERS = 6;

export type SmartEditTool = 'mark' | 'brush' | 'arrow' | 'text' | 'circle';

export type SmartEditPoint = {
    x: number;
    y: number;
};

type SmartEditElementBase = {
    id: string;
};

export type SmartEditMarker = SmartEditElementBase & {
    type: 'marker';
    mode: 'point' | 'bbox';
    markerIndex: number;
    x: number;
    y: number;
    width: number;
    height: number;
};

export type SmartEditBrush = SmartEditElementBase & {
    type: 'brush';
    color: string;
    width: number;
    points: SmartEditPoint[];
};

export type SmartEditArrow = SmartEditElementBase & {
    type: 'arrow';
    color: string;
    width: number;
    start: SmartEditPoint;
    end: SmartEditPoint;
};

export type SmartEditTextEl = SmartEditElementBase & {
    type: 'text';
    color: string;
    x: number;
    y: number;
    text: string;
    fontSize: number;
};

export type SmartEditCircle = SmartEditElementBase & {
    type: 'circle';
    color: string;
    width: number;
    x: number;
    y: number;
    w: number;
    h: number;
};

export type SmartEditElement =
    | SmartEditMarker
    | SmartEditBrush
    | SmartEditArrow
    | SmartEditTextEl
    | SmartEditCircle;

export type SmartEditSource = {
    nodeId: string;
    imageUrl: string;
    title: string;
    width: number;
    height: number;
};

export type SmartEditSession = {
    source: SmartEditSource;
};

/** 即梦式提示词：正文与标记 token 交错 */
export type SmartEditPromptSegment =
    | { type: 'text'; text: string }
    | { type: 'marker'; markerId: string };
