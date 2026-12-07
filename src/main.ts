import './style.css';
import { decodePayload, encodePayload, PayloadError } from './sdpPayload';
import { MeshRoom, qualityForRtt, type ChatEnvelope, type PeerStatus } from './meshLogic';
import { PeerSession } from './peer';

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

const localVideo = $<HTMLVideoElement>('local-video');
const tileLocalVideo = $<HTMLVideoElement>('tile-local-video');
const localBadge = $<HTMLSpanElement>('local-badge');
const nameInput = $<HTMLInputElement>('name-input');
const mediaStatus = $<HTMLParagraphElement>('media-status');
const pendingInvitesEl = $<HTMLDivElement>('pending-invites');
const inviteStatus = $<HTMLParagraphElement>('invite-status');
const joinInput = $<HTMLTextAreaElement>('join-input');
const joinError = $<HTMLParagraphElement>('join-error');
const joinOutput = $<HTMLDivElement>('join-output');
const responseCode = $<HTMLTextAreaElement>('response-code');
const tileGrid = $<HTMLDivElement>('tile-grid');
const peerListEl = $<HTMLUListElement>('peer-list');
const peerCountEl = $<HTMLSpanElement>('peer-count');
const chatLog = $<HTMLDivElement>('chat-log');
const chatForm = $<HTMLFormElement>('chat-form');
const chatInput = $<HTMLInputElement>('chat-input');
const shareBtn = $<HTMLButtonElement>('share-screen');
const leaveBtn = $<HTMLButtonElement>('leave-btn');
const toastEl = $<HTMLDivElement>('toast');

let toastTimer: number | undefined;
function toast(message: string): void {
  toastEl.textContent = message;
  toastEl.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.hidden = true;
  }, 2600);
}

async function copyText(text: string, textarea?: HTMLTextAreaElement): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied to clipboard');
  } catch {
    if (textarea) {
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
      toast('Copied to clipboard');
    }
  }
}

function myName(): string {
  return nameInput.value.trim() || 'Anonymous';
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

let localStream: MediaStream | null = null;
let room = new MeshRoom();
const sessions = new Map<string, PeerSession>();
const tiles = new Map<string, HTMLDivElement>();
let role: 'host' | 'guest' | null = null;
let screenStream: MediaStream | null = null;

const isRelay = () => role === 'host';

/* ------------------------------------------------------------------ */
/* Local media                                                         */
/* ------------------------------------------------------------------ */

async function enableMedia(): Promise<void> {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    mediaStatus.textContent = 'Camera and microphone are on.';
  } catch (videoErr) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
      mediaStatus.textContent =
        'Camera was unavailable or denied, so you joined audio-only. Check the browser permission icon if this was a mistake.';
      console.warn('Video capture failed, fell back to audio-only:', videoErr);
    } catch {
      localStream = null;
      mediaStatus.textContent =
        'Camera and microphone were both denied. You can still create or open invites, but peers will not see or hear you until you allow access and re-enable media.';
      localBadge.textContent = 'no media';
      return;
    }
  }
  localVideo.srcObject = localStream;
  if (!screenStream) tileLocalVideo.srcObject = localStream;
  const hasVideo = localStream.getVideoTracks().length > 0;
  localBadge.textContent = hasVideo ? 'preview' : 'audio only';
  $<HTMLButtonElement>('toggle-mic').disabled = localStream.getAudioTracks().length === 0;
  $<HTMLButtonElement>('toggle-cam').disabled = !hasVideo;
}

$<HTMLButtonElement>('enable-media').addEventListener('click', () => void enableMedia());

$<HTMLButtonElement>('toggle-mic').addEventListener('click', (ev) => {
  const track = localStream?.getAudioTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  (ev.currentTarget as HTMLButtonElement).textContent = track.enabled ? '🎙️ Mute' : '🔇 Unmute';
});

$<HTMLButtonElement>('toggle-cam').addEventListener('click', (ev) => {
  const track = localStream?.getVideoTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  (ev.currentTarget as HTMLButtonElement).textContent = track.enabled ? '📷 Camera off' : '📷 Camera on';
  localBadge.textContent = track.enabled ? 'preview' : 'camera muted';
});

/* ------------------------------------------------------------------ */
/* Tiles & peer list                                                   */
/* ------------------------------------------------------------------ */

