/* The Bedroom screen's chart (see web/bedroom.js): both sensors over the chosen range, the target band, the ceiling,
   the hours the humidifier is on, and when it misted. This file loads before the page's own script, so it only declares. */
// The hours the humidifier is on, shaded on the day's and the week's chart (a month's would be stripes)
const onPeriods = c => c.range === "30d" ? [] : c.humidifier.on_periods || [];
function chartSVG(c, w, h) {
  const pad = { l: 46, r: 4, t: 6, b: 24 }, pw = w - pad.l - pad.r, ph = h - pad.t - pad.b, end = c.at;
  const all = c.sensors.flatMap(s => s.history.points).filter(v => v != null);
  const lo = Math.min(25, Math.floor((Math.min(...all, 100) - 3) / 5) * 5), hi = Math.max(55, Math.ceil((Math.max(...all, 0) + 3) / 5) * 5);
  // A day's chart with only a little history shows the last 3 hours instead of an empty day
  const first = Math.min(...c.sensors.map(s => { const i = s.history.points.findIndex(v => v != null); return i < 0 ? Infinity : s.history.start + i * s.history.step; }));
  const short = c.range === "24h" && first > end - 3 * 3600, start = short ? end - 3 * 3600 : c.start, span = end - start;
  const x = t => pad.l + Math.max(0, Math.min(1, (t - start) / span)) * pw, y = v => pad.t + (hi - v) / (hi - lo) * ph;
  // The hours the humidifier is on, as the climate service sends them: a faint band behind everything
  let out = onPeriods(c).map(([from, to]) => `<rect class="b-on" x="${x(from)}" y="${pad.t}" width="${x(to) - x(from)}" height="${ph}"></rect>`).join("");
  out += `<rect class="b-band" x="${pad.l}" y="${y(c.target.high)}" width="${pw}" height="${y(c.target.low) - y(c.target.high)}"></rect>
    <line class="b-limit" x1="${pad.l}" x2="${w - pad.r}" y1="${y(c.target.limit)}" y2="${y(c.target.limit)}"></line>`;
  for (let v = Math.ceil(lo / 10) * 10; v <= hi; v += 10) out += `<line class="b-grid" x1="${pad.l}" x2="${w - pad.r}" y1="${y(v)}" y2="${y(v)}"></line><text x="${pad.l - 6}" y="${y(v) + 6}" text-anchor="end">${v}%</text>`;
  // When the humidifier ran: a strip along the bottom (the day's chart only)
  const sw = c.humidifier.switches;
  sw.forEach((s, i) => { const to = i + 1 < sw.length ? sw[i + 1].at : end;
    if (s.power && to > start) out += `<rect class="b-ran" x="${x(s.at)}" y="${pad.t + ph - 6}" width="${Math.max(3, x(to) - x(s.at))}" height="6"></rect>`; });
  const day = c.range !== "24h";   // longer ranges label days, not hours
  for (const s of [...c.sensors].reverse()) {   // sensor 1 is drawn last, on top. Every reading is drawn, at every range.
    const runs = [[]];
    s.history.points.forEach((v, i) => v == null ? runs.push([]) : runs[runs.length - 1].push(`${x(s.history.start + (i + .5) * s.history.step).toFixed(1)},${y(v).toFixed(1)}`));
    for (const run of runs) if (run.length) out += run.length === 1 ? `<circle style="fill:var(--sensor-${s.id})" cx="${run[0].split(",")[0]}" cy="${run[0].split(",")[1]}" r="4"></circle>`
      : `<polyline class="b-line" style="stroke:var(--sensor-${s.id});stroke-width:${s.id === 1 ? 3 : 7}" points="${run.join(" ")}"></polyline>`;
  }
  // Time labels on round clock times: every hour or 6 hours, every midnight, or every 7th midnight
  const hours = short ? 1 : day ? 24 : 6, nth = c.range === "30d" ? 7 : 1;
  let count = 0;
  for (let t = Math.ceil(start / 3600) * 3600; t < end; t += 3600) {
    const d = fromUTC(t * 1000);
    if (d.getUTCHours() % hours || count++ % nth || x(t) < pad.l + 30 || x(t) > w - 30) continue;
    out += `<line class="b-grid" x1="${x(t)}" x2="${x(t)}" y1="${pad.t}" y2="${pad.t + ph}"></line>
      <text x="${x(t)}" y="${h - 4}" text-anchor="middle">${day ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}` : hhmm(d)}</text>`;
  }
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" data-short="${short ? hhmm(fromUTC(first * 1000)) : ""}" aria-label="Humidity at both sensors, ${RANGES[c.range]}">${out}</svg>`;
}
