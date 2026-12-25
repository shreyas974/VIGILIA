/**
 * The confirmatory results as recorded in docs/results/summary.md (test splits opened once, 23 Nov
 * 2026; Holm correction over 8 tests). Estimates are the pre-registered effect sizes.
 */

export const RESULTS = Object.freeze([
  { id: "H1", claim: "Place-and-time forecasts beat seasonal history", result: "Pass", value: "0.0066", interval: "0.0065 to 0.0067" },
  { id: "H2", claim: "Sound expert beats raw YAMNet (8 testable classes)", result: "Pass", value: "0.1998", interval: "0.1670 to 0.2330" },
  { id: "H3", claim: "Movement expert beats the rule baseline", result: "Does not pass", value: "-0.0087", interval: "-0.0264 to 0.0114" },
  { id: "H4a", claim: "Route expert, 5 minutes ahead", result: "Does not pass", value: "0.0029", interval: "-0.0206 to 0.0102" },
  { id: "H4b", claim: "Route expert, 10 minutes ahead", result: "Does not pass", value: "0.0057", interval: "-0.0181 to 0.0227" },
  { id: "H5", claim: "Fusion is non-inferior to a joint model", result: "Pass", value: "0.0201", interval: "0.0064 to 0.0320" },
  { id: "H6", claim: "Warnings come before falls", result: "Not run", value: "—", interval: "KFall access not granted" },
  { id: "H7", claim: "Engine beats fixed rules", result: "Not run", value: "—", interval: "no reply-delay data" },
]);

const STATUS = { Pass: "ok", "Does not pass": "pending", "Not run": "neutral" };

/** Table rows; `detail` adds the claim and interval columns. */
export function resultsTable(detail = false) {
  const head = detail
    ? '<thead><tr><th>Hypothesis</th><th>What was tested</th><th>Result</th><th class="num">Value</th><th class="num">95% interval</th></tr></thead>'
    : '<thead><tr><th>Hypothesis</th><th>Result</th><th class="num">Value</th></tr></thead>';
  const cell = (label, text, kind) => `<td class="${kind}"><span class="cell-label">${label}</span><span>${text}</span></td>`; // on phones, where rows are cards
  const rows = RESULTS.map((r) => {
    const status = `<span class="status ${STATUS[r.result]}">${r.result}</span>`;
    return detail
      ? `<tr><td>${r.id}</td><td>${r.claim}</td><td>${status}</td>${cell("Value", r.value.replace("-", "−"), "num")}${cell("95% interval", r.interval.replaceAll("-0", "−0"), "num small")}</tr>`
      : `<tr><td>${r.id}</td><td>${status}</td><td class="num">${r.value.replace("-", "−")}</td></tr>`;
  }).join("");
  return `${head}<tbody>${rows}</tbody>`;
}
