import { expect, it } from 'vitest';

it('shares a RunningHub key across all RH models and clears it everywhere', async () => {
    const { ApiConfigManager } = await import('../api.manager');
    const manager = new ApiConfigManager();
    const rh = () => manager.getConfigs().filter(config => config.id.startsWith('rh:'));
    expect(rh().length).toBeGreaterThan(1);
    manager.updateConfig(rh()[0].id, { key: 'rh-key', savedApiKeyId: 'saved-rh' });
    expect(rh().every(config => config.key === 'rh-key' && config.savedApiKeyId === 'saved-rh')).toBe(true);
    expect(manager.getConfigs().filter(config => !config.id.startsWith('rh:')).some(config => config.key === 'rh-key')).toBe(false);
    manager.updateConfig(rh()[1].id, { key: '', savedApiKeyId: undefined });
    expect(rh().every(config => config.key === '' && !config.savedApiKeyId)).toBe(true);
});
