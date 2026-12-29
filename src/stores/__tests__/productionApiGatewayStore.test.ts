import { beforeEach, describe, expect, it } from 'vitest';
import {
    beginProductionApiCommand,
    getProductionApiGatewayState,
    normalizeProductionApiBindings,
    normalizeProductionApiExternalInputs,
    normalizeProductionCallbackUrl,
    normalizeProductionApiGatewayState,
    resetProductionApiGatewayForTests,
    setProductionApiGatewayEnabled,
    setProductionApiGatewayAccess,
    subscribeProductionApiGateway,
    simulateProductionApiGatewayReloadForTests,
    toggleProductionApiScope,
    updateProductionApiRequest,
} from '../productionApiGatewayStore';

class MemoryStorage implements Storage {
    private readonly values = new Map<string, string>();
    get length(): number { return this.values.size; }
    clear(): void { this.values.clear(); }
    getItem(key: string): string | null { return this.values.get(key) ?? null; }
    key(index: number): string | null { return [...this.values.keys()][index] ?? null; }
    removeItem(key: string): void { this.values.delete(key); }
    setItem(key: string, value: string): void { this.values.set(key, value); }
}

describe('productionApiGatewayStore', () => {
    beforeEach(() => {
        Object.defineProperty(globalThis, 'localStorage', {
            value: new MemoryStorage(),
            configurable: true,
        });
        resetProductionApiGatewayForTests();
    });

    it('updates connector access atomically and preserves request history', () => {
        beginProductionApiCommand({ commandId: 'existing', idempotencyKey: 'existing', action: 'start_recipe', recipeId: 'recipe' });
        const snapshots: unknown[] = [];
        const stop = subscribeProductionApiGateway(() => snapshots.push(getProductionApiGatewayState().settings));
        setProductionApiGatewayAccess(true, ['read', 'run', 'control']);
        stop();
        expect(snapshots).toEqual([{ enabled: true, scopes: ['read', 'run', 'control'] }]);
        expect(getProductionApiGatewayState().requests[0].commandId).toBe('existing');
        simulateProductionApiGatewayReloadForTests();
        expect(getProductionApiGatewayState().settings.scopes).toEqual(['read', 'run', 'control']);
    });

    it('keeps only explicit API scopes and safe slot bindings', () => {
        const normalized = normalizeProductionApiGatewayState({
            settings: { enabled: true, scopes: ['run', 'root', 'control', 'run'] },
            requests: [],
        });
        expect(normalized.settings).toEqual({ enabled: true, scopes: ['run', 'control'] });
        expect(normalizeProductionApiBindings({ image: 'node-1', empty: '', nested: { id: 'x' } })).toEqual({
            image: 'node-1',
        });
        expect(normalizeProductionApiExternalInputs([
            { slotId: 'poster', kind: 'image', url: 'https://example.com/a.png#preview', source: 'browser' },
            { slotId: 'copy', text: '活动文案', source: 'api' },
            { slotId: 'bad', url: 'file:///secret.png' },
            { slotId: 'ambiguous', url: 'https://example.com/a.png', filePath: 'D:/a.png' },
        ])).toEqual([
            { slotId: 'poster', kind: 'image', url: 'https://example.com/a.png', source: 'browser' },
            { slotId: 'copy', text: '活动文案', source: 'api' },
        ]);
        expect(normalizeProductionCallbackUrl('https://example.com/hook#section')).toBe('https://example.com/hook');
        expect(normalizeProductionCallbackUrl('file:///tmp/result.json')).toBeUndefined();
    });

    it('persists gateway settings without storing a second token', () => {
        setProductionApiGatewayEnabled(true);
        toggleProductionApiScope('control');
        simulateProductionApiGatewayReloadForTests();
        expect(getProductionApiGatewayState().settings).toEqual({
            enabled: true,
            scopes: ['read', 'run', 'control'],
        });
        expect(JSON.stringify(getProductionApiGatewayState())).not.toContain('Bearer');
    });

    it('does not execute the same action and idempotency key again after reload', () => {
        const first = beginProductionApiCommand({
            commandId: 'command-1',
            idempotencyKey: 'asset-batch-001',
            action: 'start_recipe',
            recipeId: 'recipe-1',
            receivedAt: 10,
        });
        expect(first.duplicate).toBeUndefined();
        updateProductionApiRequest('command-1', { status: 'succeeded', resultRunId: 'run-1' });

        simulateProductionApiGatewayReloadForTests();
        const second = beginProductionApiCommand({
            commandId: 'command-2',
            idempotencyKey: 'asset-batch-001',
            action: 'start_recipe',
            recipeId: 'recipe-1',
            receivedAt: 20,
        });
        expect(second.duplicate).toMatchObject({ commandId: 'command-1', resultRunId: 'run-1' });
        expect(second.record).toMatchObject({
            commandId: 'command-2',
            status: 'duplicate',
            duplicateOf: 'command-1',
            resultRunId: 'run-1',
        });
    });

    it('keeps identical idempotency keys independent across actions', () => {
        beginProductionApiCommand({
            commandId: 'command-start',
            idempotencyKey: 'same-key',
            action: 'start_recipe',
            recipeId: 'recipe-1',
        });
        const control = beginProductionApiCommand({
            commandId: 'command-pause',
            idempotencyKey: 'same-key',
            action: 'pause_run',
            runId: 'run-1',
        });
        expect(control.duplicate).toBeUndefined();
        expect(getProductionApiGatewayState().requests).toHaveLength(2);
    });

    it('marks an uncertain in-flight request as interrupted after restart', () => {
        beginProductionApiCommand({
            commandId: 'command-running',
            idempotencyKey: 'running-key',
            action: 'start_recipe',
            recipeId: 'recipe-1',
        });
        updateProductionApiRequest('command-running', { status: 'running' });
        simulateProductionApiGatewayReloadForTests();
        expect(getProductionApiGatewayState().requests[0]).toMatchObject({
            commandId: 'command-running',
            status: 'failed',
        });
        expect(getProductionApiGatewayState().requests[0].error).toContain('应用重启前');
    });

    it('persists per-run webhook delivery state and resets an interrupted delivery', () => {
        beginProductionApiCommand({
            commandId: 'command-webhook',
            idempotencyKey: 'webhook-key',
            action: 'start_recipe',
            recipeId: 'recipe-1',
            callbackUrl: 'https://example.com/hook',
        });
        updateProductionApiRequest('command-webhook', {
            status: 'succeeded',
            resultRunId: 'run-1',
            webhookStatus: 'delivering',
            webhookAttempts: 1,
            webhookLastAttemptAt: 30,
            webhookPayload: { deliveryId: 'command-webhook:completed', run: { id: 'run-1' } },
        });
        simulateProductionApiGatewayReloadForTests();
        expect(getProductionApiGatewayState().requests[0]).toMatchObject({
            commandId: 'command-webhook',
            callbackUrl: 'https://example.com/hook',
            webhookStatus: 'pending',
            webhookAttempts: 1,
            webhookLastAttemptAt: 30,
            webhookPayload: { deliveryId: 'command-webhook:completed', run: { id: 'run-1' } },
        });
    });
});
