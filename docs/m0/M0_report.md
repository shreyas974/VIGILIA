# M0 report: research and setup

**Every M0 document and the repository are ready, and the work is in the repository's first
commit. Three completion steps need the team: a GitHub repository (so CI runs), submitting the
ethics application, and sending the KFall and K-EmoPhone requests.** Report date: 13 November 2026.

## Completion criteria (plan, section D5)

| Criterion | State | Evidence |
| --- | --- | --- |
| Protocol committed | Done: frozen and committed in the repository's first commit (13 November 2026) | [Evaluation protocol v1](../protocol/evaluation_protocol_v1.md); a test checks that it records the label digest |
| Ethics application submitted | Drafted; **team completes the bracketed fields and submits** | [docs/ethics/](../ethics/ethics_application.md) |
| Access requests sent | Texts ready; **team submits from its own accounts** | [KFall](../access_requests/kfall_request.md), [K-EmoPhone](../access_requests/k_emophone_request.md) |
| CI runs | Workflow written; **runs once the repository is on GitHub**. The same checks pass locally: 52 tests, 98% line and branch coverage, ruff, mypy in strict mode, licence-register check (*measured*, 13 November 2026) | [ci.yml](../../.github/workflows/ci.yml) |

## M0 tasks

| Task | Output | State |
| --- | --- | --- |
| Finish the prior-art search | [prior_art_search.md](../research/prior_art_search.md) | Done for patents and open sources. Six possible claims turned out to be prior art, and the candidate contributions were narrowed. Full-text IEEE Xplore and ACM searches and the Indian patent office search remain for the team |
| Freeze label definitions | [labels_v1.yaml](../../src/vigilia/protocol/labels_v1.yaml), SHA-256 `0cca6adf…944a7b` | Done; a test fails if the file changes |
| Evaluation protocol | [evaluation_protocol_v1.md](../protocol/evaluation_protocol_v1.md) | Done: 8 confirmatory hypotheses, target checks, splits, baselines, metrics, statistics, safety properties, change control. Amendment v1.1 is planned before M3 (transfer cities) and M9 (replay details) |
| Check licences | [licence_register.md](../data/licence_register.md), generated from [datasets.yaml](../../configs/datasets.yaml) | Done: 23 entries; 12 still have terms or access to confirm; 3 are research-only. Terms are confirmed at download in M1 |
| Check laws and app-store rules | [compliance_review.md](../legal/compliance_review.md) | Done; the college's legal or ethics office should confirm sections 1–2 |
| Ethics application | [Application](../ethics/ethics_application.md), [information sheet](../ethics/participant_information_sheet.md), [consent form](../ethics/consent_form.md), [data management plan](../ethics/data_management_plan.md) | Drafted for submission |
| Request KFall and K-EmoPhone | [Access request texts](../access_requests/) | Ready to submit |
| Repository, CI, coding standards | This repository, [CONTRIBUTING.md](../../CONTRIBUTING.md), CI workflow, pre-commit hooks | Done locally; no GitHub repository yet |
| Choose the contact-alert channel | [ADR-0002](../decisions/ADR-0002-contact-alert-channel.md) | Proposed: push to a contact's companion app for L2; user-approved sharing or the SMS app for L3; the 112 dialler for L4; no automatic SMS. Team to confirm |
| Record the architecture | [ADR-0001](../decisions/ADR-0001-calibrated-evidence-architecture.md) | Accepted with the plan |

## What M0 changed or made concrete

| Item | Plan said | Now fixed as | Where |
| --- | --- | --- | --- |
| Candidate contributions | Three, including value-of-information asking | Narrowed: graded responses, reply-before-escalation, routine deviation, place-based threat prediction, value-of-information asking and likelihood-ratio fusion are prior art | Prior-art search, section 4 |
| SC5 comparator | Best fixed threshold | Best of a fixed threshold and a fixed threshold plus fixed reply timer, both reading the same forecast | Protocol, section 5 |
| SC6 "user-day" | Not defined | 3 hours of session time a day (a declared assumption, measured in the pilot); also shown for 1, 8 and 24 hours | Protocol, section 6 |
| Silence evidence | Calibrated from real reply data | Upper-bound assumption A1: log(1 / S0(t)) | Protocol, section 4 |
| Field pilot alerts | Not defined | Nothing is delivered to anyone; L2 and above are logged; SOS opens the 112 dialler; at most 6 checks a day shown | Ethics application, section 7 |
| Targets the plan left open | "Set in M0" | Battery at most 8 points per session hour; fused calibration error at most 0.05; place calibration slope 0.9–1.1; reply calibration within 0.05 | Protocol, sections 1 and 11 |

## What the team needs to do next

1. Create a GitHub repository and push to it. CI then runs, and the live forward test gets an
   outside timestamp.
2. Complete the bracketed fields in [docs/ethics/](../ethics/ethics_application.md) and submit the
   application to the college's ethics committee.
3. Submit the KFall form and the K-EmoPhone request, then set both to `access_requested` in
   `configs/datasets.yaml`.
4. Confirm [ADR-0002](../decisions/ADR-0002-contact-alert-channel.md), the alert channel.
5. Run the full-text IEEE Xplore and ACM searches and the Indian patent office search, and record
   them in the prior-art search, section 5.
6. Ask the college's legal or ethics office to confirm sections 1–2 of the compliance review.
7. Confirm the plan's working assumptions (decision 2) and module owners (decision 9).

## Ready for M1

M1 (data platform) can start now with the open datasets: downloaders, validation reports and the
recorder that archives the San Francisco real-time feed. Gate G1 at the end of M1 requires every
Tier-1 dataset to be registered, validated and reconciled with its publisher's counts. Datasets
still marked "terms to confirm" are confirmed at download.
