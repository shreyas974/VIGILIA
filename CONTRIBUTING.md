# Contributing to VIGILIA

These standards apply to every module. A module is only "done" when it meets the
**definition of done** at the end of this file.

## Workflow

1. Create a branch from `main` named `<module>/<short-topic>`, for example `m07/hexagon-counts`.
2. Keep each pull request to one purpose. Link the milestone (M0–M12) in the description.
3. At least one other team member reviews every pull request. Safety and decision code
   (modules M10–M12) needs two reviewers.
4. CI must pass before merging: lint, formatting, type check, tests, licence register,
   dependency audit and secret scan.
5. Commit messages: short imperative subject line (`Add hexagon count builder`), then a body
   explaining why.

## Python standards

- Python 3.11+ syntax, fully typed. `mypy --strict` must pass.
- `ruff check` and `ruff format` must pass. Line length 100.
- Public functions have a docstring stating inputs, outputs and units.
- No hard-coded paths, credentials or URLs in code. Use `configs/`, environment variables, or
  the dataset manifest.
- Validate inputs at module boundaries (pydantic models or explicit checks) and fail loudly with
  a clear message. Never silently drop or fill data without logging how much.
- Randomness always takes an explicit seed.
- Time is stored in UTC. Local time is derived, never stored as the only timestamp.

## Data rules

- Never commit raw, interim or processed data, or anything identifying a person.
- Every dataset must appear in `configs/datasets.yaml` with its source, licence and access status
  before any code downloads it. The licence register in `docs/data/` is generated from that file.
- Respect each licence: non-commercial datasets stay in research models; nothing is redistributed
  unless the licence allows it.
- Generated (synthetic) data may be used only inside unit tests and must be named as such.
  It never appears in a reported result.
- Splits follow the frozen evaluation protocol: time-forward for place-and-time data,
  person-wise for personal data. Scalers, calibrators and thresholds are fitted on training or
  tuning data only.

## Tests

- Every module has unit tests. Core-engine coverage target: 90%.
- Safety rules (module M12) and decision invariants (module M11) have property-based tests with
  Hypothesis, plus mutation testing at each milestone.
- A bug fix starts with a test that reproduces the bug.

## Reporting results

- Every number is labelled *measured*, *estimated* or *expected*.
- Every measured number has a 95% bootstrap confidence interval (resampling whole people or whole
  weeks) and traces to a recorded experiment run.
- Every model is compared with at least one simple baseline and one established method.

## Definition of done (per module)

- [ ] Code merged with CI passing
- [ ] Unit tests (and property tests where required) passing
- [ ] Evaluated on real data according to the frozen protocol, results recorded
- [ ] Limitations and failure cases written down
- [ ] Documentation updated (module README or docs page)
- [ ] Reviewed and accepted against its completion criterion in the build plan
