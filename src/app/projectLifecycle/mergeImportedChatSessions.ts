export function mergeImportedChatSessions(existing: any[], incoming: any[]): any[] {
    const safeExisting = Array.isArray(existing) ? existing : [];
    const safeIncoming = Array.isArray(incoming) ? incoming : [];
    if (safeIncoming.length === 0) return safeExisting;

    const byId = new Map<string, { session: any; idx: number }>();
    const out = safeExisting.map((s) => s);
    out.forEach((s, idx) => {
        if (s && typeof s === 'object' && typeof s.id === 'string') byId.set(s.id, { session: s, idx });
    });

    for (const inc of safeIncoming) {
        if (!inc || typeof inc !== 'object' || typeof inc.id !== 'string') continue;
        const existingRec = byId.get(inc.id);
        if (!existingRec) {
            out.push(inc);
            continue;
        }

        const existingSession = existingRec.session;
        const mergedMessages: any[] = Array.isArray(existingSession.messages) ? [...existingSession.messages] : [];
        const messageIdSet = new Set<string>(
            mergedMessages.map((m) => (m && typeof m === 'object' ? m.id : undefined)).filter((id) => typeof id === 'string') as string[]
        );

        if (Array.isArray(inc.messages)) {
            for (const m of inc.messages) {
                if (!m || typeof m !== 'object' || typeof m.id !== 'string') continue;
                if (messageIdSet.has(m.id)) continue;
                mergedMessages.push(m);
                messageIdSet.add(m.id);
            }
        }

        out[existingRec.idx] = {
            ...existingSession,
            mode: existingSession.mode ?? inc.mode,
            messages: mergedMessages,
        };
    }

    return out;
}


