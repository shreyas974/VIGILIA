# K-EmoPhone access request (text for the team to submit)

**K-EmoPhone is held under restricted access on Zenodo. A team member must sign in to Zenodo with
their own account, read the access conditions on the record page, and send a request with the
message below.** The conditions could not be read automatically on 13 November 2026 (Zenodo
refused automated access), so they must be checked by hand before sending.

| Item | Detail |
| --- | --- |
| Where | [Zenodo record 7606611](https://zenodo.org/records/7606611) |
| Who submits | [Team member's name], with a Zenodo account in their own name and their [college] email |
| Citation required | Kang et al. (2023), *Scientific Data* 10, [doi:10.1038/s41597-023-02248-2](https://doi.org/10.1038/s41597-023-02248-2) |
| Why VIGILIA needs it | Its in-situ prompts give real reply delays from unseen people, for the response model (objective O2.3). Without it, O2.3 rests on StudentLife alone |

## Before sending

- [ ] Read the access conditions on the record page.
- [ ] If they ask for ethics approval, a data use agreement or a supervisor's signature, prepare it
  first. The pilot's ethics application (`docs/ethics/`) covers only our own pilot, not this
  dataset; ask the committee whether secondary use of K-EmoPhone needs its own note.

## Request message (paste into the request form)

> We are [names], researchers at [department, college], supervised by [supervisor name,
> designation]. Our academic, non-commercial project, VIGILIA, studies when a safety app should
> ask its user a question and how much a missing reply should count. We would like to use
> K-EmoPhone's prompt and response timestamps to model reply delays on people the model has not
> seen, under an evaluation protocol fixed before any data is seen. Only these fields and the
> related context labels will be used. The data will be stored on access-controlled college
> storage, used only by the named project members, never shared or redistributed, and deleted when
> the project ends. Any publication will cite Kang et al. (2023). We will follow any further
> conditions you set.

## After sending

- [ ] Set the `k_emophone` status in `configs/datasets.yaml` to `access_requested`, note the date
  sent, and regenerate the licence register (`uv run python -m vigilia.registry.render --write
  docs/data/licence_register.md`).

## After access is granted

- [ ] Set the status to `registered`, add the grant date and the conditions accepted to its notes,
  and regenerate the licence register.
- [ ] Download to `data/raw/k_emophone/` (never committed) and record checksums.
