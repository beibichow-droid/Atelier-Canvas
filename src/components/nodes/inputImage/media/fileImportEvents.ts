import type { ChangeEvent } from 'react';

/** Read the browser-owned FileList before any await; allow selecting the same file again. */
export function importSelectedFile(event: ChangeEvent<HTMLInputElement>,
    importFile: (file: File, origin: 'picker') => Promise<void>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) void importFile(file, 'picker');
}
