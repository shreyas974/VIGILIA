# Model comparison — 30 December 2026

Each model against what it is compared with. "Historical" = opened 23 Nov 2026, not reproducible here.
"Today" = measured on this laptop on 29–30 Dec 2026.

| Part | VIGILIA model | Compared with | Measure | VIGILIA | Other | Kept? | When |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Place and time (SF) | LightGBM Poisson | seasonal history | deviance | 0.0514 | 0.0580 | yes, as research | historical |
| Sound | YAMNet + trained head | raw YAMNet | AUPRC | 0.623 | 0.423 | **yes, in the app** | historical |
| Movement | LightGBM experts | fixed rule | macro-F1 | 0.424 | 0.432 | **no**, rule used | historical |
| Route | LightGBM + Platt | distance rule | AUPRC | 0.192 | 0.189 | in the app; no proven gain | historical |
| Fusion | likelihood-ratio fusion | one joint model | mean AUPRC | 0.534 | 0.514 | yes | historical |
| Decision | adaptive (decision.js) | fixed thresholds + 60 s | macro-F1 on 13 made-up journeys | 0.82 | 0.44 | **yes** | today, controlled |
| Companion | qwen3:4b + rules | fine-tuned Qwen3-1.7B | acceptable answers, 461 sentences | 450 | 441 | **4B kept**: 1.7B gave 1 unsafe answer | today |
| Companion speed | qwen3:4b | fine-tuned 1.7B | median time per answer | 3.06 s | 0.71 s | 4B (safety first) | today |
| English recognition | whisper small.en | whisper small | time per sentence | 0.92–1.07 s | 0.87–0.98 s | small.en: same quality, English only | today, computer voice |
| Kannada recognition | — | whisper small | Kannada sentences right | — | 0/3 | **off** | today, computer voice |
| Kannada speech | espeak-ng | none before | works offline | yes, robotic | — | yes | today |

The graphs are in [results/figures/](results/figures/): `historical_baselines.svg`, `decision_baseline.svg`,
`false_alarms.svg`, `decision_confusion_*.svg`, and `training_loss.svg` (the 1.7B fine-tune: held-out loss 0.070,
flat from step 200 to 461).
