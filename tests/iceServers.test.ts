import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ICE_SERVERS, fetchIceServers, resolveIceServers } from '../src/peer';

const g = globalThis as { MESHMEET_ICE_SERVERS?: RTCIceServer[] };

afterEach(() => {
  delete g.MESHMEET_ICE_SERVERS;
  vi.restoreAllMocks();
});

function fakeFetch(response: { ok: boolean; body?: unknown; throws?: boolean }) {
  return vi.fn(async () => {
    if (response.throws) throw new Error('network down');
    return {
      ok: response.ok,
      json: async () => response.body,
    } as Response;
  });
}

describe('resolveIceServers', () => {
  it('returns the defaults without an override', () => {
    expect(resolveIceServers()).toEqual(DEFAULT_ICE_SERVERS);
  });

  it('prefers a non-empty window override', () => {
    const custom = [{ urls: 'turn:turn.example.com:3478', username: 'u', credential: 'p' }];
    g.MESHMEET_ICE_SERVERS = custom;
    expect(resolveIceServers()).toEqual(custom);
  });
});

describe('fetchIceServers', () => {
  it('uses the /api/turn response when it carries iceServers', async () => {
    const fromServer = [
      { urls: 'stun:stun.example.com:3478' },
      { urls: ['turn:turn.example.com:3478'], username: 'u', credential: 'p' },
    ];
    const fetchFn = fakeFetch({ ok: true, body: { iceServers: fromServer } });
    await expect(fetchIceServers(fetchFn as unknown as typeof fetch)).resolves.toEqual(fromServer);
    expect(fetchFn).toHaveBeenCalledWith('/api/turn', expect.anything());
  });

  it('falls back to STUN defaults when /api/turn 404s (static hosting)', async () => {
    const fetchFn = fakeFetch({ ok: false });
    await expect(fetchIceServers(fetchFn as unknown as typeof fetch)).resolves.toEqual(
      DEFAULT_ICE_SERVERS,
    );
  });

  it('falls back to STUN defaults when the fetch throws', async () => {
    const fetchFn = fakeFetch({ ok: false, throws: true });
    await expect(fetchIceServers(fetchFn as unknown as typeof fetch)).resolves.toEqual(
      DEFAULT_ICE_SERVERS,
    );
  });

  it('falls back when the response has no usable iceServers', async () => {
    const fetchFn = fakeFetch({ ok: true, body: { iceServers: [] } });
    await expect(fetchIceServers(fetchFn as unknown as typeof fetch)).resolves.toEqual(
      DEFAULT_ICE_SERVERS,
    );
  });

  it('never calls fetch when a window override is set', async () => {
    const custom = [{ urls: 'turn:turn.example.com:3478', username: 'u', credential: 'p' }];
    g.MESHMEET_ICE_SERVERS = custom;
    const fetchFn = fakeFetch({ ok: true, body: { iceServers: [] } });
    await expect(fetchIceServers(fetchFn as unknown as typeof fetch)).resolves.toEqual(custom);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
