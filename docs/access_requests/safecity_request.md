# Safecity data request (text for the team to send)

**Safecity, run by the Red Dot Foundation, holds crowdsourced reports of sexual harassment and
violence with a category, date, time and place, including in Bengaluru. Only monthly PDF
dashboards are public, so report-level data must be requested.** This file prepares the request;
a team member sends it.

| Item | Detail |
| --- | --- |
| Holder | Red Dot Foundation (Mumbai), which runs [Safecity](https://safecity.in/) |
| Where to send | info@reddotfoundation.org, or the [contact form](https://reddotfoundation.in/contact) with "Partnership" as the area of interest |
| What is public (checked 13 Nov 2026) | Monthly PDF dashboards on the foundation's [Data page](https://reddotfoundation.notion.site/Data-e676f1c5068546caa0cab86c4bd936fd); for Bengaluru: February, March, June and July 2023 |
| Who sends | [Team member's name], from their [college] email address, copying the supervisor |
| Why VIGILIA needs it | The only incident-level, place-and-time source found for Bengaluru that is directly about personal safety. San Francisco remains the development city; Safecity data would let the place model be checked on Bengaluru (plan, D4) |

## What to ask for

Ask for the least that would work, and offer to accept it aggregated:

1. **Preferred, already aggregated by Safecity:** counts of reports in Bengaluru per incident
   category, per month, per 3-hour band of the day, per area (ward, or a grid of about 1 km).
2. **Or, if they prefer to share records:** de-identified reports with category, date, hour, and
   location rounded to about 500 m. No names, contact details or free-text descriptions.
3. **Years:** all years available for Bengaluru.

Known limits, to state in any result: reports are voluntary and self-reported, so they show where
people chose to report, not where harassment happens; coverage varies by area and year.

## Request message (paste into the email or form)

> Subject: Research data request: Bengaluru Safecity reports, aggregated
>
> Dear Red Dot Foundation team,
>
> We are [names], undergraduate researchers at [department, college], supervised by [supervisor
> name, designation]. Our academic, non-commercial project, VIGILIA, studies how a phone app could
> warn earlier and raise fewer false alarms in personal-safety situations, under an evaluation
> protocol fixed before any data is seen.
>
> We have found no open Bengaluru data that gives the time and place of incidents. We would be
> grateful for Safecity data for Bengaluru in one of these forms:
>
> 1. counts of reports per incident category, month, 3-hour band of the day and ward (or a
>    roughly 1 km grid), for all available years; or
> 2. de-identified report records with only category, date, hour and location rounded to about
>    500 m, with no names, contact details or descriptions.
>
> The data would be stored on access-controlled college storage, used only by the named project
> members, never shared or published at record level, and deleted when the project ends. Results
> would be published only as aggregates, would credit Safecity and the Red Dot Foundation as you
> wish, and would state the limits of crowdsourced reporting. We are happy to sign a data-sharing
> agreement, to share our findings with you before publication, and to follow any conditions you
> set.
>
> With thanks,
> [names, college, supervisor's contact]

## After sending

- [ ] Set `safecity_reports` in `configs/datasets.yaml` to `access_requested`, note the date sent,
  and regenerate the licence register.
- [ ] Tell the ethics committee if the data arrives at record level; this is secondary use of
  de-identified data and the committee may want to note it.
