/**
 * "Set where I am", for devices that cannot locate themselves well (a laptop without GPS guesses
 * from the network, often kilometres off). People type their area or village, in English or
 * Kannada, or tap the map. The list of 4,900 named places in the Bengaluru districts comes from
 * OpenStreetMap and is searched on the device, so what they type is never sent anywhere.
 *
 * `openAreaPicker({ host, map, onPick })` shows the picker over the map in `host` and calls
 * `onPick({ lat, lon, label })` once; it returns a function that closes it.
 */

import { esc, icon } from "./shell.js";
import { areaLabel, loadAreas, searchAreas } from "../area-search.js";

export function openAreaPicker({ host, map, onPick }) {
  const panel = document.createElement("div");
  panel.className = "area-picker glass strong";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Set where you are");
  panel.innerHTML = `<label class="small" for="area-q"><b>Where are you?</b> Type your area or village, or tap the map.</label>
    <div class="area-row"><input id="area-q" class="input" type="search" autocomplete="off" placeholder="e.g. Adakamaranahalli, Nelamangala" role="combobox" aria-expanded="false" aria-controls="area-list" aria-autocomplete="list">
    <button type="button" class="icon-button" data-close aria-label="Cancel">${icon("x")}</button></div>
    <ul id="area-list" class="area-list" role="listbox" hidden></ul>
    <p class="tiny muted area-hint">Searched on this device; nothing you type is sent anywhere.</p>`;
  host.append(panel);
  const input = panel.querySelector("input");
  const list = panel.querySelector("#area-list");
  let results = [];
  let active = -1;
  let data = null;
  let status = "loading"; // loading | ready | failed
  let closed = false;

  const close = () => {
    closed = true;
    map.off("click", onMapClick);
    host.classList.remove("picking");
    panel.remove();
  };
  const pick = (choice) => {
    close();
    onPick(choice);
  };
  function onMapClick(event) {
    pick({ lat: event.latlng.lat, lon: event.latlng.lng, label: "the point you tapped" });
  }
  map.on("click", onMapClick);
  host.classList.add("picking");

  function draw() {
    list.hidden = status !== "failed" && !results.length && !input.value.trim();
    input.setAttribute("aria-expanded", String(!list.hidden));
    if (status === "failed") {
      list.innerHTML = '<li class="area-error small" role="alert"><span>Couldn\'t load the area list. Check your connection.</span><button type="button" class="sm" data-retry>Retry</button></li>';
      input.removeAttribute("aria-activedescendant");
      return;
    }
    list.innerHTML = results.length
      ? results
          .map((a, i) => `<li role="option" id="area-${i}" aria-selected="${i === active}" data-i="${i}"><b>${esc(a.n)}</b>${a.kn ? ` <span lang="kn">${esc(a.kn)}</span>` : ""}<span class="tiny muted">${esc(a.t)}${a.near ? ` · near ${esc(a.near)}` : ""}</span></li>`)
          .join("")
      : `<li class="muted small" role="presentation">${status === "ready" ? "No area by that name. Try another spelling, or tap the map." : "Loading areas…"}</li>`;
    if (active >= 0) input.setAttribute("aria-activedescendant", `area-${active}`);
    else input.removeAttribute("aria-activedescendant");
  }
  function load() {
    status = "loading";
    draw();
    loadAreas()
      .then((loaded) => {
        if (closed) return;
        data = loaded;
        status = "ready";
        results = input.value.trim() ? searchAreas(data, input.value) : [];
        active = results.length ? 0 : -1;
        draw();
      })
      .catch(() => {
        if (closed) return;
        status = "failed";
        results = [];
        active = -1;
        draw();
      });
  }
  const choose = (i) => {
    const area = results[i];
    if (area) pick({ lat: area.lat, lon: area.lon, label: areaLabel(area) });
  };
  list.addEventListener("pointerdown", (event) => {
    const li = event.target.closest("[data-i]");
    if (li) {
      event.preventDefault();
      choose(Number(li.dataset.i));
    }
  });
  list.addEventListener("click", (event) => {
    if (event.target.closest("[data-retry]")) load();
  });
  input.addEventListener("input", () => {
    results = status === "ready" && data ? searchAreas(data, input.value) : [];
    active = results.length ? 0 : -1;
    draw();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length) active = (active + (event.key === "ArrowDown" ? 1 : results.length - 1)) % results.length;
      draw();
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape") close();
  });
  panel.querySelector("[data-close]").onclick = close;
  load();
  input.focus();
  return close;
}

