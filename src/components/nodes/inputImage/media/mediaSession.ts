import type { InputMediaPorts } from './mediaPorts';
import type { CanvasNode } from '../../../../types';
import { mediaIdentity } from './mediaDocument';

/** Lifecycle/operation identity only; the existing canvas remains the document owner. */
export function createMediaSession(get: () => InputMediaPorts) {
    let active = false, lifetime = {}, operation = {}, accepted = new Set<string>();
    const clear = () => { lifetime = {}; operation = {}; accepted = new Set(); };
    const lease = () => {
        const p = get(), documentLease = p.document?.lease(), life = lifetime, id = p.node.id;
        return () => active && life === lifetime && get().node.id === id &&
            (!documentLease || documentLease.isCurrent());
    };
    return {
        activate() { active = true; if (!accepted.size) accepted.add(mediaIdentity(get().node)); },
        dispose() { active = false; clear(); },
        clear, lease,
        observe() {
            const current = mediaIdentity(get().node);
            if (!accepted.has(current)) { operation = {}; accepted = new Set([current]); return; }
            for (const key of accepted) { if (key === current) break; accepted.delete(key); }
        },
        accept(node: CanvasNode) { accepted.add(mediaIdentity(node)); },
        checkpoint() {
            const validDocument = lease(), token = operation, initial = mediaIdentity(get().node);
            return { valid: () => validDocument() && operation === token &&
                (mediaIdentity(get().node) === initial || accepted.has(mediaIdentity(get().node))) };
        },
        begin() {
            const validDocument = lease(), current = mediaIdentity(get().node);
            if (!accepted.has(current)) accepted = new Set();
            accepted.add(current);
            const token = {}; operation = token;
            const valid = () => validDocument() && operation === token && accepted.has(mediaIdentity(get().node));
            return { valid };
        },
    };
}
