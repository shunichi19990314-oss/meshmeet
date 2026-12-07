/**
 * Tiny built-in i18n for MeshMeet: English + Japanese, no dependencies.
 *
 * - Every user-visible string in the UI lives in the dictionaries below.
 * - The language is chosen from localStorage (`meshmeet-lang`) if the user
 *   picked one before, otherwise from `navigator.language` (Japanese
 *   browsers get Japanese), and can be switched with the header toggle.
 * - `t(key, { name: '…' })` substitutes `{name}`-style placeholders.
 */

export type Lang = 'en' | 'ja';

const en = {
  /* Header */
  taglineHtml:
    'Video meetings with <strong>no server at all</strong> — the invite <em>is</em> the signaling.',

  /* Setup card */
  yourPreview: 'Your preview',
  badgeCameraOff: 'camera off',
  badgeNoMedia: 'no media',
  badgePreview: 'preview',
  badgeAudioOnly: 'audio only',
  badgeCameraMuted: 'camera muted',
  displayName: 'Display name',
  namePlaceholder: 'e.g. Alex',
  enableMedia: 'Enable camera & mic',
  mute: '🎙️ Mute',
  unmute: '🔇 Unmute',
  camOff: '📷 Camera off',
  camOn: '📷 Camera on',
  mediaOff: 'Media is off. You can still look around, but enable it before joining a call.',
  mediaOn: 'Camera and microphone are on.',
  mediaAudioOnly:
    'Camera was unavailable or denied, so you joined audio-only. Check the browser permission icon if this was a mistake.',
  mediaDenied:
    'Camera and microphone were both denied. You can still create or open invites, but peers will not see or hear you until you allow access and re-enable media.',

  /* Lobby / handshake */
  handshakeTitle: 'Start or join — the 3-step handshake',
  step1Html: '<strong>Host</strong> creates an invite code (one per guest).',
  step2Html: '<strong>Guest</strong> opens it and gets a response code.',
  step3Html: '<strong>Host</strong> pastes the response — you are connected, peer to peer.',
  hostTitle: 'Host a meeting',
  createInvite: '➕ Create an invite for a guest',
  gathering: 'Gathering network candidates…',
  inviteNone: 'No pending invites. You can host up to 4 guests.',
  inviteSlots: '{n} of 4 guest slots in use.',
  joinTitle: 'Join a meeting',
  joinLabel: 'Paste an invite link or code',
  joinPlaceholder: 'https://…#MM1.…  or just the MM1.… code',
  joinButton: 'Generate my response code →',
  responseLabel: 'Send this response code back to the host',
  copyResponse: '📋 Copy response code',
  responseHint: 'The host pastes it to finish connecting you. Keep this tab open.',

  /* Pending invite panel (host) */
  invitePanelTitle: 'Invite — send one of these to your guest',
  copyInviteLink: '📋 Copy invite link',
  copyInviteCode: '📋 Copy invite code only',
  pasteResponseLabel: "Then paste the guest's response code here",
  responsePlaceholder: 'MM1.… response code from the guest',
  completeConnection: 'Complete connection ✓',
  inviteHint: 'Each invite works for exactly one guest. Create another invite for the next guest.',

  /* Call card */
  inCall: 'In call',
  justYou: 'just you',
  guestsOne: '1 guest',
  guestsMany: '{n} guests',
  shareScreen: '🖥️ Share screen',
  stopSharing: '🛑 Stop sharing',
  leave: 'Leave',
  you: 'You',
  localLabel: 'local',
  connectingEllipsis: 'connecting…',
  'status.invited': 'invited',
  'status.connecting': 'connecting',
  'status.connected': 'connected',
  'status.disconnected': 'disconnected',
  'status.failed': 'failed',
  'status.closed': 'closed',
  guestFallback: 'Guest',
  anonymous: 'Anonymous',
  'quality.good': 'good',
  'quality.fair': 'fair',
  'quality.poor': 'poor',
  'quality.unknown': 'unknown',

  /* Chat */
  chatTitle: 'Chat',
  chatEmpty: 'Messages travel over the encrypted data channels — there is no server to store them.',
  chatPlaceholder: 'Type a message…',
  send: 'Send',
  sysJoined: '{name} joined the call.',
  sysLeft: '{name} left the call.',
  sysConnFailed:
    'A connection failed (NAT/firewall). It will be removed — create a fresh invite to retry.',
  sysNoPeer: 'No peer is connected yet — that message only exists on this device.',
  sysHandshake: 'Handshake complete — connecting to {name}…',
  sysResponseFor: 'Response code generated for {name}. Send it back to finish joining.',
  sysYouLeft: 'You left the call.',

  /* Toasts & errors raised in main.ts */
  copied: 'Copied to clipboard',
  peerConnected: 'Peer connected',
  roomFull: 'This room is full (4 guests max).',
  guestCannotInvite: 'You joined as a guest — only the host can invite more people in this design.',
  inviteCreateFailed: 'Could not create an invite. See the console for details.',
  screenShareCancelled: 'Screen sharing was cancelled or is unavailable.',
  inviteDetected: 'Invite link detected — press “Generate my response code”.',
  alreadyInCall: 'You are already in a call on this tab. Leave it before joining another.',
  inviteUnusable: 'That invite could not be used.',
  responseUnusable: 'That response code could not be used.',
  wrongCodeAnswer: 'That is an invite (offer) code, not a response (answer) code.',
  wrongCodeOffer: 'That is a response (answer) code. Paste the host’s invite link or invite code instead.',

  /* Footer */
  footerText:
    'MeshMeet runs 100% in your browser. Media flows directly between participants (DTLS-SRTP encrypted); invite codes are compressed SDP exchanged out-of-band — no accounts, no tracking, no signaling server.',

  /* Payload codec errors (sdpPayload.ts) */
  errBadBase64: 'That code is not valid base64 — it may be truncated or corrupted.',
  errNoCompression:
    'This browser does not support CompressionStream, which MeshMeet needs to shrink invite codes.',
  errNoDecompression:
    'This browser does not support DecompressionStream, which MeshMeet needs to read invite codes.',
  errBadGzip: 'That code could not be decompressed — it is not a complete MeshMeet code.',
  errNoPayload: 'That code does not contain a MeshMeet payload.',
  errBadVersion: 'That code is from an unsupported MeshMeet version.',
  errBadKind: 'That code is missing its offer/answer type.',
  errBadSdp: 'That code does not contain a valid session description (SDP).',
  errSdpTooLarge: 'That session description is implausibly large and was rejected.',
  errBadName: 'That code has a missing or invalid display name.',
  errCodeTooLarge: 'The generated invite code is unexpectedly large and was not produced.',
  errNoCode: 'No code was provided.',
  errTooLong: 'That code is far too long to be a MeshMeet code.',
  errNotMeshmeet: 'That does not look like a MeshMeet code (codes start with "MM1.").',
  errBadJson: 'That code decompressed but its contents are not readable JSON.',
} as const;

