# Confirmatory results

Each test split was opened once, after being logged in the [test opening log](../protocol/test_opening_log.md) against commit a29091f. Holm's procedure runs over the full family of 8 tests at family-wise alpha 0.05; tests that could not run enter with p = 1.

| Test | Claim | Estimate | 95% interval | One-sided p | Holm | Result |
| --- | --- | --- | --- | --- | --- | --- |
| H1 | Place-and-time forecasts beat seasonal history (deviance gain) | 0.0066 | 0.0065 to 0.0067 | 0.0005 | rejects | **Passes** |
| H2 | Sound expert beats raw YAMNet (clip AUPRC difference, 8 classes) | 0.1998 | 0.1670 to 0.2330 | 0.0005 | rejects | **Passes** |
| H3 | Movement expert beats the rule baseline | -0.0087 | -0.0264 to 0.0114 | 0.7776 | no | Does not pass |
| H4a | Route expert beats the distance baseline (5-minute departures, AUPRC) | 0.0029 | -0.0206 to 0.0102 | 0.3138 | no | Does not pass |
| H4b | Route expert beats the distance baseline (10-minute departures, AUPRC) | 0.0057 | -0.0181 to 0.0227 | 0.3498 | no | Does not pass |
| H5 | Fusion is non-inferior to the joint model (mean AUPRC, margin -0.05) | 0.0201 | 0.0064 to 0.0320 | 0.0005 | rejects | **Passes** |
| H6 | Warnings come before falls | - | - | - | - | Not run: KFall access not granted |
| H7 | Engine beats fixed rules on false contact alerts | - | - | - | - | Not run: no reply-delay data (StudentLife unreachable, K-EmoPhone not granted) |

## Targets

| Criterion | Value | Met |
| --- | --- | --- |
| O1.5 calibration slope 0.9-1.1 | 0.996 | True |
| O1.5 total predicted within 10% | O/P 0.978 | True |
| O1.2 sound Cllr below 1.0 | 0.686 | True |
| O1.6 fused ECE at most 0.05 | 0.028 | True |
| O1.6 fused AUPRC falls no more than joint when sensors drop | p=0.25: 0.039 vs 0.026, p=0.5: 0.096 vs 0.081 | False |
| Sound false alarms per hour on held-out TAU (set at 1.0) | 1.09 | reported |

Sensitivity to real personal-safety incidents is **not measured**: no dataset of real incidents exists. Transfer to Indian cities is **untested**.
