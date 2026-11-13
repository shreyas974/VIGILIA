# Prior-art search (milestone M0)

**Result: several patents already cover graded responses, check-ins that need a reply, alerts
from departure from routine, threat prediction from local statistics, and deciding when to ask
the user by expected value of information. VIGILIA's candidate contributions are narrowed
accordingly (section 4).** The search is repeated before any paper is submitted.

Searched 11–13 November 2026. Patent details (title, assignee, priority date, status, abstract,
claim 1) were read from each patent's Google Patents page; status is as shown there on 13
November 2026 and is not a legal opinion.

## 1. Method

| Source | What was searched | Access |
| --- | --- | --- |
| Google Patents (patent pages) | Personal-safety threat prediction, check-in escalation, routine deviation, decision-theoretic notification | Open |
| Web search (US-based engine) | Same topics; product and policy pages | Open |
| Crossref | Verification of every journal and conference citation | Open |
| arXiv | Preprints on fusion and distress detection | Open |
| IEEE Xplore, ACM Digital Library | **Not yet searched in full text** (needs college subscription) | Action for the team |
| Indian Patent Office (InPASS) | **Not yet searched** | Action for the team |

Queries used included: "patent predicting personal safety threat level user device sensors notify
emergency contact escalation"; "smartphone personal safety risk prediction multimodal sensors
forecasting before incident"; "late fusion calibrated log-likelihood ratios independent
classifiers multimodal sensor fusion missing modality"; "personal safety app check-in no response
escalation false alarm rate evaluation"; "value of information decide when to ask user
confirmation before alert".

## 2. Patents

