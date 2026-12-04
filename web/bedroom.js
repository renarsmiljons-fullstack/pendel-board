/* Bedroom screen: humidity from the climate service on this Pi
   (https://github.com/renarsmiljons-fullstack/pendel-climate). The service reads the two sensors and
   runs the humidifier by itself; this screen only shows its answers and sets its mode.
   The humidity target is fixed in the service and is shown here, never changed.
   This file loads before the page's own script, so it only declares: index.html lists the screen in VIEWS. */
const CLIMATE = {
  url: "http://127.0.0.1:8081",   // only this Pi can reach it
  refreshSeconds: 60,             // while the Bedroom screen is open
  probeMinutes: 5,                // while the service has never answered: is it installed yet?
  staleSeconds: 180,              // an older answer is shown as old
};
const RANGES = { "24h": "last 24 hours", "7d": "last 7 days", "30d": "last 30 days" };
// state from the service: [short words for the bar, colour]
const CLIMATE_STATES = {
  in_target: ["In target", "var(--ok)"], raising: ["Raising", "var(--ink-1)"], above_target: ["Above target", "var(--warn)"],
  too_humid: ["Too humid", "var(--warn)"], no_sensors: ["No readings", "var(--warn)"], water_empty: ["Tank empty", "var(--warn)"],
  unreachable: ["Not answering", "var(--warn)"], manual: ["Manual", "var(--ink-2)"], off: ["Off", "var(--ink-2)"],
  not_set_up: ["Not set up", "var(--ink-2)"],
};
let climate = null;         // the service's last answer
let climateAt = null;       // real time it arrived
let climateAsked = 0;       // real time of the last request
let climateError = null;
let climateSeen = false;    // the service has answered at least once: show the Bedroom tab
let climateRange = "24h";