function ensureTile(peerId: string): HTMLDivElement {
  const existing = tiles.get(peerId);
  if (existing) return existing;
  const peer = room.getPeer(peerId);
  const tile = document.createElement('div');
  tile.className = 'tile';
  const video = document.createElement('video');
  video.autoplay = true;
  video.playsInline = true;
  const name = document.createElement('span');
  name.className = 'tile-name';
  name.textContent = peer?.name ?? 'Guest';
  const quality = document.createElement('span');
  quality.className = 'tile-quality';
  quality.dataset.quality = 'unknown';
  quality.textContent = 'connecting…';
  tile.append(video, name, quality);
  tileGrid.appendChild(tile);
  tiles.set(peerId, tile);
  return tile;
}

function removeTile(peerId: string): void {
  const tile = tiles.get(peerId);
  if (tile) {
    const video = tile.querySelector('video');
    if (video) video.srcObject = null;
    tile.remove();
    tiles.delete(peerId);
  }
}

function refreshPeerUi(): void {
  const peers = room.listPeers();
  peerCountEl.textContent =
    room.activeCount === 0 ? 'just you' : `${room.activeCount} guest${room.activeCount === 1 ? '' : 's'}`;
  peerListEl.innerHTML = '';
  for (const peer of peers) {
    const li = document.createElement('li');
    const left = document.createElement('span');
    left.textContent = `${peer.initiatedByUs ? '🎟️' : '🔗'} ${peer.name}`;
    const right = document.createElement('span');
    const q = qualityForRtt(peer.rttMs);
    right.textContent =
      peer.status === 'connected' && peer.rttMs !== null
        ? `${peer.status} · ${Math.round(peer.rttMs)} ms (${q})`
        : peer.status;
    li.append(left, right);
    peerListEl.appendChild(li);

    const tile = tiles.get(peer.id);
    if (tile) {
      const badge = tile.querySelector<HTMLElement>('.tile-quality');
      if (badge) {
        badge.dataset.quality = peer.status === 'connected' ? q : 'unknown';
        badge.textContent =
          peer.status === 'connected' && peer.rttMs !== null ? `${Math.round(peer.rttMs)} ms` : peer.status;
      }
      const nameEl = tile.querySelector<HTMLElement>('.tile-name');
      if (nameEl) nameEl.textContent = peer.name;
    }
  }
  const inCall = sessions.size > 0;
  shareBtn.disabled = !inCall;
  leaveBtn.disabled = !inCall;
  inviteStatus.textContent =
    room.activeCount === 0
      ? 'No pending invites. You can host up to 4 guests.'
      : `${room.activeCount} of 4 guest slots in use.`;
}

/* ------------------------------------------------------------------ */
/* Chat                                                                */
/* ------------------------------------------------------------------ */

function appendChat(envelope: ChatEnvelope, mine: boolean): void {
  chatLog.querySelector('.chat-empty')?.remove();
  const div = document.createElement('div');
  div.className = `chat-msg${mine ? ' mine' : ''}`;
  const who = document.createElement('span');
  who.className = 'who';
  who.textContent = mine ? 'You' : envelope.fromName;
  const body = document.createElement('span');
  body.textContent = envelope.text;
  div.append(who, body);
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function appendSystem(text: string): void {
  chatLog.querySelector('.chat-empty')?.remove();
  const div = document.createElement('div');
  div.className = 'chat-msg system';
  div.textContent = text;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function handleIncomingChat(arrivedOnPeerId: string, raw: ChatEnvelope): void {
  // The session a message arrived on is authoritative for who sent it —
  // the sender's own id for us is meaningless in our room bookkeeping.
  const envelope: ChatEnvelope = { ...raw, fromId: arrivedOnPeerId };
  appendChat(envelope, false);
  // Host relays guest messages to the other guests (mesh behaviour).
  for (const targetId of room.chatTargets(envelope, isRelay())) {
    sessions.get(targetId)?.sendChat(envelope);
  }
}

chatForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = '';
  const envelope: ChatEnvelope = { fromId: 'local', fromName: myName(), text, sentAt: Date.now() };
  appendChat(envelope, true);
  let delivered = 0;
  for (const targetId of room.chatTargets(envelope, isRelay())) {
    if (sessions.get(targetId)?.sendChat(envelope)) delivered++;
  }
  if (sessions.size > 0 && delivered === 0) {
    appendSystem('No peer is connected yet — that message only exists on this device.');
  }
});

/* ------------------------------------------------------------------ */
/* Peer lifecycle                                                      */
/* ------------------------------------------------------------------ */

