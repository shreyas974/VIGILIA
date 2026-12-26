# Model card: short forecasts v1

**What it does.** Gives the chance that a person comes to a stop, is still standing, or leaves their usual route in
the next 10, 30 and 60 seconds. It is shown on the journey page. It never asks, alerts or decides.

**Not for** predicting danger, crime or the wish to do harm.

**Data.** GeoLife positions of real people, mostly in Beijing. People are split into training, validation and test
groups. Training people: 62 for stopping, 53 to 55 for standing, 33 for the route.

**Method.** Seven numbers from the last minutes (pace over several spans, time standing, distance from the route)
go into a logistic regression or boosted trees, whichever was better in cross-validation on training people.
Chances are calibrated on validation people. Nothing after the present moment is used; a test checks this.

**Results.** [short_forecast_v1.json](short_forecast_v1.json), explained in [the report](../AI_MODEL_REPORT.md).

**Limits.** Not tested in Bengaluru, in crowds, or indoors. Leaving the route at 30 and 60 seconds is not
validated and is not shown. The test people were scored twice during development.
