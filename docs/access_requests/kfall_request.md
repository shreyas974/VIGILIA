# KFall access request (text for the team to submit)

**KFall is released only through a request form on its website. The KFall team checks the
requester's identity and institutional affiliation, then enables the download. Submit from an
institutional email address.** This file prepares the answers; a team member submits the form.

| Item | Detail |
| --- | --- |
| Where | [KFall dataset site](https://sites.google.com/view/kfalldataset), section "6. How to download" |
| Who submits | [Team member's name], with their [college] email address |
| Condition stated on the site | "Readers are not allowed to transfer the KFall dataset to any third-parties." |
| Citation required | Yu, Jang, Xiong (2021), *Frontiers in Aging Neuroscience* 13, [doi:10.3389/fnagi.2021.692865](https://doi.org/10.3389/fnagi.2021.692865) |
| What KFall contains (from the site, 13 Nov 2026) | 32 young subjects; 21 types of daily activities and 15 types of falls; one inertial sensor on the lower back; fall onset and impact labelled from synchronised video |

## Purpose statement (paste into the form)

> We are [names], undergraduate researchers at [department, college], supervised by [supervisor
> name, designation]. Our academic project, VIGILIA, studies early warning in personal-safety
> technology. We would like to use KFall to measure how long before impact a detector can raise a
> warning, using the dataset's onset and impact labels, under an evaluation protocol fixed before
> any data is seen. The data will be stored only on access-controlled college storage, used only by
> the named project members, never transferred to third parties, and deleted when the project ends.
> Any publication will cite Yu, Jang and Xiong (2021). The use is non-commercial research.

## After sending

- [ ] Set the `kfall` status in `configs/datasets.yaml` to `access_requested`, note the date sent,
  and regenerate the licence register (`uv run python -m vigilia.registry.render --write
  docs/data/licence_register.md`).

## After access is granted

- [ ] Set the status to `registered`, add the grant date to its notes, and regenerate the licence
  register.
- [ ] Download to `data/raw/kfall/` (never committed; `data/` is git-ignored) and record checksums.
- [ ] Keep the access email with the project records.
