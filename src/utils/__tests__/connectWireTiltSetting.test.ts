import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeConnectWireTiltDom } from '../connectWireTargetHover';

describe('connect wire tilt setting', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('blocks repeated direct writes while disabled, clears old tilt, and permits explicit opt-in', () => {
        const attributes = new Map([['data-connect-tilt-enabled', 'false']]);
        const host = {
            isConnected: false,
            style: { transform: 'rotateX(8deg)', transformStyle: 'preserve-3d' },
            getAttribute: (key: string) => attributes.get(key) ?? null,
            setAttribute: (key: string, value: string) => attributes.set(key, value),
            removeAttribute: (key: string) => attributes.delete(key),
        };
        vi.stubGlobal('document', { querySelector: () => host });
        for (let i = 0; i < 3; i++) writeConnectWireTiltDom('tilt-fixture', i, 8);
        expect(host.style.transform).toBe('');
        expect(host.style.transformStyle).toBe('');
        expect(attributes.has('data-connect-tilt')).toBe(false);
        attributes.set('data-connect-tilt-enabled', 'true');
        writeConnectWireTiltDom('tilt-fixture', 4, 8);
        expect(host.style.transform).toContain('rotateX(4deg) rotateY(8deg)');
        attributes.set('data-connect-tilt-enabled', 'false');
        writeConnectWireTiltDom('tilt-fixture', 4, 8);
        expect(host.style.transform).toBe('');
        attributes.delete('data-connect-tilt-enabled');
        writeConnectWireTiltDom('tilt-fixture', 4, 8);
        expect(host.style.transform).toBe('');
    });
});