function cleanupPeer(peerId: string, announce: boolean): void {
  const peer = room.getPeer(peerId);
  sessions.get(peerId)?.close();
  sessions.delete(peerId);
  removeTile(peerId);
  room.removePeer(peerId);
  document.querySelector(`.pending-invite[data-peer="${peerId}"]`)?.remove();
  if (announce && peer) appendSystem(`${peer.name} left the call.`);
  refreshPeerUi();
}

function eventsFor(peerId: string) {
  return {
    onRemoteStream: (stream: MediaStream) => {
      const tile = ensureTile(peerId);
      const video = tile.querySelector('video');
      if (video && video.srcObject !== stream) video.srcObject = stream;
    },
    onChat: (envelope: ChatEnvelope) => handleIncomingChat(peerId, envelope),
    onStatus: (status: PeerStatus) => {
      const was = room.getPeer(peerId)?.status;
      room.setStatus(peerId, status);
      if (status === 'connected' && was !== 'connected') {
        appendSystem(`${room.getPeer(peerId)?.name ?? 'A guest'} joined the call.`);
        toast('Peer connected');
      }
      refreshPeerUi();
      if (status === 'failed') {
        appendSystem('A connection failed (NAT/firewall). It will be removed — create a fresh invite to retry.');
        window.setTimeout(() => cleanupPeer(peerId, false), 1500);
      } else if (status === 'closed') {
        cleanupPeer(peerId, true);
      }
    },
    onChannelOpen: () => refreshPeerUi(),
  };
}

/* ------------------------------------------------------------------ */
/* Host flow                                                           */
/* ------------------------------------------------------------------ */

function renderPendingInvite(peerId: string, code: string): void {
  const link = `${location.origin}${location.pathname}#${code}`;
  const wrap = document.createElement('div');
  wrap.className = 'pending-invite';
  wrap.dataset.peer = peerId;

  const title = document.createElement('h4');
  title.textContent = 'Invite — send one of these to your guest';
  const linkArea = document.createElement('textarea');
  linkArea.rows = 3;
  linkArea.readOnly = true;
  linkArea.value = link;
  const copyLink = document.createElement('button');
  copyLink.type = 'button';
  copyLink.textContent = '📋 Copy invite link';
  copyLink.addEventListener('click', () => void copyText(link, linkArea));
  const copyCode = document.createElement('button');
  copyCode.type = 'button';
  copyCode.textContent = '📋 Copy invite code only';
  copyCode.addEventListener('click', () => void copyText(code, linkArea));

  const responseLabel = document.createElement('label');
  responseLabel.className = 'field';
  responseLabel.textContent = "Then paste the guest's response code here";
  const responseArea = document.createElement('textarea');
  responseArea.rows = 3;
  responseArea.placeholder = 'MM1.… response code from the guest';
  responseLabel.appendChild(responseArea);

  const completeBtn = document.createElement('button');
  completeBtn.type = 'button';
  completeBtn.className = 'primary';
  completeBtn.textContent = 'Complete connection ✓';
  completeBtn.addEventListener('click', () => void completeHandshake(peerId, responseArea.value, wrap));

  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = 'Each invite works for exactly one guest. Create another invite for the next guest.';

  wrap.append(title, linkArea, copyLink, copyCode, responseLabel, completeBtn, hint);
  pendingInvitesEl.appendChild(wrap);
}

async function completeHandshake(peerId: string, responseText: string, wrap: HTMLElement): Promise<void> {
  const session = sessions.get(peerId);
  if (!session) return;
  try {
    const payload = await decodePayload(responseText);
    if (payload.kind !== 'answer') {
      throw new PayloadError('That is an invite (offer) code, not a response (answer) code.');
    }
    room.setName(peerId, payload.name);
    await session.completeWithAnswer(payload.sdp);
    room.setStatus(peerId, 'connecting');
    wrap.remove();
    appendSystem(`Handshake complete — connecting to ${payload.name}…`);
    refreshPeerUi();
  } catch (err) {
    toast(err instanceof Error ? err.message : 'That response code could not be used.');
  }
}

