# Compliance review: law, app-store rules and licences (milestone M0)

**Bottom line: design VIGILIA to meet India's data protection law in full from day one, keep
every alert path inside Google Play's rules, never call emergency services from a score, and use
non-commercial datasets only for research models.** This review is not legal advice; the
college's legal or ethics office should confirm it before the field pilot.

Checked 11–13 November 2026.

## 1. Digital Personal Data Protection Act, 2023 and DPDP Rules, 2025 (India)

| Point | Finding | Source |
| --- | --- | --- |
| Rules notified | DPDP Rules, 2025 notified on 13 November 2025 (G.S.R. 846(E)) | Law-firm summaries: [Mondaq](https://www.mondaq.com/india/data-protection/1713500/regulatory-update-notification-of-the-digital-personal-data-protection-rules-2025), [AZB & Partners](https://www.azbpartners.com/bank/indias-digital-personal-data-protection-act-phased-rollout-and-key-compliance-milestones/), [DSCI brief](https://www.dsci.in/files/content/knowledge-centre/2025/Insight-Brief-on-DPDP-Rules.pdf) |
| Commencement | Phased: Board provisions immediately; most obligations 18 months after publication, about 13 May 2027 | Same sources; confirm against the Gazette |
| Research exemption | Section 17(2)(b): the Act does not apply to processing necessary for research, archiving or statistics **if the data is not used to take any decision specific to a Data Principal** and the processing follows prescribed standards (the research rule and its Schedule) | [dpdpa.com, Section 17](https://dpdpa.com/dpdpa2023/chapter-4/section17.html); [dpdpa.com, research rule](https://dpdpa.com/dpdparules/rule16.html). Sources disagree on whether it is Rule 15 or Rule 16: check the Gazette |

**What this means for VIGILIA.**

- The app takes decisions specific to its user (checks and alerts), so the app's own processing
  **cannot** rely on the research exemption.
- The field pilot (planned around weeks 24–27) may cross the main commencement date. VIGILIA
  therefore follows the Act's obligations from the start rather than relying on the delay:
  clear notice; free, specific, informed and unambiguous consent per data type; use only for the
  stated purpose; minimum data; reasonable security safeguards; breach handling; deletion when
  consent is withdrawn; and a named grievance contact.
- No participant under 18: processing a child's data would need verifiable parental consent.
- Offline analysis of de-identified pilot logs might qualify for the research exemption; this is
  decided with the college's legal office, and the design does not depend on it.

## 2. Other Indian law

- **Information Technology Act, 2000 and its rules** continue to apply alongside the DPDP
  transition (reasonable security practices). The exact interplay, and the current CERT-In
  incident-reporting directions, are **to be confirmed** with the college's legal office.
- **Emergency number 112.** VIGILIA never calls automatically. L4 only opens the phone's dialler
  with 112 filled in, after a person confirms. No integration with police or emergency systems is
  assumed. Pilot participants are told to use normal emergency channels, not the prototype.

## 3. Android and Google Play

| Rule | Finding | Consequence for VIGILIA | Source |
| --- | --- | --- | --- |
| Foreground service types (Android 14+) | Every foreground service must declare its type and the matching permission. Location needs `FOREGROUND_SERVICE_LOCATION` plus a location permission; microphone needs `FOREGROUND_SERVICE_MICROPHONE` plus `RECORD_AUDIO`, which is subject to while-in-use restrictions; Bluetooth devices use `connectedDevice` | Sessions start from the visible app (matches the user-started session design). The wearable later uses `connectedDevice` | [Android developers: service types](https://developer.android.com/develop/background-work/services/fgs/service-types) |
| SMS permission | `SEND_SMS` is limited to default SMS, phone or assistant apps. Google Play may grant a **temporary exception** for "Physical safety/emergency alerts to send SMS" (apps that send SMS alerts in emergency situations), reviewed case by case, only when no alternative method exists | Automatic SMS cannot be relied on. See ADR-0002 for the alert channel | [Play Console Help: SMS and Call Log](https://support.google.com/googleplay/android-developer/answer/10208820?hl=en) |
| Spyware | Play prohibits sending out data unrelated to policy-compliant functionality | Only the device owner is monitored; persistent notification; nobody else can start or watch a session covertly | Same page |
| Background location | Apps accessing location in the background need a Play declaration, a prominent in-app disclosure and a video | Sessions run as a visible foreground service; the declaration is still prepared for any Play release | [Play Console Help: background location](https://support.google.com/googleplay/android-developer/answer/9799150?hl=en) |
| Data safety form | Play requires a declaration of collected data | Prepared in M11 from the data management plan | Play Console |

## 4. Dataset licences

The full, generated list is in [docs/data/licence_register.md](../data/licence_register.md). Key
constraints:

- **Research only:** TAU Urban Acoustic Scenes 2020 Mobile, GeoLife, and the free Open-Meteo API.
  Models trained on them are research artefacts; a commercial release needs retraining on
  permissive data.
- **No redistribution:** AudioSet audio (YouTube content), KFall, K-EmoPhone. The repository
  contains download code and manifests only, never the data.
- **Attribution per item:** FSD50K clip licences must be tracked per clip.
- **Terms to confirm before download:** Chicago, WISDM, UCI HAR, FSD50K, GeoLife 1.3, StudentLife,
  NCRB.

## 5. Patents

See [docs/research/prior_art_search.md](../research/prior_art_search.md). Active patents held by
AT&T, Life360, Microsoft and Epowar overlap parts of VIGILIA. Academic research is not a
commercial launch, but a freedom-to-operate opinion is required before any commercial use.

## 6. Actions

- [ ] College legal or ethics office confirms sections 1–2 before the pilot.
- [ ] Confirm the research-rule number and commencement date against the Gazette text.
- [ ] Confirm CERT-In incident-reporting duties for the server.
- [ ] Prepare the Play data safety form and permission declarations in M11, if Play is used for the pilot.
