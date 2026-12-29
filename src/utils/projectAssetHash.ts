function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer);
  return bytesToHex(new Uint8Array(digest));
}

export async function sha256Blob(blob: Blob): Promise<string> {
  return sha256Bytes(new Uint8Array(await blob.arrayBuffer()));
}

export function getOrCreateHashTask<T>(
  tasks: Map<string, Promise<T>>,
  hash: string,
  create: () => Promise<T>
): Promise<T> {
  const existing = tasks.get(hash);
  if (existing) return existing;

  const pending = Promise.resolve().then(create);
  tasks.set(hash, pending);
  void pending.catch(() => {
    if (tasks.get(hash) === pending) tasks.delete(hash);
  });
  return pending;
}
