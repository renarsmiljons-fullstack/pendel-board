/* Bedroom screen: humidity from the climate service on this Pi (https://github.com/renarsmiljons-fullstack/pendel-climate).
   The service reads the two sensors and runs the humidifier by itself; this screen only shows its answers and sets its mode.
   The humidity target is fixed in the service and is shown here, never changed.
   This file loads before the page's own script, so it only declares: index.html lists the screen in VIEWS. */
const CLIMATE = {
  url: "http://127.0.0.1:8081",   // only this Pi can reach it
  refreshSeconds: 60,             // while the Bedroom screen is open
  probeMinutes: 5,                // while the service has never answered: is it installed yet?
  staleSeconds: 180,              // an older answer is shown as old
  apartPoints: 5,                 // the sensors differ by this much: say so
};
const RANGES = { "24h": "last 24 hours", "7d": "last 7 days", "30d": "last 30 days" };
// A state of the service that needs someone: [words for the bar, what to do, whose problem]
const CLIMATE_FAULTS = {
  water_empty: ["Tank empty", "Refill the tank", "Humidifier"], unreachable: ["Humidifier silent", "Check plug and Wi-Fi", "Humidifier"],
  no_sensors: ["No readings", "Check batteries and range", "Sensors"], too_humid: ["Too humid", "Stopped until it drops", "Humidifier"], powered_off: ["Humidifier is off", "Switch it on by hand", "Humidifier"],
};
// A reading against the target: [colour, mark for its sensor card]
const airVerdict = (v, t) => v < t.low ? ["var(--ink-1)", "▼ Below"] : v >= t.limit ? ["var(--warn)", `▲ Over ${t.limit}%`] : v > t.high ? ["var(--ink-1)", "▲ Above"] : ["var(--ok)", "● In target"];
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
async function tellClimate(path, body) {
  try { await fetch(`${CLIMATE.url}/${path}`, { method: "POST", body: JSON.stringify(body) }); } catch (e) { /* the next answer shows what holds */ }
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
  const silent = climate.sensors.filter(s => !s.fresh), fault = CLIMATE_FAULTS[climate.humidifier.state];
  if (fault && read.length && !silent.length) return { ok: false, text: `${fault[0]} · sensors read ${longAge(Math.min(...read))} ago` };
  const weak = climate.sensors.find(s => s.fresh && s.battery != null && s.battery <= 15);
  if (weak && !silent.length) return { ok: false, text: `Sensor ${weak.id} battery low · sensors read ${longAge(Math.min(...read))} ago` };
  return !silent.length ? { ok: true, text: `Sensors read ${longAge(Math.min(...read))} ago` }
    : { ok: false, text: silent.length < climate.sensors.length ? `Sensor ${silent[0].id} silent · other sensor read ${longAge(Math.min(...read))} ago` : `No sensor reading for ${longAge(Math.min(...read))}` };
}
document.getElementById("b-ranges").addEventListener("click", e => {
  const b = e.target.closest(".tab"); if (b) { climateRange = b.dataset.range; loadClimate(); }
});
document.getElementById("b-modes").addEventListener("click", e => { const b = e.target.closest(".tab[data-mode]"); if (!b) return;
  for (const o of e.currentTarget.querySelectorAll(".tab[data-mode]")) o.classList.toggle("on", o === b);   // shows at once; the next answer confirms
  tellClimate("mode", { mode: b.dataset.mode }); });
// One button outside the night hours: 3 hours of control from now, or stop them
document.getElementById("b-boost").addEventListener("click", () => tellClimate("boost", { on: !climate.humidifier.boost }));

