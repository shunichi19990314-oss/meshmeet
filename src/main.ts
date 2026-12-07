import './style.css';
import { CODE_PREFIX, decodePayload, encodePayload, extractCode, PayloadError } from './sdpPayload';
import { MeshRoom, qualityForRtt, type ChatEnvelope, type PeerStatus } from './meshLogic';
import { PeerSession, fetchIceServers } from './peer';
import { getLang, setLang, t, type I18nKey } from './i18n';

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
const langToggle = $<HTMLButtonElement>('lang-toggle');
const createInviteBtn = $<HTMLButtonElement>('create-invite');
const micBtn = $<HTMLButtonElement>('toggle-mic');
const camBtn = $<HTMLButtonElement>('toggle-cam');
const localTileName = $<HTMLSpanElement>('local-tile-name');
const localTileQuality = $<HTMLSpanElement>('local-tile-quality');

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
    toast(t('copied'));
  } catch {
    if (textarea) {
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
      toast(t('copied'));
    }
  }
}

function myName(): string {
  return nameInput.value.trim() || t('anonymous');
}

/** Localised text for an error: payload errors carry an i18n key. */
function describeError(err: unknown, fallback: I18nKey): string {
  if (err instanceof PayloadError) {
    return err.messageKey ? t(err.messageKey as I18nKey) : err.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return t(fallback);
}

function statusLabel(status: PeerStatus): string {
  return t(`status.${status}` as I18nKey);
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

/** Which media-status message applies right now (re-rendered on language change). */
let mediaState: I18nKey = 'mediaOff';
/** Which local-preview badge applies right now. */
let badgeKey: I18nKey = 'badgeCameraOff';

const isRelay = () => role === 'host';

/**
 * ICE servers are resolved once, lazily: the /api/turn fetch (TURN relay
 * credentials on the Railway deployment) must not block page load, and the
 * result is shared by every peer session in this tab.
 */
let iceServersPromise: Promise<RTCIceServer[]> | null = null;
function loadIceServers(): Promise<RTCIceServer[]> {
  iceServersPromise ??= fetchIceServers();
  return iceServersPromise;
}

/* ------------------------------------------------------------------ */
/* Local media                                                         */
/* ------------------------------------------------------------------ */

function renderMediaStatus(): void {
  mediaStatus.textContent = t(mediaState);
}

function renderBadge(): void {
  localBadge.textContent = t(badgeKey);
}

function updateMediaButtons(): void {
  const audio = localStream?.getAudioTracks()[0];
  const video = localStream?.getVideoTracks()[0];
  micBtn.textContent = audio && !audio.enabled ? t('unmute') : t('mute');
  camBtn.textContent = video && !video.enabled ? t('camOn') : t('camOff');
}

async function enableMedia(): Promise<void> {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    mediaState = 'mediaOn';
  } catch (videoErr) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
      mediaState = 'mediaAudioOnly';
      console.warn('Video capture failed, fell back to audio-only:', videoErr);
    } catch {
      localStream = null;
      mediaState = 'mediaDenied';
      badgeKey = 'badgeNoMedia';
      renderMediaStatus();
      renderBadge();
      return;
    }
  }
  renderMediaStatus();
  localVideo.srcObject = localStream;
  if (!screenStream) tileLocalVideo.srcObject = localStream;
  const hasVideo = localStream.getVideoTracks().length > 0;
  badgeKey = hasVideo ? 'badgePreview' : 'badgeAudioOnly';
  renderBadge();
  micBtn.disabled = localStream.getAudioTracks().length === 0;
  camBtn.disabled = !hasVideo;
  updateMediaButtons();
}

$<HTMLButtonElement>('enable-media').addEventListener('click', () => void enableMedia());

micBtn.addEventListener('click', () => {
  const track = localStream?.getAudioTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  updateMediaButtons();
});

