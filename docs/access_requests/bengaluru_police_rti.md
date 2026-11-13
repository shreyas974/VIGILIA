# RTI application to Bengaluru City Police (text for the team to submit)

**Bengaluru City Police publish only city totals. An application under the Right to Information
Act, 2005 can ask for counts by police station, month and time of day. Asking for counts, not
case records, keeps the request clear of the Act's exemption for personal information (section
8(1)(j)).** This file prepares the application; an Indian citizen on the team submits it in their
own name.

| Item | Detail |
| --- | --- |
| Public authority | Office of the Commissioner of Police, Bengaluru City |
| Addressed to | The Public Information Officer of that office (confirm the officer and address on the commissionerate's website before sending) |
| Fee | As set by the Karnataka RTI rules; pay in the form the office accepts |
| Reply due | Within 30 days of receipt (section 7(1)); a first appeal is possible if there is no reply or a refusal (section 19(1)) |
| Who submits | [Team member's name and postal address]; RTI applications are made by citizens in their own name |

## Application text

> To: The Public Information Officer, Office of the Commissioner of Police, Bengaluru City
>
> Subject: Request for information under section 6(1) of the Right to Information Act, 2005
>
> Please provide the following information for the Bengaluru City Police Commissionerate, for each
> calendar year from 2019 to 2025:
>
> 1. The number of cases registered at each police station, per month, under each of these
>    heads: assault or criminal force on a woman with intent to outrage her modesty; sexual
>    harassment; stalking; word, gesture or act intended to insult the modesty of a woman;
>    voluntarily causing hurt; robbery; snatching (including chain snatching); kidnapping; and
>    criminal intimidation. For cases registered from 1 July 2024, please use the corresponding
>    sections of the Bharatiya Nyaya Sanhita, 2023.
> 2. For the same heads and years, the number of cases at each police station by the time of
>    occurrence recorded in the FIR, grouped in 3-hour bands (00:00-03:00, 03:00-06:00, and so on).
> 3. A list of police stations with the area (wards or localities) each covers, or a map of
>    police station boundaries if one exists.
>
> I request only counts, not any details of individual cases or persons. Under section 7(9),
> please provide the information in electronic form (CSV or spreadsheet) if it is held that way.
>
> The information is sought for academic research at [college].
>
> Name: [ ]  Address: [ ]  Email: [ ]  Date: [ ]
> Fee paid: [details]

## After submitting

- [ ] Record the date sent and the reply deadline in `docs/m1/M1_log.md`.
- [ ] If information is supplied, register it in `configs/datasets.yaml` before any use, with its
  source, date and terms, and validate it like any other dataset.
- [ ] Station-month-band counts are coarser than San Francisco's records: they can serve as a
  Bengaluru starting estimate and for checking the place model's ranking of areas and hours, not
  for hexagon-hour forecasting.
