# ADR-0003: Sound data without downloading audio from YouTube

| Field | Value |
| --- | --- |
| Status | Accepted on 13 Nov 2026 by the project lead (option A). Protocol amendment v1.1 must be written before any sound test data is opened (none has been) |
| Deciders | Project team |
| Related | [Evaluation protocol v1](../protocol/evaluation_protocol_v1.md), hypothesis H2 and section 14; [licence register](../data/licence_register.md) |

## Context

- Protocol v1 tests the sound expert (H2) on the AudioSet strong-label evaluation set, against raw
  YAMNet scores. That needs the audio of each clip.
- AudioSet's labels are open ([strong labels](https://research.google.com/audioset/download_strong.html),
  CC BY 4.0: 16,996 evaluation clips, 103,463 training excerpts). Its audio is not published; it
  exists only as YouTube videos.
- YouTube's [Terms of Service](https://www.youtube.com/t/terms) (read 13 Nov 2026) do not allow
  anyone to "access, reproduce, download ... any ... Content" except as the Service expressly
  authorises or with YouTube's prior written permission, nor to access the Service "using any
  automated means" other than public search engines. Bulk-downloading AudioSet clips with tools
  such as yt-dlp would breach these terms. Many clips have also disappeared since 2017.
- Google does publish [frame-level embeddings](https://research.google.com/audioset/download.html)
  for AudioSet: 128 quantised numbers per second of each clip from a VGG-style model, 2.4 GB. They
  can be downloaded legitimately, but they are not YAMNet embeddings, and their one-second
  resolution is coarser than the protocol's 0.5 s onset collar.
- FSD50K (Freesound, 51,197 clips, per-clip Creative Commons licences) and TAU Urban 2020 Mobile
  publish their audio openly on Zenodo, with checksums.
- Of the 447 classes in the strong training labels, 376 are among the original 527 AudioSet
  classes that YAMNet was trained on; which of VIGILIA's 15 target classes YAMNet covers is still
  an open item (protocol v1, section 14).

## Options

| Option | What it means | For | Against |
| --- | --- | --- | --- |
| **A. FSD50K for training and testing; timing from our own annotations (recommended)** | Train the YAMNet head on FSD50K development audio. Test H2 on the FSD50K evaluation split, clip by clip, against raw YAMNet. Measure timing on FSD50K evaluation clips of the target classes, with onsets and offsets marked by two team members under a pre-registered protocol, and agreement reported | All audio legally obtained; YAMNet stays the light on-phone model; FSD50K is independent of YAMNet's own training data | Needs annotation work (a few hundred clips, twice); H2's primary endpoint changes; FSD50K may not cover every target class |
| B. AudioSet's published embeddings | Train and test a head on Google's one-per-second embeddings with the strong labels | Uses the protocol's intended labels; no annotation | Timing only to the second; the phone would need the heavier VGG-style model; no raw-YAMNet baseline is possible |
| C. Download AudioSet audio from YouTube | Fetch each clip with a downloader | Matches protocol v1 exactly | Breaches YouTube's Terms of Service; many clips are gone; not acceptable for this project |

## Decision

Option A, with option B kept as a secondary check: the same head design trained on the published
embeddings and scored on the strong-label evaluation set, reported as supporting evidence only.
AudioSet's strong labels remain in use for the class vocabulary and for that check. Option C is
ruled out.

## What changes if accepted

- Protocol amendment v1.1 (before any sound test data is opened): H2's primary endpoint becomes
  AUPRC on the FSD50K evaluation split for any target sound, against raw YAMNet; event timing is
  measured on the team's annotations; the annotation protocol and the agreement measure are fixed
  first.
- The licence register adds per-clip attribution for FSD50K clips used in any published figure.
- M4 adds an annotation task (two annotators, agreement reported before use).
