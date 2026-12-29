import type { PatternField } from './types';

export const range = (key: string, label: string, min: number, max: number, step = 1, unit?: string): PatternField => ({ key, label, min, max, step, unit, type: 'range' });
export const color = (key: string, label: string): PatternField => ({ key, label, type: 'color' });
export const toggle = (key: string, label: string): PatternField => ({ key, label, type: 'switch' });
export const choice = (key: string, label: string, options: [string | number, string][]): PatternField => ({ key, label, options, type: 'select' });
export const button = (action: string, label: string): PatternField => ({ key: action, action, label, type: 'button' });
export const input = (key: string, label: string, type: 'text' | 'image' = 'text'): PatternField => ({ key, label, type });
export const seed = (max = 99999999): PatternField => ({ key: 'seed', label: '随机种子', type: 'number', min: 1, max, step: 1 });
export const group = (title: string, ...fields: PatternField[]) => ({ title, fields });
export const shapes: [string, string][] = [['circle', '圆形'], ['square', '方形'], ['diamond', '菱形'], ['triangle', '三角形'], ['hexagon', '六边形']];
