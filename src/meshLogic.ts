/**
 * Pure room / peer-mesh state logic.
 *
 * Everything in this file is free of DOM and RTCPeerConnection references so
 * it can be unit-tested in Node. The browser layer (peer.ts / main.ts) keeps
 * one MeshRoom as the single source of truth for who is in the call, what
 * state each peer is in, and where chat messages should be routed.
 *
 * Topology note: handshakes are pairwise (one invite per guest), so media
 * flows guest <-> host. Chat is broadcast: when the host receives a chat
 * message from one guest it relays it to the others, which makes the room
 * behave like a mesh from the participants' point of view.
 */

export const MAX_REMOTE_PEERS = 4;

export type PeerStatus =
  | 'invited' // invite created, waiting for the guest's response code
  | 'connecting' // handshake complete, ICE negotiating
  | 'connected'
  | 'disconnected'
  | 'failed'
  | 'closed';

export interface PeerInfo {
  id: string;
  name: string;
  status: PeerStatus;
  /** Latest round-trip time in ms, or null if not measured yet. */
  rttMs: number | null;
  /** True for the peer whose handshake this device initiated (we are host side). */
  initiatedByUs: boolean;
  joinedAt: number;
}

export type Quality = 'good' | 'fair' | 'poor' | 'unknown';

/** Classify a peer's connection quality from its round-trip time. */
export function qualityForRtt(rttMs: number | null): Quality {
  if (rttMs === null || !Number.isFinite(rttMs) || rttMs < 0) return 'unknown';
  if (rttMs < 150) return 'good';
  if (rttMs < 400) return 'fair';
  return 'poor';
}

/** Terminal / broken states whose resources should be torn down. */
export function isCleanupStatus(status: PeerStatus): boolean {
  return status === 'failed' || status === 'closed';
}

export interface ChatEnvelope {
  /** Peer id of the original author ('local' for this device). */
  fromId: string;
  fromName: string;
  text: string;
  sentAt: number;
}

export class MeshRoom {
  private readonly peers = new Map<string, PeerInfo>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  get size(): number {
    return this.peers.size;
  }

  /** Peers that still occupy a slot (everything not fully closed). */
  get activeCount(): number {
    let n = 0;
    for (const p of this.peers.values()) if (p.status !== 'closed') n++;
    return n;
  }

  hasRoomForAnother(): boolean {
    return this.activeCount < MAX_REMOTE_PEERS;
  }

  addPeer(id: string, name: string, initiatedByUs: boolean): PeerInfo {
    if (this.peers.has(id)) {
      throw new Error(`Peer ${id} is already in the room.`);
    }
    if (!this.hasRoomForAnother()) {
      throw new Error(`This room is full (max ${MAX_REMOTE_PEERS} remote peers).`);
    }
    const info: PeerInfo = {
      id,
      name: name.trim() || 'Guest',
      status: initiatedByUs ? 'invited' : 'connecting',
      rttMs: null,
      initiatedByUs,
      joinedAt: this.now(),
    };
    this.peers.set(id, info);
    return info;
  }

  getPeer(id: string): PeerInfo | undefined {
    return this.peers.get(id);
  }

  listPeers(): PeerInfo[] {
    return [...this.peers.values()].sort((a, b) => a.joinedAt - b.joinedAt);
  }

  setStatus(id: string, status: PeerStatus): void {
    const peer = this.peers.get(id);
    if (peer) peer.status = status;
  }

  setName(id: string, name: string): void {
    const peer = this.peers.get(id);
    if (peer && name.trim()) peer.name = name.trim();
  }

  setRtt(id: string, rttMs: number | null): void {
    const peer = this.peers.get(id);
    if (peer) peer.rttMs = rttMs;
  }

  removePeer(id: string): boolean {
    return this.peers.delete(id);
  }

  /**
   * Decide which peers a chat message should be delivered to.
   *
   * - A message we authored goes to every connected peer.
   * - A message that arrived from a peer is shown locally; only the host
   *   (us, if we initiated that peer's handshake... more precisely if we are
   *   relaying) forwards it onward to the *other* connected peers so the
   *   sender never receives their own message back.
   *
   * @param envelope   the message being routed
   * @param relay      true when this device should relay peer messages (host)
   * @returns peer ids to send the envelope to
   */
  chatTargets(envelope: ChatEnvelope, relay: boolean): string[] {
    const connected = this.listPeers().filter((p) => p.status === 'connected');
    if (envelope.fromId === 'local') {
      return connected.map((p) => p.id);
    }
    if (!relay) return [];
    return connected.filter((p) => p.id !== envelope.fromId).map((p) => p.id);
  }

  /** Peers whose connections died and whose UI/resources can be torn down. */
  cleanupCandidates(): PeerInfo[] {
    return this.listPeers().filter((p) => isCleanupStatus(p.status));
  }
}
