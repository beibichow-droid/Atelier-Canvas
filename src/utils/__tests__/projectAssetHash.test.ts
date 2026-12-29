import { describe, expect, it, vi } from 'vitest';
import { getOrCreateHashTask, sha256Blob, sha256Bytes } from '../projectAssetHash';

describe('projectAssetHash', () => {
  it('computes the complete SHA-256 digest', async () => {
    const bytes = new TextEncoder().encode('abc');
    await expect(sha256Bytes(bytes)).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  it('distinguishes blobs with the same MIME type and size', async () => {
    const first = new Blob(['same-size-a'], { type: 'image/png' });
    const second = new Blob(['same-size-b'], { type: 'image/png' });
    expect(first.size).toBe(second.size);
    await expect(sha256Blob(first)).resolves.not.toBe(await sha256Blob(second));
  });

  it('shares one in-flight write for concurrent matching hashes', async () => {
    const tasks = new Map<string, Promise<string>>();
    const create = vi.fn(async () => {
      await Promise.resolve();
      return 'asset-key';
    });

    const [first, second] = await Promise.all([
      getOrCreateHashTask(tasks, 'hash', create),
      getOrCreateHashTask(tasks, 'hash', create),
    ]);

    expect(first).toBe('asset-key');
    expect(second).toBe('asset-key');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('allows retry after a failed write', async () => {
    const tasks = new Map<string, Promise<string>>();
    await expect(
      getOrCreateHashTask(tasks, 'hash', async () => {
        throw new Error('write failed');
      })
    ).rejects.toThrow('write failed');
    await Promise.resolve();

    await expect(getOrCreateHashTask(tasks, 'hash', async () => 'retried')).resolves.toBe('retried');
  });
});