async function loadClimate() {
  climateAsked = Date.now();
  try {
    const res = await fetch(`${CLIMATE.url}/climate?range=${climateRange}`, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    climate = await res.json(); climateAt = Date.now(); climateError = null; climateSeen = true;
  } catch (e) { climateError = e.message || String(e); }
  document.body.dataset.climate = climateError ? "none" : "ok";   // read by the tests
  render();
}
async function setClimateMode(mode) {
  try { await fetch(`${CLIMATE.url}/mode`, { method: "POST", body: JSON.stringify({ mode }) }); } catch (e) { /* the next answer shows the mode that holds */ }
  loadClimate();
}
/* Asks only when someone is looking: every minute on the Bedroom screen, and a rare probe until the service exists */
function climateDue(view) {
  const every = view === "bedroom" ? CLIMATE.refreshSeconds : climateSeen ? Infinity : CLIMATE.probeMinutes * 60;
  return Date.now() - climateAsked >= every * 1000;
}
function climateStatus() {
  if (!climateAt) return climateError ? { ok: false, text: "Climate service not answering · retrying" } : { ok: true, text: "Connecting to the climate service…" };
  const age = Date.now() - climateAt;
  if (climateError || age > CLIMATE.staleSeconds * 1000) return { ok: false, text: `Climate service not answering · showing readings from ${ageText(age)} ago` };
  const read = climate.sensors.filter(s => s.age_seconds != null).map(s => s.age_seconds + age / 1000);
  if (!read.length) return { ok: true, text: "Climate service running" };
  return climate.sensors.some(s => s.fresh) ? { ok: true, text: `Sensors read ${longAge(Math.min(...read))} ago` }
    : { ok: false, text: `No sensor reading for ${longAge(Math.min(...read))}` };
}
document.getElementById("b-ranges").addEventListener("click", e => {
  const b = e.target.closest(".tab"); if (b) { climateRange = b.dataset.range; loadClimate(); }
});
document.getElementById("b-modes").addEventListener("click", e => { const b = e.target.closest(".tab"); if (b) setClimateMode(b.dataset.mode); });

const longAge = seconds => seconds < 5400 ? `${Math.max(1, Math.round(seconds / 60))} min` : seconds < 172800 ? `${Math.round(seconds / 3600)} h` : `${Math.round(seconds / 86400)} days`;
function sensorCard(id, s, extraAge) {
  const age = s && s.age_seconds != null ? s.age_seconds + extraAge : null;
  const quiet = !s || !s.fresh;
  const when = age == null ? "No reading yet" : quiet ? `<span class="warn">No reading for ${longAge(age)}</span>` : `${longAge(age)} ago`;
  const low = s && s.battery != null && s.battery <= 15;
  return `<section class="b-sensor${quiet ? " quiet" : ""}" data-sensor="${id}" style="border-left-color:var(--sensor-${id})">
    <div class="label">Sensor ${id}</div>
    <div class="b-read"><span class="b-hum num">${s && s.humidity != null ? s.humidity : "–"}<small>%</small></span>
      <span class="b-temp num">${s && s.temperature != null ? s.temperature.toFixed(1) + "°" : ""}</span></div>
    <div class="b-meta"><span>${when}</span>${s && s.battery != null ? `<span${low ? ' class="warn"' : ""}>Battery ${s.battery}%</span>` : ""}</div>
  </section>`;
}
/* The chart: both sensors over the chosen range, the target band, and when the humidifier ran */
function chartSVG(c, w, h) {
  const pad = { l: 34, r: 4, t: 6, b: 24 }, pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
  const all = c.sensors.flatMap(s => s.history.points).filter(v => v != null);
  const lo = Math.min(25, Math.floor((Math.min(...all, 100) - 3) / 5) * 5), hi = Math.max(55, Math.ceil((Math.max(...all, 0) + 3) / 5) * 5);
  const end = c.at, span = end - c.start;
  const x = t => pad.l + Math.max(0, Math.min(1, (t - c.start) / span)) * pw, y = v => pad.t + (hi - v) / (hi - lo) * ph;
  let out = `<rect class="b-band" x="${pad.l}" y="${y(c.target.high)}" width="${pw}" height="${y(c.target.low) - y(c.target.high)}"></rect>`;
  for (let v = Math.ceil(lo / 10) * 10; v <= hi; v += 10) out += `<line class="b-grid" x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}"></line><text x="${pad.l - 6}" y="${y(v) + 6}" text-anchor="end">${v}</text>`;
  // When the humidifier ran: a strip along the bottom (24-hour chart only)
  const sw = c.humidifier.switches;
  sw.forEach((s, i) => { if (s.power) { const to = i + 1 < sw.length ? sw[i + 1].at : end;
    out += `<rect class="b-ran" x="${x(s.at)}" y="${pad.t + ph - 5}" width="${Math.max(2, x(to) - x(s.at))}" height="5"></rect>`; } });
  for (const s of [...c.sensors].reverse()) {   // sensor 1 is drawn last, on top
    const runs = [[]];
    s.history.points.forEach((v, i) => v == null ? runs.push([]) : runs[runs.length - 1].push(`${x(s.history.start + (i + .5) * s.history.step).toFixed(1)},${y(v).toFixed(1)}`));
    for (const run of runs) if (run.length) out += run.length === 1 ? `<circle class="b-line" style="fill:var(--sensor-${s.id})" cx="${run[0].split(",")[0]}" cy="${run[0].split(",")[1]}" r="2"></circle>`
      : `<polyline class="b-line" style="stroke:var(--sensor-${s.id})" points="${run.join(" ")}"></polyline>`;
  }
  // Time labels on round clock times: every 6 hours, every midnight, or every 7th midnight
  const hours = c.range === "24h" ? 6 : 24, nth = c.range === "30d" ? 7 : 1;
  let count = 0;
  for (let t = Math.ceil(c.start / 3600) * 3600; t < end; t += 3600) {
    const d = fromUTC(t * 1000);
    if (d.getUTCHours() % hours || count++ % nth || x(t) < pad.l + 30 || x(t) > w - 30) continue;
    out += `<line class="b-grid" x1="${x(t)}" x2="${x(t)}" y1="${pad.t}" y2="${pad.t + ph}"></line>
      <text x="${x(t)}" y="${h - 4}" text-anchor="middle">${hours === 6 ? hhmm(d) : `${DAYS[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()}`}</text>`;
  }
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Humidity at both sensors, ${RANGES[c.range]}">${out}</svg>`;
}
function renderBedroom() {
  const c = climate, extraAge = climateAt ? Math.round((Date.now() - climateAt) / 1000) : 0;
  const byId = id => c && c.sensors.find(s => s.id === id);
  setHTML(document.getElementById("b-sensors"), [1, 2].map(id => sensorCard(id, byId(id), extraAge)).join(""));
  for (const b of document.querySelectorAll("#b-ranges .tab")) b.classList.toggle("on", b.dataset.range === climateRange);
  document.getElementById("b-title").textContent = c ? `Humidity · target ${c.target.low}–${c.target.high}%` : "Humidity";
  const plot = document.getElementById("b-plot"), keys = document.getElementById("b-keys"), bar = document.getElementById("b-bar");
  document.getElementById("view-bedroom").dataset.state = c ? c.humidifier.state : "none";
  bar.hidden = !c;
  if (!c || !c.sensors.some(s => s.history.stats)) {
    plot._drawn = null;
    setHTML(plot, `<div class="h-off">${!c ? (climateError ? "Climate service not answering<br>retrying" : "Connecting to the climate service…") : c.sensors.length ? "No readings yet" : "Sensors not set up yet"}</div>`);
    setHTML(keys, "");
  } else {
    // Draw the chart only for a new answer or a new size, not every second
    const drawn = [climateAt, plot.clientWidth, plot.clientHeight].join();
    if (plot._drawn !== drawn) { plot._drawn = drawn; setHTML(plot, chartSVG(c, plot.clientWidth, plot.clientHeight)); }
    setHTML(keys, c.sensors.map(s => `<span><i class="b-key" style="background:var(--sensor-${s.id})"></i><b>Sensor ${s.id}</b> ${s.history.stats
      ? `low ${s.history.stats.low} · avg ${s.history.stats.avg} · high ${s.history.stats.high}` : "no readings"}</span>`).join("")
      + (c.humidifier.switches.some(x => x.power) ? `<span><i class="b-key" style="background:var(--ok)"></i>Humidifier on</span>` : ""));
  }
  if (!c) return;
  const hum = c.humidifier, [words, colour] = CLIMATE_STATES[hum.state] || [hum.label, "var(--ink-1)"];
  const fresh = c.sensors.filter(s => s.fresh), apart = fresh.length === 2 ? Math.abs(fresh[0].humidity - fresh[1].humidity) : null;
  const since = hum.since ? ` since ${hhmm(fromUTC(hum.since * 1000))}` : "";
  setHTML(document.getElementById("b-state"), `<span class="h-tlabel"><b>Humidifier</b><span>${!hum.set_up ? "Not connected yet" : hum.power == null ? "No contact" : (hum.power ? "On" : "Off") + since}</span></span>
    <span class="h-thero" style="color:${colour}">${words}</span>${apart == null ? "" : `<span class="h-tfor">${apart}% apart</span>`}`);
  // How far apart the sensors read is extra: drop it rather than cut the bar off
  const extra = bar.querySelector(".h-tfor");
  if (extra && bar.scrollWidth > bar.clientWidth) extra.hidden = true;
  for (const b of document.querySelectorAll("#b-modes .tab")) b.classList.toggle("on", b.dataset.mode === hum.mode);
}
setInterval(() => { if (isAwake() && climateDue(currentView())) loadClimate(); }, 1000);
