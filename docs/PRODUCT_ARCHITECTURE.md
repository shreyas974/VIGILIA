# Product architecture

VIGILIA has two objectives, and every part serves one of them.

1. **Forecast**: notice unusual movement, sound and route signs early, and forecast short, measurable events.
2. **Intervention**: decide whether, when and how strongly to step in, with few false alarms.

It does not predict danger. No recording of real incidents exists that could test such a claim.

## Overview

```mermaid
flowchart TB
  subgraph phone["The person's browser"]
    S["Microphone, motion, location"] --> M["Sound, movement, pace and route models"]
    M --> F["Short forecasts<br>10, 30, 60 s"]
    M --> C["Concern rules<br>which signs, how long, how reliable"]
    F --> P["Live journey page"]
    C --> I["Five-step help<br>fixed rules, no model"]
    I --> P
    SOS["I need help / Call 112"] --> I
    MAP["Bengaluru map, places, walking routes"] --> P
    P --> B["backend.js"]
  end
  subgraph computer["Optional, same computer, 127.0.0.1 only"]
    V["Voice service"] --> W["Faster-Whisper"]
    V --> Q["Qwen3 4B in Ollama"]
    V --> T["Windows or Flite voice"]
  end
  P <-. "local copy only" .-> V
  B --> A["Firebase Authentication"]
  B --> R{"Firestore rules"} --> D[("Firestore, Mumbai")]
  D --> K["Accepted contact's VIGILIA"]
```

Audio, motion and positions never leave the browser. A position reaches contacts only after the person asks for
help and approves sharing.

## Layers

| Layer | Code | Real data behind it |
| --- | --- | --- |
| Sensors and their quality | `web/src/session/sensors.js`, `live.js` | The device itself |
| Sound | YAMNet and a trained classifier, `web/src/sound/` | FSD50K, TAU Urban |
| Movement | `web/src/forecast/movement.js` | WISDM |
| Route and pace | `web/src/session/route.js`, `forecast/pace.js` | GeoLife |
| Environment | `web/src/environment/`, `web/src/nearby.js`, `web/src/route/` | OpenStreetMap, Open-Meteo |
| Short forecasts | `web/src/forecast/short.js` | GeoLife |
| Concern | `web/src/forecast/concern.js`, `docs/models/browser/concern_rules_v1.json` | Written rules, not learned weights |
| Intervention | `web/src/session/intervention.js` | Written rules |

## Concern levels and help steps

| Shown | When | What happens |
| --- | --- | --- |
| Insufficient information | No usable sensor | Says what is missing. Never read as "all is well" |
| 0 Routine | No sign | Nothing |
| 1 Monitor | One sign | Watches more closely |
| 2 Check-in recommended | A strong sign, or two different signs together | Asks "Are you okay?" |
| 3 Assistance recommended | No answer for 60 s **and** the signs are still there | Shows options. A 30 s countdown runs only if the person switched it on before, and it can be cancelled |
| 4 Assistance requested | The person asks, or that countdown runs out | Sends to accepted contacts and shows the real delivery state |

Fixed rules, each with a test:

- "I need help" and "Call 112" use no model and are always on the screen.
- Silence alone recommends nothing.
- One loud sound does not contact anyone. Leaving the route does not prove danger.
- Darkness, rain and missing sensors never raise the concern.
- VIGILIA never calls 112 by itself, and the voice assistant cannot send anything.
- A failed request says so. It is never sent later by itself.

## Database

Firestore, checked by `firebase/firestore.rules`. Everything not listed is refused.

| Path | Fields | Who |
| --- | --- | --- |
| `users/{uid}` | displayName, language, updatedAt, demoAcknowledged, autoHelp | Owner |
| `users/{uid}/contacts/{c00-c19}` | name, status, contactUid, invitedAt, acceptedAt, expiresAt, inviteId | Owner reads. Only the invited person accepts |
| `users/{uid}/guarding/{ownerUid}` | ownerName, contactId, since | The contact writes it by accepting. Either side ends it |
| `users/{uid}/sessions/{id}` | decisions, events, checks, seconds, startedAt, savedAt | Owner. No audio, position or free text |
| `users/{uid}/inbox/{alertId}` | fromUid, fromName, level, reason, createdAt, location, locationTrail | The contact reads. The sender adds or removes the location |
| `users/{uid}/limits/{kind}` | windowStart, count, at, last | Owner, only in steps of one |
| `alerts/{id}` | ownerUid, level, reason, delivered, recipientUids, createdAt, seenBy | Sender. Recipients may only add themselves to `seenBy` |
| `invites/{sha256 of the code}` | ownerUid, ownerName, contactId, expiresAt | Whoever has the code, for 7 days |

Limits: 20 contacts, 20 invitations, 60 saved journeys and 30 profile changes a day, 10 alerts an hour.

## API

**Backend.** Firebase's free plan runs no server code, so the API is `web/src/backend.js` and the rules are the
guard. A changed browser can do no more than the rules allow. Pages use `call(name, data)`.

| Action | Data |
| --- | --- |
| `createInvite` / `peekInvite` / `acceptInvite` / `declineInvite` | `name` / `code` |
| `removeContact` | `contactId` or `ownerUid` |
| `recordAlert` | `level, reason, sessionId, live` |
| `shareLocation` / `stopSharingLocation` | `alertId, lat, lon, accuracy, trail` / `alertId` |
| `dismissAlert` / `dismissAllAlerts` / `withdrawAlert` | `alertId` |
| `saveSession` | `sessionId, decisions, events, monitoringShare, startedAt` |
| `saveProfile` / `exportMyData` / `deleteMyData` | `displayName, language` |

**Voice service**, on `127.0.0.1:5160` only:

| Address | Use |
| --- | --- |
| `GET /health` | Ready or not, the model, the voice, the reason when something is missing |
| `WS /ws/voice` in | 16 kHz sound while the button is held; `text`, `say`, `facts`, `language`, `release`, `stop`, `played`, `forget` |
| `WS /ws/voice` out | `state`, `heard`, `intent`, `answer`, `sound`, `done`, `error` |

The suggested `/api/forecast` and `/api/sensors` addresses were not built on purpose: those steps run in the
browser, so nobody's sound or position has to be sent to a server.

## The 3D street

Made in Blender 5.2 by the scripts in `scripts/street/` and drawn with three.js on the front page only. It is an
illustration, not a live view of a real street, and the page says so. It loads after the text, has smaller
pictures for phones, and becomes a still picture with reduced motion, without WebGL, or when switched off.
