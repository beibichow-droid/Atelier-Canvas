/** Recipe control metadata is not a public node setting. Also accepts older compiled plans. */
export function normalizeProductionRecipeActionPayload(payload: Record<string, unknown>): Record<string, unknown> {
    const settings = payload.settings;
    if (!settings || typeof settings !== 'object' || Array.isArray(settings) ||
        !Object.prototype.hasOwnProperty.call(settings, '_recipeExactSettings')) return payload;
    const { _recipeExactSettings, ...publicSettings } = settings as Record<string, unknown>;
    return {
        ...payload,
        ...(payload._recipeExactSettings === true || _recipeExactSettings === true ? { _recipeExactSettings: true } : {}),
        settings: publicSettings,
    };
}
