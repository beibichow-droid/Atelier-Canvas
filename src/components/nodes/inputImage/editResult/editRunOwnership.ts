/** UI ownership only. It does not cancel or discard a paid result when the node view unmounts. */
export function createEditRunOwnership() {
    let current: { valid: () => boolean } | null = null;
    return {
        busy: () => !!current?.valid(),
        clear: () => { current = null; },
        begin(valid: () => boolean) {
            if (current?.valid() || !valid()) return null;
            const token = { valid }; current = token;
            return { current: () => current === token && valid(),
                finish() { if (current !== token) return false; current = null; return true; } };
        },
    };
}
