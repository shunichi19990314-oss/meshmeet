/**
 * Signaling payload codec.
 *
 * MeshMeet has no signaling server, so the full WebRTC session description
 * (SDP, including ICE candidates gathered up-front) is compressed with the
 * built-in CompressionStream API (gzip) and encoded as base64url text.
 * The resulting code can travel in a URL fragment or be copy-pasted.
 */

export interface SignalPayload {
  v: 1;
  kind: 'offer' | 'answer';
  /** Full SDP text (ICE candidates already embedded). */
  sdp: string;
  /** Display name of the sender, so tiles can be labelled before media flows. */
  name: string;
}

/** Codes are prefixed so users (and the app) can recognise them at a glance. */
export const CODE_PREFIX = 'MM1.';

/** Refuse absurdly large codes before doing any work (DoS / paste mistakes). */
export const MAX_CODE_LENGTH = 262_144;
/** A gathered SDP for a handful of tracks is a few KB; 128 KB is generous. */
export const MAX_SDP_LENGTH = 131_072;

export class PayloadError extends Error {
  /**
   * Optional i18n dictionary key (see src/i18n.ts) so the UI can show this
   * error in the user's language. The English `message` remains the fallback.
   */
  readonly messageKey?: string;

  constructor(message: string, messageKey?: string) {
    super(message);
    this.name = 'PayloadError';
    this.messageKey = messageKey;
  }
}

/* ------------------------------------------------------------------ */
/* base64url helpers (browser + Node, no Buffer dependency)            */
/* ------------------------------------------------------------------ */

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new PayloadError('That code is not valid base64 — it may be truncated or corrupted.', 'errBadBase64');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/* ------------------------------------------------------------------ */
/* gzip via CompressionStream                                          */
/* ------------------------------------------------------------------ */

async function pipeThrough(
  input: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const writing = (async () => {
    await writer.write(input as BufferSource);
    await writer.close();
  })();
  // If the transform fails (e.g. corrupt gzip data), the read side rejects
  // first; swallow the writer's resulting broken-pipe rejection so it does
  // not surface as an unhandled error — the read error is the real one.
  writing.catch(() => undefined);
  const buffer = await new Response(stream.readable).arrayBuffer();
  await writing;
  return new Uint8Array(buffer);
}

export async function gzipCompress(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new PayloadError('This browser does not support CompressionStream, which MeshMeet needs to shrink invite codes.', 'errNoCompression');
  }
  return pipeThrough(data, new CompressionStream('gzip'));
}

export async function gzipDecompress(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new PayloadError('This browser does not support DecompressionStream, which MeshMeet needs to read invite codes.', 'errNoDecompression');
  }
  try {
    return await pipeThrough(data, new DecompressionStream('gzip'));
  } catch {
    throw new PayloadError('That code could not be decompressed — it is not a complete MeshMeet code.', 'errBadGzip');
  }
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export function validatePayloadShape(raw: unknown): SignalPayload {
  if (typeof raw !== 'object' || raw === null) {
    throw new PayloadError('That code does not contain a MeshMeet payload.', 'errNoPayload');
  }
  const p = raw as Record<string, unknown>;
  if (p.v !== 1) {
    throw new PayloadError('That code is from an unsupported MeshMeet version.', 'errBadVersion');
  }
  if (p.kind !== 'offer' && p.kind !== 'answer') {
    throw new PayloadError('That code is missing its offer/answer type.', 'errBadKind');
  }
  if (typeof p.sdp !== 'string' || !p.sdp.startsWith('v=0')) {
    throw new PayloadError('That code does not contain a valid session description (SDP).', 'errBadSdp');
  }
  if (p.sdp.length > MAX_SDP_LENGTH) {
    throw new PayloadError('That session description is implausibly large and was rejected.', 'errSdpTooLarge');
  }
  if (typeof p.name !== 'string' || p.name.length === 0 || p.name.length > 64) {
    throw new PayloadError('That code has a missing or invalid display name.', 'errBadName');
  }
  return { v: 1, kind: p.kind, sdp: p.sdp, name: p.name };
}

export async function encodePayload(payload: SignalPayload): Promise<string> {
  validatePayloadShape(payload);
  const json = JSON.stringify(payload);
  const compressed = await gzipCompress(new TextEncoder().encode(json));
  const code = CODE_PREFIX + bytesToBase64Url(compressed);
  if (code.length > MAX_CODE_LENGTH) {
    throw new PayloadError('The generated invite code is unexpectedly large and was not produced.', 'errCodeTooLarge');
  }
  return code;
}

/** Accepts a bare code, or a full invite URL whose fragment carries the code. */
export function extractCode(input: string): string {
  const trimmed = input.trim();
  const hashIndex = trimmed.indexOf('#');
  const candidate = hashIndex >= 0 ? trimmed.slice(hashIndex + 1) : trimmed;
  // Also tolerate `invite=<code>` style fragments.
  const eq = candidate.indexOf('=');
  const value = candidate.startsWith(CODE_PREFIX)
    ? candidate
    : eq >= 0
      ? candidate.slice(eq + 1)
      : candidate;
  return decodeURIComponent(value).trim();
}

export async function decodePayload(input: string): Promise<SignalPayload> {
  const code = extractCode(input);
  if (code.length === 0) {
    throw new PayloadError('No code was provided.', 'errNoCode');
  }
  if (code.length > MAX_CODE_LENGTH) {
    throw new PayloadError('That code is far too long to be a MeshMeet code.', 'errTooLong');
  }
  if (!code.startsWith(CODE_PREFIX)) {
    throw new PayloadError(`That does not look like a MeshMeet code (codes start with "${CODE_PREFIX}").`, 'errNotMeshmeet');
  }
  const compressed = base64UrlToBytes(code.slice(CODE_PREFIX.length));
  const jsonBytes = await gzipDecompress(compressed);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(jsonBytes));
  } catch {
    throw new PayloadError('That code decompressed but its contents are not readable JSON.', 'errBadJson');
  }
  return validatePayloadShape(parsed);
}