| Patent | Assignee | Priority | Status (Google Patents) | What it covers | Overlap with VIGILIA |
| --- | --- | --- | --- | --- | --- |
| [US12382268B2](https://patents.google.com/patent/US12382268B2/en) Predictive personal threat levels via user device | AT&T Intellectual Property I LP | 2022-05-06 | Active (expiry 2043-11-10) | Device and server; the user's situation including location; environmental conditions near that location; personal zones; a threshold threat level triggers a predicted threat and an alert; historical statistics for the location | **High:** place context plus threat prediction plus alert. Differs: VIGILIA keeps location on the phone (city tiles), uses calibrated evidence rather than threat levels, and decides by expected cost with a human gate |
| [US10237393B1](https://patents.google.com/patent/US10237393B1/en), [US10681201B2](https://patents.google.com/patent/US10681201B2/en), [US11076036B2](https://patents.google.com/patent/US11076036B2/en) Safety systems and methods that use portable electronic devices to monitor the personal safety of a user | Intel Corp | 2017-09-12 | US10237393B1 and US10681201B2: Expired, fee related; US11076036B2: not read | Threshold alert level from usage context learned from history, adjusted by real-time events at the location; output when the threshold is met | **Medium:** routine context and location events raise alert levels |
| [US10104527B1](https://patents.google.com/patent/US10104527B1/en) Method and system for assessing the safety of a user of an application for a proactive response | Life360 Inc | 2017-04-13 | Active | Location compared with normal behaviour gives abnormality, threat and safety scores; below a threshold, a message asks the user to reply | **High:** abnormality from routine, then asking the user to reply before escalating |
| [US8630820B2](https://patents.google.com/patent/US8630820B2/en) Methods and systems for threat assessment, safety management, and monitoring of individuals and groups | Strider Inc | 2009-08-24 | Expired, fee related | Anticipating threatening incidents; varying levels of response before, during and after; assessment from databases, images or video and historical routine; responses that require a check-in | **High:** graded responses and check-ins |
| [US20150245189A1](https://patents.google.com/patent/US20150245189A1/en) Personal safety and emergency services | (application) | 2012-10-19 | Abandoned | Deviation of present context from historical context beyond a threshold is a safety event that launches an action | **Medium:** context deviation |
| [GB2608449B](https://patents.google.com/patent/GB2608449B/en) Personal safety device and method | Epowar Ltd | 2021-07-02 | Active | Personal safety device; the page's abstract did not load. Search summaries describe motion and vital-sign sensing with a recurrent neural network | Relevant to the hardware phase; read in full before wearable design |
| [US9846999B1](https://patents.google.com/patent/US9846999B1/en) Smartphone safety system for pedestrians | (not read) | 2016-08-24 | Not read | Alerts a distracted pedestrian about an area of likely accident | Low |
| [US6513026B1](https://patents.google.com/patent/US6513026B1/en) Decision theoretic principles and policies for notification | Microsoft Corp | 2000-06-17 | Expired, lifetime | Deliver a notification when the expected value of its information exceeds the expected cost of disruption | **High for Objective 2:** value-of-information alerting |
| [US7428521B2](https://patents.google.com/patent/US7428521B2/en), [US7613670B2](https://patents.google.com/patent/US7613670B2/en) Precomputation of context-sensitive policies for automated inquiry and action under uncertainty | Microsoft Corp | 2005-06-29 | Expired, fee related | Policies for when to ask the user (inquiry) versus act, under uncertainty | **High for Objective 2:** deciding when to ask |
| [US7444383B2](https://patents.google.com/patent/US7444383B2/en) Bounded-deferral policies for guiding the timing of alerting | Microsoft Corp | 2000-06-17 | Expired, fee related | Alert timing from sensed interruption cost within an urgency deadline | Medium: timing of alerts |
| [US7979252B2](https://patents.google.com/patent/US7979252B2/en) Selective sampling of user state based on expected utility | Microsoft Corp | 2007-06-21 | Active | Ask the user about their state when the expected utility of asking is high | Medium: when to ask |

A Technical Disclosure Commons publication (June 2025, "Proactive personal safety systems") was
found through search; it was **not opened** and must be read in full.

## 3. Research beyond the build plan's review

| Work | What it shows | Relevance |
| --- | --- | --- |
| Vaizman, Ellis, Lanckriet, IEEE Pervasive Computing 2017 | Late fusion of single-sensor classifiers by averaging, and a learned second-layer logistic regression (per search summary; confirm in full text) | Baseline fusion methods for the ExtraSensory fusion test |
| Alonso-Fernandez, Raja, Busch, Bigun, [arXiv 2311.01237](https://arxiv.org/abs/2311.01237) (2023) | Score-level fusion as log-likelihood ratios via linear logistic regression, in smartphone periocular biometrics | Likelihood-ratio fusion is established outside safety |
| Xaviar, Yang, Ardakanian, [arXiv 2303.04636](https://arxiv.org/abs/2303.04636) (2023) | Robust multimodal fusion for activity recognition; notes missing modalities are rarely addressed | Supports the missing-sensor design |
| Turner et al., Pervasive and Mobile Computing 2017 | Asking people how interruptible they are is itself an interruption | The discreet check has a cost that must be counted |
| Vendor documentation for lone-worker apps; NIJ article on PhoneFlare (2016) | Missed check-ins escalate after a grace window; no false-alarm rates published | No published false-alarm burden found |

## 4. What VIGILIA can and cannot claim (revised)

**Not claimable as new:**

- Graded responses before, during and after an incident (Strider, 2009).
- Asking the user to reply before escalating (Life360, 2017; Strider, 2009).
- Raising risk when the user departs from routine (Intel, 2017; US 2015/0245189).
- Predicting personal threat from location and local statistics (AT&T, 2022).
- Deciding when to ask by expected value of information (Microsoft and Horvitz, 2000–2007).
- Fusing scores as log-likelihood ratios (Brümmer and du Preez, 2006; biometrics, 2023).

**Candidate contributions that remain (to be confirmed by the full-text searches in section 5):**

1. A personal-safety forecasting engine assembled from separately collected real datasets through
   calibrated likelihood ratios, with the independence assumption tested on real joint data and
   missing sensors handled explicitly. No source found combines these for personal safety.
2. Silence weighted by evidence estimated from real reply-delay data, inside an expected-cost
   escalation engine with a hard human-confirmation gate. The patents found use fixed timers or
   thresholds for non-response.
3. A reproducible measurement of false-alarm burden per user-day on real everyday-life data, as a
   test for safety technology. No published false-alarm rates were found for safety apps.
4. (Engineering, not a research claim on its own.) Place context delivered as city-wide tiles so
   the server never receives the user's location, in contrast to device-and-server designs in
   which the server receives the location.

## 5. Remaining search actions

- [ ] IEEE Xplore and ACM Digital Library, full text: "personal safety" with "smartphone", "early
  warning", "escalation", "false alarm"; "likelihood ratio fusion" with "activity recognition";
  "non-response" or "missed check-in" with "alert".
- [ ] Indian Patent Office (InPASS): filings by AT&T, Life360, Epowar; terms "personal safety",
  "threat level", "check-in".
- [ ] Read in full: the 2025 Technical Disclosure Commons publication; GB2608449B; claims of
  US10104527B1 and US12382268B2.

## 6. Freedom to operate

Research and academic publication are not a commercial launch. Before any commercial release, a
patent attorney should carry out a freedom-to-operate analysis covering the active patents above
(AT&T US12382268B2, Life360 US10104527B1, Microsoft US7979252B2, Epowar GB2608449B) and any
Indian filings. This document is not legal advice.
