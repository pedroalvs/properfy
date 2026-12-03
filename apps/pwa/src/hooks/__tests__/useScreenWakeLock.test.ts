import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useScreenWakeLock } from '../useScreenWakeLock';

interface FakeSentinel {
  released: boolean;
  release: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
}

let sentinels: FakeSentinel[] = [];
let requestMock: ReturnType<typeof vi.fn>;

function makeSentinel(): FakeSentinel {
  const sentinel: FakeSentinel = {
    released: false,
    release: vi.fn(async () => {
      sentinel.released = true;
    }),
    addEventListener: vi.fn(),
  };
  return sentinel;
}

function installWakeLock() {
  requestMock = vi.fn(async () => {
    const sentinel = makeSentinel();
    sentinels.push(sentinel);
    return sentinel;
  });
  Object.defineProperty(navigator, 'wakeLock', {
    value: { request: requestMock },
    configurable: true,
    writable: true,
  });
}

function removeWakeLock() {
  // Reflect.deleteProperty is safe even if the key was never defined.
  Reflect.deleteProperty(navigator as unknown as Record<string, unknown>, 'wakeLock');
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
}

async function flush() {
  // Let the hook's async acquire/release promises settle.
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  sentinels = [];
  setVisibility('visible');
  installWakeLock();
});

afterEach(() => {
  removeWakeLock();
  vi.restoreAllMocks();
});

describe('useScreenWakeLock', () => {
  it('requests a screen wake lock when active and supported', async () => {
    renderHook(() => useScreenWakeLock(true));
    await flush();
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith('screen');
  });

  it('does not request a wake lock when inactive', async () => {
    renderHook(() => useScreenWakeLock(false));
    await flush();
    expect(requestMock).not.toHaveBeenCalled();
  });

  it('releases the lock when active flips to false (check-out)', async () => {
    const { rerender } = renderHook(({ active }) => useScreenWakeLock(active), {
      initialProps: { active: true },
    });
    await flush();
    const sentinel = sentinels[0]!;
    expect(sentinel.release).not.toHaveBeenCalled();

    rerender({ active: false });
    await flush();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });

  it('releases when the document becomes hidden and re-acquires when visible again', async () => {
    renderHook(() => useScreenWakeLock(true));
    await flush();
    expect(requestMock).toHaveBeenCalledTimes(1);
    const first = sentinels[0]!;

    setVisibility('hidden');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });
    expect(first.release).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(requestMock).toHaveBeenCalledTimes(2);
  });

  it('does not acquire while active but the document is already hidden', async () => {
    setVisibility('hidden');
    renderHook(() => useScreenWakeLock(true));
    await flush();
    expect(requestMock).not.toHaveBeenCalled();

    setVisibility('visible');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(requestMock).toHaveBeenCalledTimes(1);
  });

  it('is a no-op and never throws when the Wake Lock API is unavailable', async () => {
    removeWakeLock();
    expect(() => {
      renderHook(() => useScreenWakeLock(true));
    }).not.toThrow();
    await flush();
    // Nothing to assert on request (API absent) — the point is it did not throw.
  });

  it('releases the lock and removes the visibility listener on unmount', async () => {
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const { unmount } = renderHook(() => useScreenWakeLock(true));
    await flush();
    const sentinel = sentinels[0]!;

    unmount();
    await flush();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(removeSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });
});
