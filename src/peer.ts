/**
 * A single pairwise WebRTC connection (one guest <-> host pair).
 *
 * Because MeshMeet has no signaling server, ICE candidates are NOT trickled:
 * each side waits for ICE gathering to complete so the SDP it hands over
 * already contains every candidate. That is what makes a single copy-pasted
 * code sufficient for the whole handshake.
 */

import type { ChatEnvelope, PeerStatus } from './meshLogic';

export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

/**
 * Optional override for self-hosters who run a TURN server: set
 * `window.MESHMEET_ICE_SERVERS = [{ urls: 'turn:...', username, credential }]`
 * before the app loads, or edit DEFAULT_ICE_SERVERS above.
 */
export function resolveIceServers(): RTCIceServer[] {
  const override = (globalThis as { MESHMEET_ICE_SERVERS?: RTCIceServer[] }).MESHMEET_ICE_SERVERS;
  return Array.isArray(override) && override.length > 0 ? override : DEFAULT_ICE_SERVERS;
}

/**
 * Resolve the ICE servers to actually use, asynchronously:
 *
 * 1. An explicit `window.MESHMEET_ICE_SERVERS` override always wins.
 * 2. Otherwise ask the hosting server for `GET /api/turn` — the Railway
 *    deployment answers with short-lived Cloudflare TURN credentials when
 *    it is configured with them, which lets peers behind symmetric NATs or
 *    UDP-blocking networks connect through a relay.
 * 3. On static hosting (e.g. GitHub Pages) that endpoint does not exist;
 *    any failure quietly falls back to the built-in STUN defaults.
 *
 * Never throws: ICE configuration must not break the app.
 */
export async function fetchIceServers(
  fetchFn: typeof fetch = (...args: Parameters<typeof fetch>) => globalThis.fetch(...args),
): Promise<RTCIceServer[]> {
  const override = (globalThis as { MESHMEET_ICE_SERVERS?: RTCIceServer[] }).MESHMEET_ICE_SERVERS;
  if (Array.isArray(override) && override.length > 0) return override;
  try {
    const res = await fetchFn('/api/turn', { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const data = (await res.json()) as { iceServers?: unknown };
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        return data.iceServers as RTCIceServer[];
      }
    }
  } catch {
    /* no /api/turn on this host — STUN-only fallback below */
  }
  return DEFAULT_ICE_SERVERS;
}

const ICE_GATHER_TIMEOUT_MS = 12_000;

function waitForIceComplete(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve(); // proceed with whatever candidates we have
    }, ICE_GATHER_TIMEOUT_MS);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

function mapStatus(pc: RTCPeerConnection): PeerStatus {
  switch (pc.connectionState) {
    case 'connected':
      return 'connected';
    case 'disconnected':
      return 'disconnected';
    case 'failed':
      return 'failed';
    case 'closed':
      return 'closed';
    default:
      return 'connecting';
  }
}

export interface PeerSessionEvents {
  onRemoteStream: (stream: MediaStream) => void;
  onChat: (envelope: ChatEnvelope) => void;
  onStatus: (status: PeerStatus) => void;
  onChannelOpen: () => void;
}

export class PeerSession {
  readonly pc: RTCPeerConnection;
  private channel: RTCDataChannel | null = null;
  private readonly events: PeerSessionEvents;
  private closed = false;

  constructor(events: PeerSessionEvents, iceServers: RTCIceServer[] = resolveIceServers()) {
    this.events = events;
    this.pc = new RTCPeerConnection({ iceServers });

    this.pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      this.events.onRemoteStream(stream);
    };
    this.pc.onconnectionstatechange = () => {
      this.events.onStatus(mapStatus(this.pc));
    };
    this.pc.ondatachannel = (ev) => {
      this.attachChannel(ev.channel);
    };
  }

  private attachChannel(channel: RTCDataChannel): void {
    this.channel = channel;
    channel.onopen = () => this.events.onChannelOpen();
    channel.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      try {
        const parsed = JSON.parse(ev.data) as ChatEnvelope;
        if (parsed && typeof parsed.text === 'string' && typeof parsed.fromId === 'string') {
          this.events.onChat(parsed);
        }
      } catch {
        /* ignore malformed chat frames */
      }
    };
  }

  private addLocalTracks(localStream: MediaStream | null): void {
    if (!localStream) return;
    for (const track of localStream.getTracks()) {
      this.pc.addTrack(track, localStream);
    }
  }

  /** Host side: create an offer. Returns the SDP to embed in an invite code. */
  async createOfferSdp(localStream: MediaStream | null): Promise<string> {
    this.addLocalTracks(localStream);
    // The offerer creates the chat channel so it is part of the negotiation.
    this.attachChannel(this.pc.createDataChannel('chat'));
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await waitForIceComplete(this.pc);
    const sdp = this.pc.localDescription?.sdp;
    if (!sdp) throw new Error('Failed to produce an offer SDP.');
    return sdp;
  }

  /** Guest side: consume an offer, produce an answer SDP for the response code. */
  async answerOfferSdp(offerSdp: string, localStream: MediaStream | null): Promise<string> {
    await this.pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
    this.addLocalTracks(localStream);
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await waitForIceComplete(this.pc);
    const sdp = this.pc.localDescription?.sdp;
    if (!sdp) throw new Error('Failed to produce an answer SDP.');
    return sdp;
  }

  /** Host side: finish the handshake with the guest's answer SDP. */
  async completeWithAnswer(answerSdp: string): Promise<void> {
    await this.pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
  }

  get channelOpen(): boolean {
    return this.channel?.readyState === 'open';
  }

  sendChat(envelope: ChatEnvelope): boolean {
    if (this.channel && this.channel.readyState === 'open') {
      this.channel.send(JSON.stringify(envelope));
      return true;
    }
    return false;
  }

  /** Swap the outgoing video track (camera <-> screen share) without renegotiating. */
  async setVideoTrack(track: MediaStreamTrack | null): Promise<void> {
    const sender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
    if (sender) {
      await sender.replaceTrack(track);
    } else if (track) {
      this.pc.addTrack(track);
    }
  }

  /** Current round-trip time in ms from the active candidate pair, or null. */
  async getRttMs(): Promise<number | null> {
    try {
      const stats = await this.pc.getStats();
      let rtt: number | null = null;
      stats.forEach((report) => {
        if (
          report.type === 'candidate-pair' &&
          (report.state === 'succeeded' || report.nominated) &&
          typeof report.currentRoundTripTime === 'number'
        ) {
          rtt = report.currentRoundTripTime * 1000;
        }
        if (rtt === null && report.type === 'remote-inbound-rtp' && typeof report.roundTripTime === 'number') {
          rtt = report.roundTripTime * 1000;
        }
      });
      return rtt;
    } catch {
      return null;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.channel?.close();
    } catch {
      /* already closed */
    }
    this.pc.close();
    this.events.onStatus('closed');
  }
}
