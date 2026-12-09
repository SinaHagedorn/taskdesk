# Taskdesk push relay

A Cloudflare Worker run by the Taskdesk team at `https://push-relay.taskdesk.dev/api/taskdesk-push/v1` (a Workers custom
domain; the old address `https://linedesk.ai/api/taskdesk-push/v1` reaches the same Worker and its data until
2026-12-10, for servers and apps from before the move). It lets a self-hosted
Taskdesk server send notifications to the public apps, the iPhone app (TestFlight / App Store) and the Android app
(Google Play), without the apps' push keys: Apple's key for the iPhone app's bundle and the service account of the
Android app's Firebase project stay with the relay.

The website's privacy policy says what it keeps (`privacy.html#push-relay` in the repository taskdeskdev/website, https://taskdesk.dev/privacy.html#push-relay). Change both together.

## End to end encrypted

1. The app makes a random AES-256 key (iPhone: `ios/Taskdesk/PushSeal.swift`, Keychain; Android:
   `android/app/src/main/java/dev/taskdesk/mobile/push/PushSeal.kt`, wrapped with an Android Keystore key) and gives it
   only to its own server with its push token (`POST /api/push`: `key`, and `bundle` (iPhone) or `project`, the
   Firebase project (Android)).
2. The server (`server/push.ts` `registerPhone`, `server/pushrelay.ts`) uses the relay only when the phone's app is
   the one the relay serves (`GET /api/taskdesk-push/v1` says `topic`, the iPhone bundle, and `fcm`, the Firebase
   project) and the server has no key of its own for it. It signs the phone up once and keeps the relay's handle and
   secret; the push token itself only as its SHA-256.
3. Every notification is sealed on the server: AES-256-GCM, AAD `taskdesk-push/v1`, base64 of nonce (12) +
   ciphertext + tag (16). iPhone: the whole APNs payload; Android: the FCM data map (`server/fcm.ts` `fcmData`).
4. The relay passes on only the blob (`e`), the badge number and an opaque collapse id (an HMAC of the task id with
   the phone's key).
   - Apple gets `{aps: {alert: "Taskdesk / A task needs you", mutable-content: 1, badge}, e}`; the notification service
     extension (`ios/TaskdeskNotify`) opens `e` and shows the real text.
   - Google gets a data message `{data: {e}, android: {priority: high, collapse_key, ttl}}`, no `notification` block:
     Firebase shows nothing by itself, the app (`push/TaskdeskMessaging.kt`) opens `e` and builds the notification.
     Badge-only pushes are not sent to Android.

Without the phone's key nobody, the relay included, can read a notification or put their own text on the screen.

## API (JSON, POST)

| Path | Body | Answer |
| --- | --- | --- |
| `/register` | `{token, env}` (APNs, hex) or `{token, platform: "fcm"}` | `{handle, secret}`; 501 when the relay has no `FCM_KEY` |
| `/send` | `{handle, secret, type: alert\|background\|badge, sealed?, badge?, collapse?, urgent?}` | `{ok}`; 410 the token is gone (deleted), 401 unknown handle, 429 limits |
| `/unregister` | `{handle, secret}` | `{ok}` |

`GET /api/taskdesk-push/v1` answers `{service, topic, fcm, paused}`.

Limits: 20 sign-ups per network address (hashed) and hour, 200 sends per phone and hour, 2000 per day. A phone
without a send for 90 days is deleted (daily cron), counters after two days. No request logs, observability off.

## Deploy

```bash
cd push-relay
npx wrangler d1 migrations apply taskdesk-push-relay --remote
npx wrangler deploy
```

Secrets (`npx wrangler secret put <NAME>`): `TOPIC` (the iPhone app's bundle id), `APNS_KEY` (the `.p8`, base64 of the
PEM), `APNS_KEY_ID`, `APNS_TEAM_ID`, `FCM_KEY` (the Android app's Firebase service account JSON, base64; only the
"Firebase Cloud Messaging API Admin" role is needed). `PAUSED = "1"` in `wrangler.toml` stops all sends (503).

Tests: `node --test push-relay/relay.test.mjs` (the Worker against an in-memory D1, a fake Apple and a fake Google),
`server/pushrelay.test.ts` (server → relay → Apple / Google, and the vectors the phones' tests open).