$<HTMLButtonElement>('create-invite').addEventListener('click', async () => {
  if (!room.hasRoomForAnother()) {
    toast('This room is full (4 guests max).');
    return;
  }
  if (role === 'guest') {
    toast('You joined as a guest — only the host can invite more people in this design.');
    return;
  }
  role = 'host';
  const btn = $<HTMLButtonElement>('create-invite');
  btn.disabled = true;
  btn.textContent = 'Gathering network candidates…';
  try {
    const peerId = crypto.randomUUID();
    const session = new PeerSession(eventsFor(peerId));
    sessions.set(peerId, session);
    room.addPeer(peerId, 'Guest', true);
    const sdp = await session.createOfferSdp(localStream);
    const code = await encodePayload({ v: 1, kind: 'offer', sdp, name: myName() });
    renderPendingInvite(peerId, code);
    refreshPeerUi();
  } catch (err) {
    console.error(err);
    toast('Could not create an invite. See the console for details.');
  } finally {
    btn.disabled = false;
    btn.textContent = '➕ Create an invite for a guest';
  }
});

/* ------------------------------------------------------------------ */
/* Guest flow                                                          */
/* ------------------------------------------------------------------ */

$<HTMLButtonElement>('join-btn').addEventListener('click', async () => {
  joinError.hidden = true;
  if (sessions.size > 0) {
    joinError.textContent = 'You are already in a call on this tab. Leave it before joining another.';
    joinError.hidden = false;
    return;
  }
  try {
    const payload = await decodePayload(joinInput.value);
    if (payload.kind !== 'offer') {
      throw new PayloadError('That is a response (answer) code. Paste the host\u2019s invite link or invite code instead.');
    }
    role = 'guest';
    const peerId = crypto.randomUUID();
    const session = new PeerSession(eventsFor(peerId));
    sessions.set(peerId, session);
    room.addPeer(peerId, payload.name, false);
    const answerSdp = await session.answerOfferSdp(payload.sdp, localStream);
    const code = await encodePayload({ v: 1, kind: 'answer', sdp: answerSdp, name: myName() });
    responseCode.value = code;
    joinOutput.hidden = false;
    appendSystem(`Response code generated for ${payload.name}. Send it back to finish joining.`);
    refreshPeerUi();
  } catch (err) {
    joinError.textContent = err instanceof Error ? err.message : 'That invite could not be used.';
    joinError.hidden = false;
  }
});

$<HTMLButtonElement>('copy-response').addEventListener('click', () => {
  void copyText(responseCode.value, responseCode);
});

/* ------------------------------------------------------------------ */
/* Screen sharing                                                      */
/* ------------------------------------------------------------------ */

async function stopScreenShare(): Promise<void> {
  if (!screenStream) return;
  screenStream.getTracks().forEach((t) => t.stop());
  screenStream = null;
  const cameraTrack = localStream?.getVideoTracks()[0] ?? null;
  await Promise.all([...sessions.values()].map((s) => s.setVideoTrack(cameraTrack).catch(() => undefined)));
  tileLocalVideo.srcObject = localStream;
  shareBtn.textContent = '🖥️ Share screen';
}

shareBtn.addEventListener('click', async () => {
  if (screenStream) {
    await stopScreenShare();
    return;
  }
  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    const track = screenStream.getVideoTracks()[0];
    if (!track) throw new Error('No screen track was shared.');
    track.addEventListener('ended', () => void stopScreenShare());
    await Promise.all([...sessions.values()].map((s) => s.setVideoTrack(track).catch(() => undefined)));
    tileLocalVideo.srcObject = screenStream;
    shareBtn.textContent = '🛑 Stop sharing';
  } catch {
    toast('Screen sharing was cancelled or is unavailable.');
    screenStream = null;
  }
});

/* ------------------------------------------------------------------ */
/* Leaving                                                             */
/* ------------------------------------------------------------------ */

leaveBtn.addEventListener('click', () => {
  void stopScreenShare();
  for (const peerId of [...sessions.keys()]) cleanupPeer(peerId, false);
  room = new MeshRoom();
  role = null;
  pendingInvitesEl.innerHTML = '';
  joinOutput.hidden = true;
  joinInput.value = '';
  appendSystem('You left the call.');
  refreshPeerUi();
});

/* ------------------------------------------------------------------ */
/* Quality polling                                                     */
/* ------------------------------------------------------------------ */

window.setInterval(() => {
  sessions.forEach((session, peerId) => {
    void session.getRttMs().then((rtt) => {
      if (sessions.has(peerId)) {
        room.setRtt(peerId, rtt);
        refreshPeerUi();
      }
    });
  });
}, 2000);

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

const savedName = localStorage.getItem('meshmeet-name');
if (savedName) nameInput.value = savedName;
nameInput.addEventListener('change', () => localStorage.setItem('meshmeet-name', nameInput.value));

if (location.hash.length > 8) {
  joinInput.value = location.href;
  toast('Invite link detected — press “Generate my response code”.');
}

refreshPeerUi();
