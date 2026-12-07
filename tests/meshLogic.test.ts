import { describe, expect, it } from 'vitest';
import {
  MAX_REMOTE_PEERS,
  MeshRoom,
  isCleanupStatus,
  qualityForRtt,
  type ChatEnvelope,
} from '../src/meshLogic';

function envelope(fromId: string, text = 'hi'): ChatEnvelope {
  return { fromId, fromName: `name-${fromId}`, text, sentAt: 1000 };
}

describe('adding and removing peers', () => {
  it('adds peers and lists them in join order', () => {
    let t = 0;
    const room = new MeshRoom(() => ++t);
    room.addPeer('b', 'Bob', true);
    room.addPeer('a', 'Amy', true);
    expect(room.listPeers().map((p) => p.id)).toEqual(['b', 'a']);
    expect(room.size).toBe(2);
  });

  it('host-initiated peers start as "invited", guest-side peers as "connecting"', () => {
    const room = new MeshRoom();
    expect(room.addPeer('h', 'Host', true).status).toBe('invited');
    expect(room.addPeer('g', 'Guest', false).status).toBe('connecting');
  });

  it('rejects duplicate peer ids', () => {
    const room = new MeshRoom();
    room.addPeer('x', 'X', true);
    expect(() => room.addPeer('x', 'X again', true)).toThrow(/already in the room/);
  });

  it(`enforces the ${MAX_REMOTE_PEERS}-peer cap`, () => {
    const room = new MeshRoom();
    for (let i = 0; i < MAX_REMOTE_PEERS; i++) room.addPeer(`p${i}`, `P${i}`, true);
    expect(room.hasRoomForAnother()).toBe(false);
    expect(() => room.addPeer('one-too-many', 'Extra', true)).toThrow(/full/);
  });

  it('a closed peer frees its slot', () => {
    const room = new MeshRoom();
    for (let i = 0; i < MAX_REMOTE_PEERS; i++) room.addPeer(`p${i}`, `P${i}`, true);
    room.setStatus('p0', 'closed');
    expect(room.hasRoomForAnother()).toBe(true);
    expect(room.activeCount).toBe(MAX_REMOTE_PEERS - 1);
  });

  it('removes peers', () => {
    const room = new MeshRoom();
    room.addPeer('x', 'X', true);
    expect(room.removePeer('x')).toBe(true);
    expect(room.removePeer('x')).toBe(false);
    expect(room.getPeer('x')).toBeUndefined();
  });

  it('falls back to "Guest" for blank names and trims names', () => {
    const room = new MeshRoom();
    expect(room.addPeer('x', '   ', true).name).toBe('Guest');
    room.setName('x', '  Zoe  ');
    expect(room.getPeer('x')?.name).toBe('Zoe');
  });
});

describe('chat routing', () => {
  function roomWithConnected(ids: string[]): MeshRoom {
    const room = new MeshRoom();
    for (const id of ids) {
      room.addPeer(id, id, true);
      room.setStatus(id, 'connected');
    }
    return room;
  }

  it('sends our own message to every connected peer', () => {
    const room = roomWithConnected(['a', 'b', 'c']);
    expect(room.chatTargets(envelope('local'), true).sort()).toEqual(['a', 'b', 'c']);
  });

  it('does not send to peers that are not connected yet', () => {
    const room = roomWithConnected(['a']);
    room.addPeer('pending', 'Pending', true); // status: invited
    expect(room.chatTargets(envelope('local'), true)).toEqual(['a']);
  });

  it('host relays a guest message to the other guests, never back to the sender', () => {
    const room = roomWithConnected(['a', 'b', 'c']);
    expect(room.chatTargets(envelope('a'), true).sort()).toEqual(['b', 'c']);
  });

  it('a non-relaying device (guest) never forwards peer messages', () => {
    const room = roomWithConnected(['host']);
    expect(room.chatTargets(envelope('host'), false)).toEqual([]);
  });

  it('routes nothing when nobody is connected', () => {
    const room = new MeshRoom();
    room.addPeer('a', 'A', true);
    expect(room.chatTargets(envelope('local'), true)).toEqual([]);
  });
});

describe('quality classification', () => {
  it.each([
    [null, 'unknown'],
    [Number.NaN, 'unknown'],
    [-5, 'unknown'],
    [0, 'good'],
    [80, 'good'],
    [149, 'good'],
    [150, 'fair'],
    [399, 'fair'],
    [400, 'poor'],
    [1200, 'poor'],
  ])('qualityForRtt(%s) = %s', (rtt, expected) => {
    expect(qualityForRtt(rtt as number | null)).toBe(expected);
  });

  it('stores the latest RTT per peer', () => {
    const room = new MeshRoom();
    room.addPeer('a', 'A', true);
    room.setRtt('a', 123.4);
    expect(room.getPeer('a')?.rttMs).toBe(123.4);
    room.setRtt('a', null);
    expect(room.getPeer('a')?.rttMs).toBeNull();
  });
});

describe('cleanup', () => {
  it('flags failed and closed as cleanup statuses', () => {
    expect(isCleanupStatus('failed')).toBe(true);
    expect(isCleanupStatus('closed')).toBe(true);
    expect(isCleanupStatus('connected')).toBe(false);
    expect(isCleanupStatus('disconnected')).toBe(false);
  });

  it('cleanupCandidates returns only dead peers', () => {
    const room = new MeshRoom();
    room.addPeer('ok', 'Ok', true);
    room.setStatus('ok', 'connected');
    room.addPeer('dead', 'Dead', true);
    room.setStatus('dead', 'failed');
    room.addPeer('gone', 'Gone', true);
    room.setStatus('gone', 'closed');
    expect(room.cleanupCandidates().map((p) => p.id).sort()).toEqual(['dead', 'gone']);
  });
});