export type I18nKey = keyof typeof en;

const ja: Record<I18nKey, string> = {
  /* Header */
  taglineHtml:
    '<strong>サーバー不要</strong>のビデオ会議 — 招待リンクがそのまま接続の合図になります。',

  /* Setup card */
  yourPreview: 'あなたの映像',
  badgeCameraOff: 'カメラ オフ',
  badgeNoMedia: '映像なし',
  badgePreview: 'プレビュー',
  badgeAudioOnly: '音声のみ',
  badgeCameraMuted: 'カメラ停止中',
  displayName: '表示名',
  namePlaceholder: '例：Alex',
  enableMedia: 'カメラとマイクをオンにする',
  mute: '🎙️ ミュート',
  unmute: '🔇 ミュート解除',
  camOff: '📷 カメラをオフ',
  camOn: '📷 カメラをオン',
  mediaOff: 'カメラとマイクはオフです。参加する前にオンにしてください。',
  mediaOn: 'カメラとマイクはオンです。',
  mediaAudioOnly:
    'カメラが使えなかったので、音声のみで参加しています。間違いなら、ブラウザの許可設定を確認してください。',
  mediaDenied:
    'カメラとマイクの両方が許可されませんでした。招待の作成や参加はできますが、許可するまで相手には映像も音声も届きません。',

  /* Lobby / handshake */
  handshakeTitle: '参加・開始 — 3ステップで接続',
  step1Html: '<strong>ホスト</strong>が招待コードを作ります（ゲスト1人につき1つ）。',
  step2Html: '<strong>ゲスト</strong>がそれを開いて、応答コードを受け取ります。',
  step3Html: '<strong>ホスト</strong>が応答コードを貼ると、直接つながります。',
  hostTitle: '会議を開く（ホスト）',
  createInvite: '➕ ゲスト用の招待を作る',
  gathering: '接続の準備をしています…',
  inviteNone: '保留中の招待はありません。ゲストは最大4人まで招待できます。',
  inviteSlots: 'ゲスト枠は4つ中 {n} つ使用中です。',
  joinTitle: '会議に参加する（ゲスト）',
  joinLabel: '招待リンクか招待コードを貼ってください',
  joinPlaceholder: 'https://…#MM1.… または MM1.… のコード',
  joinButton: '応答コードを作る →',
  responseLabel: 'この応答コードをホストに送ってください',
  copyResponse: '📋 応答コードをコピー',
  responseHint: 'ホストが貼り付けると接続が完了します。このタブは開いたままにしてください。',

  /* Pending invite panel (host) */
  invitePanelTitle: '招待 — どちらかをゲストに送ってください',
  copyInviteLink: '📋 招待リンクをコピー',
  copyInviteCode: '📋 招待コードだけコピー',
  pasteResponseLabel: 'ゲストの応答コードをここに貼ってください',
  responsePlaceholder: 'MM1.… ゲストの応答コード',
  completeConnection: '接続を完了する ✓',
  inviteHint: '招待1つで参加できるのは1人だけです。次のゲストには新しい招待を作ってください。',

  /* Call card */
  inCall: '通話中',
  justYou: 'あなただけ',
  guestsOne: 'ゲスト1人',
  guestsMany: 'ゲスト{n}人',
  shareScreen: '🖥️ 画面を共有',
  stopSharing: '🛑 共有をやめる',
  leave: '退出する',
  you: 'あなた',
  localLabel: '自分',
  connectingEllipsis: '接続中…',
  'status.invited': '招待済み',
  'status.connecting': '接続中',
  'status.connected': '接続済み',
  'status.disconnected': '切断されました',
  'status.failed': '失敗',
  'status.closed': '終了',
  guestFallback: 'ゲスト',
  anonymous: '名無し',
  'quality.good': '良好',
  'quality.fair': '普通',
  'quality.poor': '悪い',
  'quality.unknown': '不明',

  /* Chat */
  chatTitle: 'チャット',
  chatEmpty:
    'メッセージは暗号化された接続で直接届きます。サーバーに保存されることはありません。',
  chatPlaceholder: 'メッセージを入力…',
  send: '送信',
  sysJoined: '{name} さんが参加しました。',
  sysLeft: '{name} さんが退出しました。',
  sysConnFailed:
    '接続に失敗しました（NAT／ファイアウォールの影響）。この接続は削除されます。新しい招待を作ってやり直してください。',
  sysNoPeer: 'まだ誰も接続していないので、そのメッセージはこの端末にしか残りません。',
  sysHandshake: 'コードの交換が終わりました — {name} さんに接続中…',
  sysResponseFor: '{name} さんへの応答コードを作りました。ホストに送ると参加が完了します。',
  sysYouLeft: '通話を退出しました。',

  /* Toasts & errors raised in main.ts */
  copied: 'コピーしました',
  peerConnected: '接続しました',
  roomFull: '満員です（ゲストは最大4人）。',
  guestCannotInvite: 'ゲストとして参加しているため、招待できるのはホストだけです。',
  inviteCreateFailed: '招待を作れませんでした。詳しくはコンソールを見てください。',
  screenShareCancelled: '画面共有がキャンセルされたか、使えません。',
  inviteDetected: '招待リンクを読み取りました。「応答コードを作る」を押してください。',
  alreadyInCall: 'このタブではすでに通話中です。別の会議に参加するには、先に退出してください。',
  inviteUnusable: 'その招待は使えませんでした。',
  responseUnusable: 'その応答コードは使えませんでした。',
  wrongCodeAnswer: 'それは招待コードです。応答コードではありません。',
  wrongCodeOffer: 'それは応答コードです。ホストの招待リンクか招待コードを貼ってください。',

  /* Footer */
  footerText:
    'MeshMeetはブラウザの中だけで動きます。映像・音声は参加者のあいだを直接流れ（DTLS-SRTPで暗号化）、招待コードは圧縮した接続情報をそのままやり取りします。アカウント登録も追跡も、接続用サーバーもありません。',

  /* Payload codec errors (sdpPayload.ts) */
  errBadBase64: 'そのコードは正しく読めません。途中で切れているか、壊れている可能性があります。',
  errNoCompression: 'このブラウザは CompressionStream に対応していないため、招待コードを作れません。',
  errNoDecompression: 'このブラウザは DecompressionStream に対応していないため、招待コードを読めません。',
  errBadGzip: 'そのコードを展開できませんでした。完全なMeshMeetのコードではないようです。',
  errNoPayload: 'そのコードにはMeshMeetのデータが入っていません。',
  errBadVersion: 'そのコードは対応していないバージョンのものです。',
  errBadKind: 'そのコードには招待／応答の種別が入っていません。',
  errBadSdp: 'そのコードには正しい接続情報（SDP）が入っていません。',
  errSdpTooLarge: 'その接続情報は大きすぎるため、受け付けませんでした。',
  errBadName: 'そのコードの表示名が入っていないか、正しくありません。',
  errCodeTooLarge: '作られた招待コードが想定より大きいため、中止しました。',
  errNoCode: 'コードが入力されていません。',
  errTooLong: 'そのコードは長すぎます。MeshMeetのコードではありません。',
  errNotMeshmeet: 'MeshMeetのコードではないようです（コードは「MM1.」で始まります）。',
  errBadJson: 'コードは展開できましたが、中身が読めませんでした。',
};

export const DICTIONARIES: Record<Lang, Record<I18nKey, string>> = { en, ja };

const STORAGE_KEY = 'meshmeet-lang';

function storedLang(): Lang | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'en' || v === 'ja' ? v : null;
  } catch {
    return null;
  }
}

function browserLang(): Lang {
  try {
    return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('ja')
      ? 'ja'
      : 'en';
  } catch {
    return 'en';
  }
}

let current: Lang = storedLang() ?? browserLang();

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  current = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* private mode etc. — language just won't persist */
  }
}

/** Translate a key, substituting `{name}`-style placeholders from `params`. */
export function t(key: I18nKey, params?: Record<string, string | number>): string {
  let text: string = DICTIONARIES[current][key] ?? en[key] ?? key;
  if (params) {
    text = text.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match,
    );
  }
  return text;
}