const longAge = seconds => seconds < 5400 ? `${Math.max(1, Math.round(seconds / 60))} min` : seconds < 172800 ? `${Math.round(seconds / 3600)} h` : `${Math.round(seconds / 86400)} days`;
function sensorCard(id, s, extraAge, target, drier) {
  const age = s && s.age_seconds != null ? s.age_seconds + extraAge : null;
  const quiet = !s || !s.fresh, low = s && s.battery != null && s.battery <= 15;
  const mark = quiet ? (age == null ? "" : `<span class="warn">! Silent</span>`) : `<span style="color:${airVerdict(s.humidity, target)[0]}">${airVerdict(s.humidity, target)[1]}</span>`;
  const when = age == null ? "" : quiet ? `Heard ${longAge(age)} ago` : drier ? `${drier} points drier` : `${longAge(age)} ago`;
  return `<section class="b-sensor${quiet ? " quiet" : ""}" data-sensor="${id}" style="border-left-color:var(--sensor-${id})">
    <div class="label b-name"><span>Sensor ${id}</span>${mark}</div>
    <div class="b-read"><span class="b-hum num">${s && s.humidity != null ? s.humidity + "<small>%</small>" : '<span class="b-none">no reading</span>'}</span>
      <span class="b-temp num">${s && s.temperature != null ? s.temperature.toFixed(1) + "°" : ""}</span></div>
    <div class="b-meta"><span>${when}</span>${s && s.battery != null ? `<span${low ? ' class="warn b-low"' : ""}>${low ? "! " : ""}Battery ${s.battery}%</span>` : ""}</div>
  </section>`;
}
// Keys for what is drawn behind the lines: the hours the humidifier is on, and when it misted
function rangeKeys(c) {
  const keys = [onPeriods(c).length && `<span><i class="b-key b-onkey"></i>Humidifier on</span>`,
    c.range === "24h" && c.humidifier.switches.some(x => x.power) && `<span><i class="b-key" style="background:var(--ok)"></i>Misting</span>`].filter(Boolean);
  return keys.length ? `<span class="b-rankey">${keys.join("")}</span>` : "";
}
function renderBedroom() {
  const c = climate, extraAge = climateAt ? Math.round((Date.now() - climateAt) / 1000) : 0;
  const byId = id => c && c.sensors.find(s => s.id === id), both = c ? c.sensors.filter(s => s.fresh) : [];
  const apart = both.length === 2 ? Math.abs(both[0].humidity - both[1].humidity) : 0;   // far apart: the drier card says so
  setHTML(document.getElementById("b-sensors"), [1, 2].map(id => sensorCard(id, byId(id), extraAge, c && c.target, apart >= CLIMATE.apartPoints && byId(id).humidity < byId(3 - id).humidity ? apart : 0)).join(""));
  for (const b of document.querySelectorAll("#b-ranges .tab")) b.classList.toggle("on", b.dataset.range === climateRange);
  for (const b of document.querySelectorAll("#b-ranges .tab")) b.disabled = !c || !c.sensors.some(s => s.history.stats);
  const plot = document.getElementById("b-plot"), keys = document.getElementById("b-keys"), bar = document.getElementById("b-bar");
  document.getElementById("view-bedroom").dataset.state = c ? c.humidifier.state : "none";
  if (!c || !c.sensors.some(s => s.history.stats)) {
    plot._drawn = null;
    setHTML(plot, `<div class="h-off">${!c ? (climateError ? "No readings to show" : "Connecting to the climate service…") : c.sensors.length ? "No readings yet" : "Sensors not set up yet"}</div>`);
    setHTML(keys, "");
  } else {
    // The legend first: its height decides how much room the chart gets
    setHTML(keys, c.sensors.map(s => `<span><i class="b-key" style="background:var(--sensor-${s.id})"></i><b>Sensor ${s.id}</b> ${s.history.stats
      ? `low ${s.history.stats.low}% · avg ${s.history.stats.avg}% · high ${s.history.stats.high}%` : "no readings"}</span>`).join("")
      + rangeKeys(c));
    // Draw the chart only for a new answer or a new size, not every second
    const drawn = [climateAt, plot.clientWidth, plot.clientHeight].join();
    if (plot._drawn !== drawn) { plot._drawn = drawn; setHTML(plot, chartSVG(c, plot.clientWidth, plot.clientHeight)); }
  }
  const since = plot.firstChild && plot.firstChild.dataset.short;
  document.getElementById("b-title").textContent = c ? `${since ? "" : "Humidity · "}target ${c.target.low}–${c.target.high}%${since ? ` · from ${since}` : ""}` : "Humidity";
  renderClimateBar(c, extraAge);
}
/* The bar: what the system is doing (big), since or until when, then the controls. The air itself is on the sensor cards.
   A problem takes the big words with a mark, and fills the bar when it cannot wait. */
function renderClimateBar(c, extraAge) {
  const bar = document.getElementById("b-bar"), boost = document.getElementById("b-boost"), hum = c ? c.humidifier : {};
  const clock = t => hhmm(fromUTC(t * 1000)), fresh = c ? c.sensors.filter(s => s.fresh) : [], silent = c ? c.sensors.filter(s => !s.fresh) : [];
  const left = hum.boost ? Math.max(0, Math.ceil((hum.boost.until - c.at - extraAge) / 60)) : 0;
  const alarm = !c ? ["No contact", "Climate service · retrying"] : CLIMATE_FAULTS[hum.state];
  const fault = alarm || (!hum.set_up ? null : c.sensors.length && silent.length ? (fresh.length ? [`Sensor ${silent[0].id} silent`, `Using Sensor ${fresh[0].id} only`] : ["No readings", "Check batteries and range"])
    : hum.mode === "off" && fresh.some(s => s.humidity < c.target.low) ? ["Control off", "Air is below target"] : null);
  const inCharge = hum.mode === "auto" && hum.state !== "resting";
  const [doing, when] = fault || (!hum.set_up ? ["Not set up", "Nothing connected yet"]
    : hum.mode === "manual" ? ["Phone app in control", "Service hands-off"] : hum.mode === "off" ? ["Control off", "Nobody runs the humidifier"]
    : hum.state === "resting" ? ["◐ Paused", `until ${clock(hum.next_start)}`]
    : [hum.power ? "● Humidifying" : "○ Watching", hum.boost ? `${left >= 60 ? Math.floor(left / 60) + " h " : ""}${left % 60} min left` : hum.since ? `${hum.power ? "" : "humidifier off "}since ${clock(hum.since)}` : ""]);
  setHTML(document.getElementById("b-state"), `<span class="h-thero">${fault ? '<i class="b-alert">!</i>' : ""}${doing}</span><span class="h-tfor">${when}</span>`);
  bar.classList.toggle("warn", !!fault && !alarm);
  bar.classList.toggle("alarm", !!alarm);
  bar.dataset.charge = fault ? "" : inCharge && hum.set_up ? "service" : "none";   // the stripe: green while the service runs it
  boost.hidden = !hum.boost && !hum.can_boost;
  boost.textContent = hum.boost ? "Stop run" : "Start 3-hour run";
  for (const b of document.querySelectorAll("#b-modes .tab[data-mode]")) { b.classList.toggle("on", !!hum.set_up && b.dataset.mode === hum.mode); b.disabled = !hum.set_up; }
  const state = document.getElementById("b-state");   // too long beside the buttons: smaller words rather than cut off
  if (state.scrollWidth > state.clientWidth) state.querySelector(".h-thero").classList.add("small");
}
setInterval(() => { if (isAwake() && climateDue(currentView())) loadClimate(); }, 1000);
