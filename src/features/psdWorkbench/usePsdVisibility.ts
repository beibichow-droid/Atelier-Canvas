import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { psdCall, PSD_CHANGED, type EyePreview, type Eyes, type PsdDocument } from './psdWorkbench';

function previewFor(doc: PsdDocument, changes: Eyes, originals: Map<number, boolean>) {
    const eyes = { ...doc.pendingEyes };
    for (const [id, visible] of Object.entries(changes)) {
        if ((doc.visibility?.[id] ?? originals.get(Number(id))) === visible) continue;
        if (id in eyes) delete eyes[id]; else eyes[id] = visible;
    }
    const keys = Object.keys(eyes);
    if (!keys.length) return doc.file;
    return doc.eyePreviews?.find(entry => Object.keys(entry.eyes).length === keys.length &&
        keys.every(key => entry.eyes[key] === eyes[key]))?.file;
}

export function usePsdVisibility(owner: string, doc: PsdDocument | null, originals: Map<number, boolean>,
    setDoc: Dispatch<SetStateAction<PsdDocument | null>>, setNotice: (text: string) => void) {
    const [pending, setPending] = useState<Eyes | null>(null);
    const desired = useRef<Eyes | null>(null), mounted = useRef(true);
    const warmTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const cancelWarm = () => clearTimeout(warmTimer.current);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; cancelWarm(); };
    }, []);
    const publish = (next: PsdDocument) => {
        if (mounted.current) setDoc(current => current?.id === next.id && current.revision <= next.revision ? next : current);
    };
    const toggle = (id: number, visible: boolean) => {
        if (!doc) return;
        cancelWarm();
        const start = !desired.current;
        desired.current = { ...desired.current, [id]:visible };
        setPending(desired.current);
        if (!start) return;
        setNotice('');
        // Keep draining after closing the panel so the last click is also saved.
        setTimeout(async () => {
            let base = doc;
            try {
                while (desired.current) {
                    const changes = Object.fromEntries(Object.entries(desired.current).filter(([key, value]) =>
                        (base.visibility?.[key] ?? originals.get(Number(key))) !== value));
                    if (!Object.keys(changes).length) break;
                    base = await psdCall<PsdDocument>(owner,'setEyes',{id:base.id,revision:base.revision,changes});
                    window.dispatchEvent(new CustomEvent(PSD_CHANGED, { detail:{owner,id:base.id,doc:base} }));
                }
            } catch (error) {
                if (mounted.current) setNotice(error instanceof Error ? error.message : String(error));
                await psdCall<PsdDocument>(owner,'get',{id:doc.id}).then(publish).catch(() => {});
            } finally {
                desired.current = null;
                if (mounted.current) setPending(null);
            }
        }, 40);
    };
    const warm = (id: number, visible: boolean) => {
        cancelWarm();
        if (!doc || desired.current) return;
        const changes = { [id]:visible };
        if (previewFor(doc, changes, originals)) return;
        warmTimer.current = setTimeout(async () => {
            const entries = await psdCall<EyePreview[] | null>(owner,'warmEye',{id:doc.id,revision:doc.revision,changes}).catch(() => null);
            if (!entries || !mounted.current) return;
            const file = previewFor({...doc,eyePreviews:entries},changes,originals);
            if (file) {
                const image = new Image();
                image.src = convertFileSrc(doc.dir + '/' + file + '.png');
                void image.decode().catch(() => {});
            }
            setDoc(current => current?.id === doc.id && current.revision === doc.revision ? {...current,eyePreviews:entries} : current);
        }, 250);
    };
    const cached = doc && pending ? previewFor(doc, pending, originals) : undefined;
    return { pending, toggle, warm, cancelWarm, rendering: !!pending && !cached, preview:cached || doc?.previewFile || doc?.file };
}
