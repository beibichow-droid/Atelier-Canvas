import { describe, expect, it } from 'vitest';
import { clearTextEditDraftPatch, textEditDraftPatch, type TextEditDraft } from '../textEditDraft';

const draft: TextEditDraft = { detectedRegions: [], selectedRegions: [], selectedLLMModel: 'model' };
describe('text edit draft field ownership', () => {
  it('saves only draft fields without reintroducing old results', () => {
    expect(Object.keys(textEditDraftPatch(draft).settings!)).toEqual(['textEditState']);
    expect(textEditDraftPatch(draft).settings!.textEditState).toBe(draft);
  });
  it('preserves unspecified platform and unrelated latest settings when merged', () => {
    const latest = { textEditPlatformGroup: 'latest', unrelated: 1, textEditData: undefined };
    expect({ ...latest, ...textEditDraftPatch(draft).settings }).toEqual({ ...latest, textEditState: draft });
  });
  it('accepts an explicitly empty platform', () => {
    expect(textEditDraftPatch({ ...draft, platformGroup: '' }).settings!.textEditPlatformGroup).toBe('');
  });
  it('emits explicit removal keys on cancel', () => {
    const settings = clearTextEditDraftPatch(draft).settings!;
    expect(Object.keys(settings).sort()).toEqual(['textEditData', 'textEditState', 'textEditToolActive']);
    for (const value of Object.values(settings)) expect(value).toBeUndefined();
  });
  it('restart clears regions/results but preserves model and channel', () => {
    const source = { ...draft, platformGroup: 'channel', detectedRegions: ['old'], selectedRegions: ['old'] };
    expect(clearTextEditDraftPatch(source, true).settings).toEqual({
      textEditData: undefined, textEditToolActive: true,
      textEditState: { ...draft, platformGroup: 'channel' },
    });
    expect(source.detectedRegions).toEqual(['old']);
  });
  it.each([undefined, null, {}, { selectedLLMModel: 4, platformGroup: false }])('handles missing/legacy draft %j', previous => {
    expect(clearTextEditDraftPatch(previous, true).settings!.textEditState).toEqual({
      detectedRegions: [], selectedRegions: [], selectedLLMModel: '',
    });
  });
});
