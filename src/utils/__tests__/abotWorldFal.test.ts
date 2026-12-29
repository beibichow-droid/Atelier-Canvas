import { describe, expect, it } from 'vitest';
import { listThreeDPickerModels } from '../../features/threeD/threeDModel';
import {
    ABOT_WORLD_FAL_MODEL_ID,
    abotWorldSetupIsEmpty,
    buildAbotCommandMessage,
    buildAbotPromptMessage,
    buildAbotWorldSetupMessage,
    isPublicAbotImageUrl,
    normalizeAbotCommands,
} from '../abotWorldFal';

describe('abot world protocol', () => {
    it('keeps held movement and drops opposite directions', () => {
        expect(normalizeAbotCommands(['forward', 'backward', 'left'], ['forward'])).toEqual({
            active: ['forward', 'left'],
            activated: ['forward'],
        });
        expect(buildAbotCommandMessage(['look_up', 'look_down'], [])).toEqual({
            type: 'commands',
            active: ['look_down'],
            activated: [],
        });
    });

    it('builds optional world setup and rejects an empty prompt update', () => {
        expect(buildAbotWorldSetupMessage('configure', {
            prompt: '  snow village ',
            imageUrl: 'https://example.com/start.png',
            preset: 'alpine',
        })).toEqual({
            type: 'configure',
            prompt: 'snow village',
            image_url: 'https://example.com/start.png',
            preset: 'alpine',
        });
        expect(abotWorldSetupIsEmpty(buildAbotWorldSetupMessage('configure', {}))).toBe(true);
        expect(buildAbotPromptMessage('   ')).toBeNull();
        expect(buildAbotPromptMessage('a path')).toEqual({ type: 'prompt', prompt: 'a path' });
        expect(isPublicAbotImageUrl('http://127.0.0.1/a.png')).toBe(false);
        expect(isPublicAbotImageUrl('https://example.com/a.png')).toBe(true);
    });

    it('does not appear in the 3D asset model picker', () => {
        expect(listThreeDPickerModels({
            apiConfigs: [{ id: ABOT_WORLD_FAL_MODEL_ID, type: '3D', provider: 'Abot World - Fal' }],
        }).map((item) => item.id)).not.toContain(ABOT_WORLD_FAL_MODEL_ID);
    });
});
