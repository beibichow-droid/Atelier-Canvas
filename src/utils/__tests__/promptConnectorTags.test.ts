import { expect, it } from 'vitest';
import { splitPromptConnectorTags } from '../promptConnectorTags';

const connectors = [{ id: 'photoshop', name: 'Photoshop', token: '@Photoshop', icon: null }];

it('renders repeated connector tokens without changing their serialized text or surrounding content', () => {
    const text = '请用@Photoshop 改图，然后 @photoshop\n保留@1和【原稿】';
    const parts = splitPromptConnectorTags(text, connectors);
    expect(parts.filter(part => part.item).map(part => part.text)).toEqual(['@Photoshop', '@photoshop']);
    expect(parts.map(part => part.text).join('')).toBe(text);
    expect(splitPromptConnectorTags(text, []).some(part => part.item)).toBe(false);
});

it('does not turn partial names or email text into connector chips', () => {
    const text = '@Photo @PhotoshopBeta me@Photoshop @@Photoshop';
    expect(splitPromptConnectorTags(text, connectors)).toEqual([{ text }]);
    expect(splitPromptConnectorTags('@Photoshop，继续', connectors)[0].item).toBe(connectors[0]);
});
