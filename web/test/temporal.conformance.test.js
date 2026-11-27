// The temporal port must reproduce every case in tests/reference_cases/temporal.json within 1e-9.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  clean,
  fitScaler,
  hampel,
  medianFilter,
  resample,
  transform,
  windowSpec,
  windows,
} from "../src/temporal.js";
import { fromNulls, temporalCases } from "./reference.js";

const TOLERANCE = 1e-9;

function assertClose(got, want, where) {
  if (Array.isArray(want)) {
    assert.equal(got.length, want.length, `${where}: length`);
    want.forEach((w, i) => assertClose(got[i], w, `${where}[${i}]`));
  } else if (Number.isNaN(want)) {
    assert.ok(Number.isNaN(got), `${where}: expected missing, got ${got}`);
  } else {
    assert.ok(Math.abs(got - want) <= TOLERANCE, `${where}: ${got} != ${want}`);
  }
}

const run = {
  clean(c) {
    const got = clean(c.input.times_ns, fromNulls(c.input.values));
    assert.deepEqual(got.times, c.expected.times_ns);
    assertClose(got.values, fromNulls(c.expected.values), "values");
    assert.equal(got.report.outOfOrder, c.expected.out_of_order);
    assert.equal(got.report.duplicatesMerged, c.expected.duplicates_merged);
  },
  resample(c) {
    const got = resample(c.input.times_ns, fromNulls(c.input.values), {
      periodNs: c.params.period_ns,
      maxInterpGapNs: c.params.max_interp_gap_ns,
    });
    assert.deepEqual(got.times, c.expected.times_ns);
    assertClose(got.values, fromNulls(c.expected.values), "values");
  },
  median_filter(c) {
    assertClose(medianFilter(fromNulls(c.input.values), c.params.length), fromNulls(c.expected.values), "values");
  },
  hampel(c) {
    const got = hampel(fromNulls(c.input.values), c.params.length, c.params.n_sigmas);
    assertClose(got.values, fromNulls(c.expected.values), "values");
    assert.deepEqual(got.replaced.flat(), c.expected.replaced);
  },
  windows(c) {
    const spec = windowSpec(c.params.length_ns, c.params.hop_ns, c.params.min_coverage);
    const got = windows(c.input.times_ns, fromNulls(c.input.values), spec, c.params.period_ns);
    assert.equal(got.length, c.expected.length);
    c.expected.forEach((w, i) => {
      assert.equal(got[i].endNs, w.end_ns);
      assert.equal(got[i].startRow, w.start_row);
      assert.equal(got[i].stopRow, w.stop_row);
      assertClose(got[i].coverage, w.coverage, `window ${i} coverage`);
      assert.equal(got[i].usable, w.usable);
    });
  },
  standard_scaler(c) {
    const scaler = fitScaler(fromNulls(c.input.fit), { split: "train", fittedOn: "reference case" });
    assertClose(scaler.mean, c.expected.mean, "mean");
    assertClose(scaler.scale, c.expected.scale, "scale");
    assertClose(transform(scaler, fromNulls(c.input.transform)), fromNulls(c.expected.transformed), "transformed");
  },
};

const document = temporalCases();

test("the reference file covers every function", () => {
  assert.deepEqual(
    [...new Set(document.cases.map((c) => c.function))].sort(),
    Object.keys(run).sort(),
  );
});

for (const c of document.cases) {
  test(c.name, () => run[c.function](c));
}

test("scalers refuse anything but training data", () => {
  assert.throws(() => fitScaler([[1], [2]], { split: "test", fittedOn: "x" }), /training data only/);
});

test("times must be safe integers and resample needs increasing times", () => {
  assert.throws(() => clean([2 ** 60], [[1]]), /safe integers/);
  assert.throws(() => resample([0, 0], [[1], [2]]), /strictly increasing/);
});