camBtn.addEventListener('click', () => {
  const track = localStream?.getVideoTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  badgeKey = track.enabled ? 'badgePreview' : 'badgeCameraMuted';
  renderBadge();
  updateMediaButtons();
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
  name.textContent = peer?.name ?? t('guestFallback');
  const quality = document.createElement('span');
  quality.className = 'tile-quality';
  quality.dataset.quality = 'unknown';
  quality.textContent = t('connectingEllipsis');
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
    room.activeCount === 0
      ? t('justYou')
      : room.activeCount === 1
        ? t('guestsOne')
        : t('guestsMany', { n: room.activeCount });
  peerListEl.innerHTML = '';
  for (const peer of peers) {
    const li = document.createElement('li');
    const left = document.createElement('span');
    left.textContent = `${peer.initiatedByUs ? '🎟️' : '🔗'} ${peer.name}`;
    const right = document.createElement('span');
    const q = qualityForRtt(peer.rttMs);
    right.textContent =
      peer.status === 'connected' && peer.rttMs !== null
        ? `${statusLabel(peer.status)} · ${Math.round(peer.rttMs)} ms (${t(`quality.${q}` as I18nKey)})`
        : statusLabel(peer.status);
    li.append(left, right);
    peerListEl.appendChild(li);

    const tile = tiles.get(peer.id);
    if (tile) {
      const badge = tile.querySelector<HTMLElement>('.tile-quality');
      if (badge) {
        badge.dataset.quality = peer.status === 'connected' ? q : 'unknown';
        badge.textContent =
          peer.status === 'connected' && peer.rttMs !== null
            ? `${Math.round(peer.rttMs)} ms`
            : statusLabel(peer.status);
      }
      const nameEl = tile.querySelector<HTMLElement>('.tile-name');
      if (nameEl) nameEl.textContent = peer.name;
    }
  }
  const inCall = sessions.size > 0;
  shareBtn.disabled = !inCall;
  leaveBtn.disabled = !inCall;
  inviteStatus.textContent =
    room.activeCount === 0 ? t('inviteNone') : t('inviteSlots', { n: room.activeCount });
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
  who.textContent = mine ? t('you') : envelope.fromName;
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
    appendSystem(t('sysNoPeer'));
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
  if (announce && peer) appendSystem(t('sysLeft', { name: peer.name }));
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
        appendSystem(t('sysJoined', { name: room.getPeer(peerId)?.name ?? t('guestFallback') }));
        toast(t('peerConnected'));
      }
      refreshPeerUi();
      if (status === 'failed') {
        appendSystem(t('sysConnFailed'));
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
  title.textContent = t('invitePanelTitle');
  const linkArea = document.createElement('textarea');
  linkArea.rows = 3;
  linkArea.readOnly = true;
  linkArea.value = link;
  const copyLink = document.createElement('button');
  copyLink.type = 'button';
  copyLink.textContent = t('copyInviteLink');
  copyLink.addEventListener('click', () => void copyText(link, linkArea));
  const copyCode = document.createElement('button');
  copyCode.type = 'button';
  copyCode.textContent = t('copyInviteCode');
  copyCode.addEventListener('click', () => void copyText(code, linkArea));

  const responseLabel = document.createElement('label');
  responseLabel.className = 'field';
  responseLabel.textContent = t('pasteResponseLabel');
  const responseArea = document.createElement('textarea');
  responseArea.rows = 3;
  responseArea.placeholder = t('responsePlaceholder');
  responseLabel.appendChild(responseArea);

  const completeBtn = document.createElement('button');
  completeBtn.type = 'button';
  completeBtn.className = 'primary';
  completeBtn.textContent = t('completeConnection');
  completeBtn.addEventListener('click', () => void completeHandshake(peerId, responseArea.value, wrap));

  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = t('inviteHint');

  wrap.append(title, linkArea, copyLink, copyCode, responseLabel, completeBtn, hint);
  pendingInvitesEl.appendChild(wrap);
}

async function completeHandshake(peerId: string, responseText: string, wrap: HTMLElement): Promise<void> {
  const session = sessions.get(peerId);
  if (!session) return;
  try {
    const payload = await decodePayload(responseText);
    if (payload.kind !== 'answer') {
      throw new PayloadError(
        'That is an invite (offer) code, not a response (answer) code.',
        'wrongCodeAnswer',
      );
    }
    room.setName(peerId, payload.name);
    await session.completeWithAnswer(payload.sdp);
    room.setStatus(peerId, 'connecting');
    wrap.remove();
    appendSystem(t('sysHandshake', { name: payload.name }));
    refreshPeerUi();
  } catch (err) {
    toast(describeError(err, 'responseUnusable'));
  }
}

createInviteBtn.addEventListener('click', async () => {
  if (!room.hasRoomForAnother()) {
    toast(t('roomFull'));
    return;
  }
  if (role === 'guest') {
    toast(t('guestCannotInvite'));
    return;
  }
  role = 'host';
  createInviteBtn.disabled = true;
  createInviteBtn.textContent = t('gathering');
  try {
    const peerId = crypto.randomUUID();
    const session = new PeerSession(eventsFor(peerId), await loadIceServers());
    sessions.set(peerId, session);
    room.addPeer(peerId, t('guestFallback'), true);
    const sdp = await session.createOfferSdp(localStream);
    const code = await encodePayload({ v: 1, kind: 'offer', sdp, name: myName() });
    renderPendingInvite(peerId, code);
    refreshPeerUi();
  } catch (err) {
    console.error(err);
    toast(t('inviteCreateFailed'));
  } finally {
    createInviteBtn.disabled = false;
    createInviteBtn.textContent = t('createInvite');
  }
});

/* ------------------------------------------------------------------ */
/* Guest flow                                                          */
/* ------------------------------------------------------------------ */

$<HTMLButtonElement>('join-btn').addEventListener('click', async () => {
  joinError.hidden = true;
  if (sessions.size > 0) {
    joinError.textContent = t('alreadyInCall');
    joinError.hidden = false;
    return;
  }
  try {
    const payload = await decodePayload(joinInput.value);
    if (payload.kind !== 'offer') {
      throw new PayloadError(
        'That is a response (answer) code. Paste the host’s invite link or invite code instead.',
        'wrongCodeOffer',
      );
    }
    role = 'guest';
    const peerId = crypto.randomUUID();
    const session = new PeerSession(eventsFor(peerId), await loadIceServers());
    sessions.set(peerId, session);
    room.addPeer(peerId, payload.name, false);
    const answerSdp = await session.answerOfferSdp(payload.sdp, localStream);
    const code = await encodePayload({ v: 1, kind: 'answer', sdp: answerSdp, name: myName() });
    responseCode.value = code;
    joinOutput.hidden = false;
    appendSystem(t('sysResponseFor', { name: payload.name }));
    refreshPeerUi();
  } catch (err) {
    joinError.textContent = describeError(err, 'inviteUnusable');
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
  shareBtn.textContent = t('shareScreen');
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
    shareBtn.textContent = t('stopSharing');
  } catch {
    toast(t('screenShareCancelled'));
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
  appendSystem(t('sysYouLeft'));
  refreshPeerUi();
});

/* ------------------------------------------------------------------ */
/* Language                                                            */
/* ------------------------------------------------------------------ */

function applyLanguage(): void {
  const lang = getLang();
  document.documentElement.lang = lang;
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n as I18nKey);
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml as I18nKey);
  });
  document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-i18n-ph]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPh as I18nKey);
  });
  langToggle.textContent = lang === 'ja' ? 'English' : '日本語';
  localTileName.textContent = t('you');
  localTileQuality.textContent = t('localLabel');
  renderMediaStatus();
  renderBadge();
  updateMediaButtons();
  shareBtn.textContent = screenStream ? t('stopSharing') : t('shareScreen');
  if (!createInviteBtn.disabled) createInviteBtn.textContent = t('createInvite');
  refreshPeerUi();
}

langToggle.addEventListener('click', () => {
  setLang(getLang() === 'ja' ? 'en' : 'ja');
  applyLanguage();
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

/**
 * Invite links carry the code in the URL fragment. Fill the Join box with
 * the bare code itself (not the whole URL) so "Generate my response code"
 * works immediately — and keep doing so if the fragment changes while the
 * page is open (e.g. the user pastes a link into an already-open tab).
 */
function applyInviteFromHash(): void {
  if (location.hash.length <= 8) return;
  let code: string;
  try {
    code = extractCode(location.hash);
  } catch {
    return;
  }
  if (!code.startsWith(CODE_PREFIX) || code.length <= CODE_PREFIX.length) return;
  if (joinInput.value.trim() === code) return;
  joinInput.value = code;
  toast(t('inviteDetected'));
}

window.addEventListener('hashchange', applyInviteFromHash);

applyLanguage();
applyInviteFromHash();
refreshPeerUi();
