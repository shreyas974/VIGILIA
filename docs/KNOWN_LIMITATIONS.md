# Known limitations

## What it can notice

- **VIGILIA does not predict danger.** Nobody knows how often it would miss an emergency.
- The rules that combine the signs are written by hand and could not be tested as a whole.
- The models learned from people in China, the USA and Europe. None was tested on people in Bengaluru.
- It does not recognise a fall. "Stopped suddenly after running" is not a fall.
- Waiting times, costs and the trend are engineering choices. Nobody has measured whether they are right.
- Hints about lighting are rare, because the map knows it for few streets.
- Loud but harmless sounds are taken for distress about once an hour in city sound.
- On a planned route it only measures the distance. The forecast of leaving a route works on usual routes only.

## Phones and browsers

- It watches only while its page is open. A locked phone or another app can stop the sensors.
- Help requests reach contacts **inside VIGILIA**. There is no SMS, call or push message, and a contact with VIGILIA
  closed sees it later. In danger, call 112.
- Nothing can be sent without internet. It says so, and never sends later by itself.
- On weak built-in graphics the glass is not blurred and moving pictures may stand still. This is chosen by itself; 3D
  and movement can also be switched off in Settings.
- Tested in Chrome and Edge on one computer. Not on real phones, Safari or Firefox.

## Assistant

- Works only on a computer that runs the local service, not on the website.
- Voice in English only, the spoken check-in too. It was tested with a computer voice. Real voices and noise were not tested,
  also not for "Hey Vigilia".
- Qwen3 4B can still be wrong. It never decides anything. In the last set of new sentences 9 of 78 answers were wrong.
- Not every sentence about danger opens the help options by itself (18 of 23 did, or were asked again in a check-in). The
  "I need help" button is always there.
- "Hey Vigilia" works only while a VIGILIA page is open and in front.
- The companion's Kannada texts have not been read by a native speaker.

## Data

- OpenStreetMap is incomplete. For almost every street, nothing is known about lighting.
- The official Bengaluru lists on OpenCity could not be downloaded by a program. See
  [BENGALURU_DATA.md](BENGALURU_DATA.md).

## Before real use

- An ethics review has not taken place. Volunteer recordings must wait for it.
- A native speaker must read the Kannada text.
- The project's owner must, in the consoles: add `vigilia-skit.vercel.app` to the authorised domains in Firebase,
  restrict the web key, and switch App Check on.
