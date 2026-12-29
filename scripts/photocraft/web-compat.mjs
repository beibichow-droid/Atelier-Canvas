// Windows Chromium ignores this hint; retain every other adapter option.
export function patchWebAdapter(source) {
    const anchor = 'const ret = arg0.requestAdapter(arg1);';
    if (!source.includes(anchor)) throw new Error('Missing pinned WebGPU adapter binding');
    return source.replace(anchor, `let options = arg1;
            if (/Windows/.test(navigator.userAgent) && options?.powerPreference) {
                options = { ...options }; delete options.powerPreference;
            }
            const ret = arg0.requestAdapter(options);`);
}

export function patchReadbackContexts(source) {
    for (const options of ['', ', arg3']) {
        const anchor = `const ret = arg0.getContext(getStringFromWasm0(arg1, arg2)${options});`;
        if (!source.includes(anchor)) throw new Error('Missing pinned canvas binding');
        const value = options ? 'arg3' : 'undefined';
        source = source.replaceAll(anchor, `const contextType = getStringFromWasm0(arg1, arg2);
            const options = ${value};
            const ret = arg0.getContext(contextType, contextType === '2d' ? { ...options, willReadFrequently: options?.willReadFrequently ?? true } : options);`);
    }
    return source;
}
