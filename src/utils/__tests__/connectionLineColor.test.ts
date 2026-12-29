import { describe, expect, it } from 'vitest';
import {
    CONNECTION_LINE_COLOR_DEFAULT_DARK,
    CONNECTION_LINE_COLOR_DEFAULT_LIGHT,
    connectionLineStrokeColor,
    normalizeConnectionLineColor,
    resolveConnectionLineColor,
} from '../connectionLineColor';

describe('connectionLineColor', () => {
    it('normalizes 6-digit hex and rejects other values', () => {
        expect(normalizeConnectionLineColor('#3B82F6')).toBe('#3b82f6');
        expect(normalizeConnectionLineColor('  #ffffff  ')).toBe('#ffffff');
        expect(normalizeConnectionLineColor('#fff')).toBeNull();
        expect(normalizeConnectionLineColor('#ffffff60')).toBeNull();
        expect(normalizeConnectionLineColor('white')).toBeNull();
    });

    it('falls back to theme defaults', () => {
        expect(resolveConnectionLineColor(true)).toBe(CONNECTION_LINE_COLOR_DEFAULT_DARK);
        expect(resolveConnectionLineColor(false, 'nope')).toBe(CONNECTION_LINE_COLOR_DEFAULT_LIGHT);
        expect(resolveConnectionLineColor(true, '#3B82F6')).toBe('#3b82f6');
    });

    it('derives idle / active / selected from one base color', () => {
        expect(connectionLineStrokeColor(true, 'idle')).toBe('#ffffff90');
        expect(connectionLineStrokeColor(true, 'active')).toBe('#ffffff90');
        expect(connectionLineStrokeColor(true, 'selected')).toBe('#ffffff');
        expect(connectionLineStrokeColor(false, 'idle')).toBe('#18181b90');
        expect(connectionLineStrokeColor(false, 'active')).toBe('#18181b90');
        expect(connectionLineStrokeColor(false, 'selected')).toBe('#18181b');
        expect(connectionLineStrokeColor(true, 'idle', '#3b82f6')).toBe('#3b82f690');
        expect(connectionLineStrokeColor(true, 'active', '#3b82f6')).toBe('#3b82f690');
        expect(connectionLineStrokeColor(true, 'selected', '#3b82f6')).toBe('#3b82f6');
    });
});
