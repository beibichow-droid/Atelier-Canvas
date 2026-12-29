import { afterEach, describe, expect, it } from 'vitest';
import {
    MODEL_ROUTE_FOOTER_MODE_OPTIONS,
    getModelRouteFooterMode,
    hydrateModelRouteFooterModeFromStorage,
    parseModelRouteFooterMode,
    setModelRouteFooterMode,
} from '../modelRouteFooterMode';

describe('modelRouteFooterMode', () => {
    const initial = getModelRouteFooterMode();

    afterEach(() => {
        setModelRouteFooterMode(initial);
    });

    it('defaults to in-model and parses toolbar explicitly', () => {
        expect(parseModelRouteFooterMode(null)).toBe('in-model');
        expect(parseModelRouteFooterMode('')).toBe('in-model');
        expect(parseModelRouteFooterMode('unknown')).toBe('in-model');
        expect(parseModelRouteFooterMode('in-model')).toBe('in-model');
        expect(parseModelRouteFooterMode('toolbar')).toBe('toolbar');
    });

    it('exposes in-model and toolbar options', () => {
        expect(MODEL_ROUTE_FOOTER_MODE_OPTIONS.map((o) => o.id)).toEqual(['in-model', 'toolbar']);
    });

    it('updates and hydrates mode cleanly', () => {
        setModelRouteFooterMode('toolbar');
        expect(getModelRouteFooterMode()).toBe('toolbar');
        setModelRouteFooterMode('in-model');
        expect(getModelRouteFooterMode()).toBe('in-model');
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem('qiaodoumayi_model_route_footer_mode', 'toolbar');
            expect(hydrateModelRouteFooterModeFromStorage()).toBe('toolbar');
            expect(getModelRouteFooterMode()).toBe('toolbar');
        }
    });
});
