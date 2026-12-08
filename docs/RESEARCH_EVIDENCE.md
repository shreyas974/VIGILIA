# Research evidence and claim boundaries

Source: docs/results/summary.json and software_status.md. Existing results are preserved; this takeover did not rerun held-out experiments.

| Hypothesis | Recorded result | Permissible interpretation |
|---|---|---|
| H1 place/time | Pass, deviance gain 0.00662 | Improvement over seasonal history on SF benchmark |
| H2 sound | Pass, AUPRC difference 0.19982 | Clip classification improvement for 8 tested labels |
| H3 movement | Does not pass | Cannot advertise better-than-rule motion performance |
| H4a/b route | Do not pass | Learned route forecasts did not establish baseline improvement |
| H5 fusion | Noninferiority passes | Component-data fusion evidence, not real-danger proof |
| H6 falls | Not run | No fall prediction claim |
| H7 response delays | Not run | No validated response-delay model |

TAU result: 3 false alarms in about 2.744 hours, approximately 1.09/hour; short exposure warrants uncertainty. Sensor-dropout target not met. Reply model is assumed. No measured real-incident sensitivity, customer effectiveness or Bengaluru transfer performance.

## Related capabilities: initial primary-source check
Accessed 28 November 2026. These product documents are capability evidence, not peer-reviewed efficacy evidence.
- Google Personal Safety already offers Safety Check and Emergency Sharing: https://support.google.com/pixelphone/answer/7055029?hl=en
- Apple Check In already provides arrival/timed check-ins and selectable information sharing: https://support.apple.com/en-lamr/guide/iphone/iphc143bb7e9/27/ios/27
- San Francisco emergency guidance: https://www.sf.gov/coordinated-street-response-program-1

Check-ins, contact notifications, location sharing and graded responses cannot be claimed novel merely by combining them. Life360, Noonlight, Citizen and Safetipin comparison and the complete A–G novelty matrix still require current primary-source review. Candidate research contributions require explicit baselines, ablations and prospective evidence. A polished tide visualization is an engineering/HCI design contribution until user comprehension is measured.
