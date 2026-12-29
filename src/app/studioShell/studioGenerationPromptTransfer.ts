import { setStudioView } from './studioShellStore';

type Request = { id: string; prompt: string; kind: 'image' | 'video'; modelId?: string };
let pending: Request | null = null;
const listeners = new Set<() => void>();

/** Retain the request until the lazy generation page mounts and accepts it. */
export function openStudioGenerationPrompt(prompt: string, kind: 'image' | 'video' = 'image', modelId?: string): void {
    if (!prompt.trim() && !modelId) return;
    pending = { id: crypto.randomUUID(), prompt: prompt.trim(), kind, modelId };
    setStudioView('generation');
    listeners.forEach(listener => listener());
}
export function getStudioGenerationPromptRequest(): Request | null { return pending; }
export function subscribeStudioGenerationPrompt(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
export function acknowledgeStudioGenerationPrompt(id: string): void {
    if (pending?.id === id) pending = null;
}
