export async function audioUrlToFile(url: string, fileName: string): Promise<File | null> {
    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const blob = await res.blob();
        const type = blob.type || 'audio/mpeg';
        return new File([blob], fileName, { type });
    } catch {
        return null;
    }
}
