import type { Drawing } from './drawing';

// Editable values are shared by the schema-driven controls; __ fields hold session data.
export type PatternState = Record<string, any>;
export type Point = { x: number; y: number };
export interface PatternField {
    key?: string;
    type: 'range' | 'number' | 'color' | 'select' | 'switch' | 'text' | 'textarea' | 'button' | 'image' | 'note' | 'divider';
    label?: string; min?: number; max?: number; step?: number; unit?: string;
    options?: [string | number, string][]; action?: string; text?: string; hint?: string;
    placeholder?: string; rows?: number; _oneBased?: boolean;
    visible?: (state: PatternState) => boolean;
}
export interface PatternEnvironment {
    width: number; height: number; cx: number; cy: number; mode: string;
    pointer: Point | null; rand: (key?: string) => number;
}
export interface PatternGenerator {
    meta: { id: string; label: string; designSize: { width: number; height: number }; background?: string | null };
    groups: { title: string; fields: PatternField[] }[];
    defaults(): PatternState;
    init?(state: PatternState): void;
    render(surface: Drawing, state: PatternState, environment: PatternEnvironment): void;
    recompute?(state: PatternState, key: string): boolean;
    readField?(state: PatternState, key: string): unknown;
    changeField?(state: PatternState, key: string, value: unknown): void;
    onClick?(state: PatternState, environment: PatternEnvironment, point: Point): boolean;
    onDrag?(state: PatternState, environment: PatternEnvironment, point: Point): boolean;
    onDragEnd?(state: PatternState): void;
    onAction?(state: PatternState, action: string): void;
    randomize?(state: PatternState): void;
    modes?: [string, string][];
    defaultMode?: string;
}
export type PatternSurface = Drawing;
