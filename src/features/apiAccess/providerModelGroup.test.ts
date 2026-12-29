import { expect, it } from 'vitest';
import { newApiGroupHeaders, pickNewApiModelGroup, readChannelGroups, readSupportedModelGroupsFromError, resolveProviderChatGroup, withNewApiModelGroup } from './providerModelGroup';

it('picks origin over default and copies group onto the chat body', () => {
    expect(pickNewApiModelGroup(['default', 'origin'])).toBe('origin');
    expect(pickNewApiModelGroup(['vip'])).toBe('vip');
    expect(withNewApiModelGroup({ model: 'jev-latest', stream: true }, 'origin')).toEqual({ model: 'jev-latest', stream: true, group: 'origin' });
    expect(newApiGroupHeaders('origin')).toEqual({ 'X-Group': 'origin' });
});

it('defaults SoonStudio chat to origin when the saved model has no channelGroups', () => {
    expect(resolveProviderChatGroup('https://api.soonstudio.ai', undefined)).toBe('origin');
    expect(resolveProviderChatGroup('https://api.soonstudio.ai', ['default'])).toBe('default');
    expect(resolveProviderChatGroup('https://ai.comfly.org', undefined)).toBeUndefined();
    expect(resolveProviderChatGroup('https://soonstudio.ai', undefined, 'jev-latest')).toBe('typesafe');
    expect(resolveProviderChatGroup('https://ai.comfly.org', undefined, 'jev-latest')).toBeUndefined();
});

it('reads catalog groups and SoonStudio supported_groups errors', () => {
    expect(readChannelGroups({ groups: ['origin'] })).toEqual(['origin']);
    expect(readChannelGroups({ enable_groups: ['default', 'origin'] })).toEqual(['default', 'origin']);
    expect(readSupportedModelGroupsFromError('{"error":{"message":"This model does not have the selected group \\"default\\". Please choose a supported group: origin.","type":"model_group_unavailable","code":"model_group_unavailable","group":"default","supported_groups":["origin"]}}')).toEqual(['origin']);
    expect(readSupportedModelGroupsFromError('Please choose a supported group: origin.')).toEqual(['origin']);
});
