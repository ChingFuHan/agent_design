import { describe, it, expect } from 'vitest';

describe('probe registry file locking', () => {
  it('acquires and releases lock cleanly', async () => {
    // @ts-ignore
    const { acquireRegistryLock, releaseRegistryLock } = await import('../models/probe.mjs');
    releaseRegistryLock();
    const locked = acquireRegistryLock(5, 50);
    expect(locked).toBe(true);
    releaseRegistryLock();
  });
});
