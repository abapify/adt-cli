import { describe, expect, it } from 'vitest';
import { requiresLock, type Lockable } from '../src/decorators';
import type { LockHandle } from '../src/base/model';

class FakeLockable implements Lockable {
  isLocked = false;
  readonly events: string[] = [];

  async lock(): Promise<LockHandle> {
    this.events.push('lock');
    this.isLocked = true;
    return { handle: 'LOCK_HANDLE' };
  }

  async unlock(): Promise<void> {
    this.events.push('unlock');
    this.isLocked = false;
  }
}

describe('requiresLock', () => {
  it('unlocks in a finally-equivalent path when the wrapped mutation fails', async () => {
    const lockable = new FakeLockable();
    const descriptor: PropertyDescriptor = {
      value: async () => {
        lockable.events.push('mutation');
        throw new Error('mutation failed');
      },
    };

    requiresLock()(lockable, 'update', descriptor);

    await expect(descriptor.value.call(lockable)).rejects.toThrow(
      'mutation failed',
    );
    expect(lockable.events).toEqual(['lock', 'mutation', 'unlock']);
    expect(lockable.isLocked).toBe(false);
  });
});
