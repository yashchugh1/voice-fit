import { afterEach, describe, expect, it, vi } from 'vitest';

const win = (secure: boolean) => ({ isSecureContext: secure, addEventListener: () => {}, removeEventListener: () => {} });

describe('micBlockedReason', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it('explains that the mic needs https on an insecure page (a phone opening http://192.168…)', async () => {
    vi.stubGlobal('window', win(false));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => {} } });
    const { micBlockedReason } = await import('./audioUnlock');
    expect(micBlockedReason()).toMatch(/https/);
  });

  it('is fine on a secure page with a microphone API', async () => {
    vi.stubGlobal('window', win(true));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => {} } });
    const { micBlockedReason } = await import('./audioUnlock');
    expect(micBlockedReason()).toBeNull();
  });

  it('flags a secure page that has no microphone API at all', async () => {
    vi.stubGlobal('window', win(true));
    vi.stubGlobal('navigator', {});
    const { micBlockedReason } = await import('./audioUnlock');
    expect(micBlockedReason()).not.toBeNull();
  });
});
