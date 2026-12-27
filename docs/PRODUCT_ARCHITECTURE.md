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
    M --> C["Concern rules v2<br>signs, order, trend, confidence"]
    F --> P["Live journey page"]
    C --> I["Five levels<br>fixed rules, no model"]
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
| Concern | `web/src/forecast/concern-v2.js`, `docs/models/browser/concern_rules_v2.json` | Written rules, not learned weights |
| Decision | `web/src/session/decision.js`, `hints.js` | Written rules |

## Concern levels and help steps

The **concern** says what was noticed: Insufficient information, Routine, Monitor or Check-in recommended, with a trend and a
confidence. The **level** says what VIGILIA does:

| Level | When | What happens |
| --- | --- | --- |
| 0 Observing | Nothing, or one sign alone | Nothing |
| 1 Guidance | A street mapped as not lit, or one sign that lasts | One quiet hint, now and then |
| 2 Check-in | A strong sign, or different signs together | Asks "Are you okay?" |
| 3 Trusted contacts | No answer for 30 to 120 s **and** the signs are still there, or the person opens it | Offers help. Sends on a press, or after a 30 s countdown the person switched on before. Shows offered, sent, seen and failed |
| 4 Emergency | A request reached nobody or stayed unseen for 2 minutes, or the person chooses it | Shows the 112 step first |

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
| `WS /ws/voice` in | 16 kHz sound while the button is held; `text`, `say`, `facts`, `language`, `checkin`, `release`, `stop`, `played`, `forget` |
| `WS /ws/voice` out | `state`, `heard`, `intent`, `answer`, `sound`, `done`, `error` |

The suggested `/api/forecast` and `/api/sensors` addresses were not built on purpose: those steps run in the
browser, so nobody's sound or position has to be sent to a server.

## The 3D street

A small street model made in code (`web/src/three/street-scene.js`), on the front page only. It is an illustration, and the page
says so. Shade, light through the leaves and grain are painted once, so weak graphics keep up. A drawn picture stays with
3D switched off or without WebGL.
