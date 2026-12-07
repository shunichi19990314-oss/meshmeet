import { describe, expect, it } from 'vitest';
import {
  CODE_PREFIX,
  MAX_CODE_LENGTH,
  PayloadError,
  decodePayload,
  encodePayload,
  extractCode,
  validatePayloadShape,
  type SignalPayload,
} from '../src/sdpPayload';

const SAMPLE_SDP = [
  'v=0',
  'o=- 4611733059467531384 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0 1',
  'a=extmap-allow-mixed',
  'a=msid-semantic: WMS stream-id',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111 63 103 104 9 0 8 106 105 13 110 112 113 126',
  'c=IN IP4 0.0.0.0',
  'a=rtcp:9 IN IP4 0.0.0.0',
  'a=ice-ufrag:abcd',
  'a=ice-pwd:abcdefghijklmnopqrstuvwx',
  'a=ice-options:trickle',
  'a=fingerprint:sha-256 AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
  'a=setup:actpass',
  'a=candidate:1 1 udp 2113937151 192.168.1.10 54321 typ host generation 0',
  'a=candidate:2 1 udp 1677729535 203.0.113.7 64321 typ srflx raddr 192.168.1.10 rport 54321 generation 0',
  'a=rtpmap:111 opus/48000/2',
  'm=video 9 UDP/TLS/RTP/SAVPF 96 97 98 99 100 101 127',
  'a=rtpmap:96 VP8/90000',
  'a=rtpmap:97 rtx/90000',
  'a=ssrc:1234567890 cname:some-cname-value',
  'a=ssrc:1234567890 msid:stream-id video-track-id',
].join('\r\n');

const offer: SignalPayload = { v: 1, kind: 'offer', sdp: SAMPLE_SDP, name: 'Host Hannah' };
const answer: SignalPayload = { v: 1, kind: 'answer', sdp: SAMPLE_SDP, name: 'Guest Gus' };

describe('encode/decode round-trip', () => {
  it('round-trips an offer payload exactly', async () => {
    const code = await encodePayload(offer);
    expect(code.startsWith(CODE_PREFIX)).toBe(true);
    const decoded = await decodePayload(code);
    expect(decoded).toEqual(offer);
  });

  it('round-trips an answer payload exactly', async () => {
    const code = await encodePayload(answer);
    const decoded = await decodePayload(code);
    expect(decoded).toEqual(answer);
  });

  it('compresses repetitive SDP (code is much shorter than the raw JSON)', async () => {
    const code = await encodePayload(offer);
    expect(code.length).toBeLessThan(JSON.stringify(offer).length);
  });

  it('produces URL-safe output only', async () => {
    const code = await encodePayload(offer);
    expect(code).toMatch(/^MM1\.[A-Za-z0-9_-]+$/);
  });

  it('decodes a code pasted inside a full invite URL', async () => {
    const code = await encodePayload(offer);
    const url = `https://example.github.io/meshmeet/#${code}`;
    expect(await decodePayload(url)).toEqual(offer);
  });
});

describe('extractCode', () => {
  it('returns bare codes unchanged', () => {
    expect(extractCode('MM1.abc_DEF-123')).toBe('MM1.abc_DEF-123');
  });

  it('extracts the fragment from a URL', () => {
    expect(extractCode('https://x.example/app/#MM1.abc')).toBe('MM1.abc');
  });

  it('extracts from an invite= fragment', () => {
    expect(extractCode('https://x.example/app/#invite=MM1.abc')).toBe('MM1.abc');
  });

  it('trims surrounding whitespace', () => {
    expect(extractCode('  MM1.abc \n')).toBe('MM1.abc');
  });
});

describe('decodePayload rejects bad input', () => {
  it('rejects empty input', async () => {
    await expect(decodePayload('')).rejects.toBeInstanceOf(PayloadError);
  });

  it('rejects codes without the prefix', async () => {
    await expect(decodePayload('hello world')).rejects.toBeInstanceOf(PayloadError);
  });

  it('rejects invalid base64 after the prefix', async () => {
    await expect(decodePayload('MM1.!!!not-base64!!!')).rejects.toBeInstanceOf(PayloadError);
  });

  it('rejects valid base64 that is not gzip data', async () => {
    const raw = new TextEncoder().encode('plain text, definitely not gzip');
    let binary = '';
    raw.forEach((b) => {
      binary += String.fromCharCode(b);
    });
    const notGzip = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await expect(decodePayload(`MM1.${notGzip}`)).rejects.toBeInstanceOf(PayloadError);
  });

  it('rejects a truncated genuine code', async () => {
    const code = await encodePayload(offer);
    const truncated = code.slice(0, Math.floor(code.length / 2));
    await expect(decodePayload(truncated)).rejects.toBeInstanceOf(PayloadError);
  });

  it('rejects oversized codes before decoding', async () => {
    const huge = CODE_PREFIX + 'A'.repeat(MAX_CODE_LENGTH);
    await expect(decodePayload(huge)).rejects.toBeInstanceOf(PayloadError);
  });
});

describe('validatePayloadShape', () => {
  it('accepts a well-formed payload', () => {
    expect(validatePayloadShape(offer)).toEqual(offer);
  });

  it.each([
    ['null', null],
    ['a string', 'nope'],
    ['wrong version', { ...offer, v: 2 }],
    ['wrong kind', { ...offer, kind: 'bye' }],
    ['sdp not starting with v=0', { ...offer, sdp: 'garbage' }],
    ['missing name', { ...offer, name: '' }],
    ['name too long', { ...offer, name: 'x'.repeat(65) }],
  ])('rejects %s', (_label, value) => {
    expect(() => validatePayloadShape(value)).toThrow(PayloadError);
  });
});
