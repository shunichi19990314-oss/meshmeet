# MeshMeet

**Serverless P2P video meetings that run entirely in your browser — there is no signaling server at all.**

🔗 **Live demo:** https://shunichi19990314-oss.github.io/meshmeet/
🚂 **Also on Railway:** https://meshhmeet-production.up.railway.app/ (same static build, served from a Docker image)

Every video meeting normally needs a signaling server whose only job is to
introduce the participants to each other (exchanging WebRTC "SDP" session
descriptions). MeshMeet deletes that server: the SDP is compressed with the
browser's built-in `CompressionStream` (gzip), encoded as base64url, and
carried inside the invite itself — as a link you can send over any chat app,
or as a copy-paste code. Media then flows directly between browsers over
standard WebRTC, encrypted with DTLS-SRTP.

No accounts. No backend. No tracking. When the tab closes, the meeting is gone.

## How the handshake works

Because there is no server to relay messages, the two sides exchange two
codes manually. It is the classic "manual signaling" pattern, packaged into a
guided 3-step flow:

```
  HOST                                   GUEST
  ────                                   ─────
  1. Create invite ──► offer SDP ──► compressed code
                          │
            send the invite link/code over chat, email, …
                          │
                          ▼
                                       2. Open invite ──► answer SDP
                                          compressed response code
                          │
            host pastes the response code
                          ▼
  3. Peers connect directly (ICE) ═══ media + data channels ═══
```

Details that make this work:

- **No trickle ICE.** Each side waits for ICE gathering to *complete* before
  producing its code, so a single code contains the full SDP including all
  ICE candidates. One code per direction is all you ever exchange.
- **Codes are self-describing.** They are prefixed with `MM1.` and carry a
  versioned JSON payload (`offer`/`answer`, SDP, display name), gzip-compressed
  and base64url-encoded. Malformed, truncated, or oversized codes are rejected
  with a plain-language error.
- **One invite per guest.** An SDP offer can be answered exactly once, so the
  host creates a fresh invite for each guest (up to 4).

## Features

- 📹 **Video & audio calls** with local preview, mute and camera toggles, and
  graceful fallbacks (audio-only if the camera is denied; clear messaging if
  both are denied).
- 👥 **Multi-party rooms** — host up to **4 guests**; each guest gets a video
  tile and an entry in the peer list.
- 🖥️ **Screen sharing** — share your screen to all peers with a single
  `replaceTrack` (no renegotiation); stopping restores your camera.
- 💬 **Text chat** over WebRTC data channels. The host relays guest messages
  to the other guests, so chat behaves like a group chat even though each
  handshake is pairwise. Nothing is stored anywhere.
- 📶 **Per-peer quality indicator** — live round-trip time from `getStats()`,
  classified as good / fair / poor, shown on each tile and in the peer list.
- 🧹 **Clean lifecycle** — failed or closed connections are torn down, tiles
  and slots are freed, and leaving the call closes every session.
- 🌐 **English / Japanese UI** — the whole interface is available in English
  and Japanese (日本語). The language follows your browser by default and can
  be switched any time with the toggle in the header; your choice is
  remembered.
- 🔁 **TURN relay on the Railway deployment** — when a direct path is
  impossible (symmetric NAT, UDP-blocking networks), the Railway deployment
  can relay media through Cloudflare TURN. See "NATs and TURN" below.
- 🔒 **Private by construction** — there is no server to log calls, store
  chats, or leak meeting metadata. The static site itself is just files.

## Limits — please read

- **Room size:** the practical cap is 4 guests. Every additional peer costs
  the host one full uplink copy of every stream; beyond a handful of
  participants a mesh stops being fun on typical home connections.
- **Topology:** handshakes are pairwise (host ↔ guest). Guests see the host;
  the host sees everyone, and chat is relayed by the host so the conversation
  is shared. A full any-to-any video mesh would need every pair of guests to
  exchange codes with each other too.
- **NATs and TURN:** by itself MeshMeet ships with public **STUN** servers
  only. If a participant sits behind a *symmetric NAT* or a strict corporate
  firewall, the peers may never find a path to each other — that combination
  needs a **TURN** relay. Two ways to get one:

  - **Railway deployment (built in):** the Node server (`server.js`) exposes
    `GET /api/turn`. When the `TURN_KEY_ID` and `TURN_API_TOKEN` environment
    variables are set, it asks **Cloudflare Realtime TURN** for short-lived
    (24 h) relay credentials and hands them to the browser, which then uses
    them automatically — no user action needed. Credentials are cached
    server-side for about an hour and never exposed anywhere else. Without
    the env vars, `/api/turn` simply returns the default STUN servers.
  - **GitHub Pages stays STUN-only:** there is no server there to hold the
    TURN API token, so `/api/turn` does not exist and the app silently falls
    back to STUN.

  To use your own TURN server instead, set the ICE servers before the
  app loads:

  ```html
  <script>
    window.MESHMEET_ICE_SERVERS = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'turn:turn.example.com:3478', username: 'me', credential: 'secret' },
    ];
  </script>
  ```

  or edit `DEFAULT_ICE_SERVERS` in `src/peer.ts`. (With TURN, media is relayed
  by *your* server — it is still end-to-end encrypted, but it is no longer
  strictly "no server".)
- **Permissions:** camera/microphone and WebRTC require a secure context
  (HTTPS or `localhost`). GitHub Pages and any static HTTPS host qualify.
- Invite codes are **bearer tokens for one handshake**: anyone holding a
  response code can complete that one connection. Share them over a channel
  you trust, like you would a meeting link.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:5173
```

Open the page in two different browsers (or a browser and a phone on the same
network via a tunnel) and walk through the 3-step handshake.

```bash
npm test           # unit tests: payload codec + room/chat routing logic
npm run build      # type-check (strict) and produce dist/
```

## Deploy

MeshMeet is a static site — drop `dist/` on any static host. This repository
ships a GitHub Actions workflow (`.github/workflows/pages.yml`) that runs the
tests, builds, and deploys to **GitHub Pages** on every push to `main`.

## Tech

- TypeScript (strict) + Vite, **zero runtime dependencies**
- WebRTC: `RTCPeerConnection`, `getUserMedia`, `getDisplayMedia`, `getStats`
- `CompressionStream` / `DecompressionStream` for the invite codec
- Plain CSS, dark responsive UI, no framework
- Vitest unit tests for the payload codec and the room state logic
  (`src/meshLogic.ts` is deliberately free of DOM/RTC code so it can be
  tested in Node)

## Privacy

- Media and chat flow directly between participants' browsers (DTLS-SRTP /
  DTLS-encrypted data channels). No media or messages pass through — or are
  stored on — any server run by this project, because there is none.
- The only third-party requests are to the configured STUN servers, which
  learn your public IP address (that is how STUN works) but see no media,
  no chat content, and no meeting data. On the Railway deployment the
  browser additionally fetches ICE configuration from the server's own
  `/api/turn`; when TURN relaying kicks in, media passes through Cloudflare
  TURN relays — still DTLS-SRTP encrypted end to end, so the relay sees
  ciphertext and routing metadata only.
- Display names are stored only in your browser's `localStorage`.

## License

MIT — see [LICENSE](LICENSE). Copyright © 2026 The MeshMeet Contributors.
