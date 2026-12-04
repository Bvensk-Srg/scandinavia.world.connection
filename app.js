/* Scandinavian Route Development Dashboard — vanilla JS, Chart.js from CDN.
   Loads site/data/*.json. Files with "_placeholder": true are labelled on screen. */

const DATA_FILES = ["metrics", "segments", "candidates", "model", "assumptions", "route_review"];
const D = {};                       // loaded data
const charts = {};                  // Chart.js instances by id

// Chart palette: same colours, same order on every page (SPEC 9b)
const PALETTE = ["#4FA3D1", "#1F5F8B", "#A8D8F0", "#3FD0C9", "#E07A5F", "#0B2545"];
const C = { glacier: "#4FA3D1", fjord: "#1F5F8B", ice: "#A8D8F0", aurora: "#3FD0C9", ember: "#E07A5F", night: "#0B2545" };

const COUNTRY_NAMES = { DK: "Denmark", SE: "Sweden", NO: "Norway" };

/* ---------------------------------------------------------------- helpers -- */
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtInt = (x) => (x == null || isNaN(x) ? "—" : Math.round(x).toLocaleString("en-GB"));
const fmtEur = (x) => (x == null || isNaN(x) ? "—" : "EUR " + (Math.round(x) || 0).toLocaleString("en-GB"));  // || 0 avoids "-0"
// Short money format for big totals in KPI tiles: EUR 1.36 bn / EUR 33.9 M
const fmtEurShort = (x) => (x == null || isNaN(x) ? "—" : Math.abs(x) >= 1e9 ? `EUR ${(x / 1e9).toFixed(2)} bn`
  : Math.abs(x) >= 1e7 ? `EUR ${(x / 1e6).toFixed(1)} M` : fmtEur(x));
const fmtPct = (x, d = 0) => (x == null || isNaN(x) ? "—" : (x * 100).toFixed(d) + "%");
const fmt3 = (x) => (x == null || isNaN(x) ? "—" : Number(x).toFixed(3));
const signCls = (x) => (x > 0 ? "pos" : x < 0 ? "neg" : "");

function placeholderBadge(file) {
  return D[file] && D[file]._placeholder ? `<span class="badge-placeholder" title="${esc(D[file]._note || "")}">Placeholder data</span>` : "";
}

/* Flags: inline SVG Nordic crosses for DK/SE/NO; flagcdn images for others,
   falling back to the ISO code if the image fails. Never emoji. */
const NORDIC = {
  DK: { bg: "#C8102E", cross: "#FFFFFF" },
  SE: { bg: "#006AA7", cross: "#FECC02" },
  NO: { bg: "#BA0C2F", cross: "#FFFFFF", inner: "#00205B" },
};
function nordicSvg(cc) {
  const f = NORDIC[cc];
  // 20x14 box, vertical bar offset to the hoist side
  let s = `<svg viewBox="0 0 20 14" aria-hidden="true"><rect width="20" height="14" fill="${f.bg}"/>`;
  s += `<rect x="5" y="0" width="${f.inner ? 4 : 3}" height="14" fill="${f.cross}"/>`;
  s += `<rect x="0" y="${f.inner ? 5 : 5.5}" width="20" height="${f.inner ? 4 : 3}" fill="${f.cross}"/>`;
  if (f.inner) {
    s += `<rect x="6" y="0" width="2" height="14" fill="${f.inner}"/><rect x="0" y="6" width="20" height="2" fill="${f.inner}"/>`;
  }
  return s + "</svg>";
}
function flag(cc) {
  if (!cc) return "";
  cc = String(cc).toUpperCase();
  const label = COUNTRY_NAMES[cc] || cc;
  if (NORDIC[cc]) return `<span class="flag" title="${label}">${nordicSvg(cc)}</span>`;
  const code = esc(cc);
  return `<span class="flag" title="${code}"><img src="https://flagcdn.com/w40/${code.toLowerCase()}.png" alt="" loading="lazy"
    onerror="this.parentNode.outerHTML='<span class=&quot;flag-code&quot;>${code}</span>'"></span>`;
}
const withFlag = (cc, text) => `${flag(cc)}${esc(text)}`;

function makeChart(id, config) {
  if (charts[id]) charts[id].destroy();
  const el = document.getElementById(id);
  if (!el || typeof Chart === "undefined") return;
  charts[id] = new Chart(el, config);
}
const baseOptions = (extra = {}) => ({
  responsive: true,
  maintainAspectRatio: true,
  plugins: { legend: { labels: { font: { family: "Inter" }, color: C.night } } },
  scales: {
    x: { grid: { color: "#E6F0F7" }, ticks: { color: C.night } },
    y: { grid: { color: "#E6F0F7" }, ticks: { color: C.night } },
  },
  ...extra,
});

function downloadCsv(filename, rows, columns) {
  const head = columns.join(",");
  const body = rows.map((r) => columns.map((c) => {
    const v = r[c] ?? "";
    return /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v;
  }).join(","));
  const blob = new Blob([[head, ...body].join("\n")], { type: "text/csv" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: filename });
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ---------------------------------------------------------------- loading -- */
async function loadData() {
  await Promise.all(DATA_FILES.map(async (f) => {
    try {
      const r = await fetch(`data/${f}.json`, { cache: "no-store" });
      D[f] = r.ok ? await r.json() : null;
    } catch { D[f] = null; }
  }));
  D.candidates = expandCandidates(D.candidates);
}

/* candidates.json is compact (pipeline/09_candidates.py): rows are lists in
   "columns" order and airports are stored once. Expand to one object per row. */
function expandCandidates(c) {
  if (!c || !c.columns) return c;
  const ap = c.airports || {};
  const featCols = new Set(c.feature_columns || []);
  const rows = c.data.map((arr) => {
    const r = { features: {} };
    c.columns.forEach((col, i) => { if (featCols.has(col)) r.features[col] = arr[i]; r[col] = arr[i]; });
    const [on, oc, occ] = ap[r.origin_icao] || [r.origin_icao, "", ""];
    const [dn, dc, dcc] = ap[r.dest_icao] || [r.dest_icao, "", ""];
    Object.assign(r, { origin_name: on, origin_city: oc, origin_country: occ, dest_name: dn, dest_city: dc, dest_country: dcc });
    r.features.dest_country = dcc;
    return r;
  });
  return { ...c, rows };
}

/* ------------------------------------------------------------------- tabs -- */
function showTab(name) {
  const btn = document.querySelector(`.tab[data-tab="${name}"]`);
  if (!btn) return;
  document.querySelectorAll(".tab").forEach((b) => { b.classList.toggle("active", b === btn); b.setAttribute("aria-selected", b === btn); });
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === name));
  // Charts drawn while hidden have zero size: resize on show
  Object.values(charts).forEach((c) => c.resize());
}

function initTabs() {
  document.querySelectorAll(".tab").forEach((btn) => btn.addEventListener("click", () => {
    showTab(btn.dataset.tab);
    history.replaceState(null, "", "#" + btn.dataset.tab);   // shareable link, e.g. #predict
  }));
  if (location.hash) { showTab(location.hash.slice(1)); window.scrollTo(0, 0); }
  document.querySelectorAll(".subtab").forEach((btn) => btn.addEventListener("click", () => {
    document.querySelectorAll(".subtab").forEach((b) => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".subpanel").forEach((p) => p.classList.toggle("active", p.id === "sub-" + btn.dataset.sub));
  }));
}

/* ------------------------------------------------------- candidates / EV -- */
const candRows = () => (D.candidates && D.candidates.rows) || [];
const evCommercial = (r) => (r.ev_airline || 0) + (r.ev_airport || 0);
const evTotal = (r, city) => evCommercial(r) + (city ? r.ev_city || 0 : 0);
const pairKey = (r) => r.origin_icao + "|" + r.dest_icao;
const chip = (cc, text) => `<span class="chip">${withFlag(cc, text)}</span>`;
const hasAny = (rows, key) => rows.some((r) => r[key] != null);
// Names of the SPEC 7b assumptions still empty in assumptions.json (money impact waits for them)
const impactMissing = () => (D.candidates && D.candidates.impact_missing_assumptions) || [];
const impactPendingText = () => `Tourism balance, CO2 cost, jobs and net economic value appear when these assumptions are filled in: ${impactMissing().join(", ")}.`;

/* Each pair is scored for a summer (April) and a winter (November) launch.
   season "" = keep the season with the higher commercial EV for each pair. */
function bySeason(rows, season) {
  if (season) return rows.filter((r) => r.season === season);
  const best = new Map();
  for (const r of rows) {
    const b = best.get(pairKey(r));
    if (!b || evCommercial(r) > evCommercial(b)) best.set(pairKey(r), r);
  }
  return [...best.values()];
}

function countryOptions(sel) {
  $(sel).innerHTML = `<option value="">All</option>` +
    ["DK", "SE", "NO"].map((c) => `<option value="${c}">${COUNTRY_NAMES[c]}</option>`).join("");
}

/* --------------------------------------------------------------- overview -- */
function initOverview() {
  const rows = candRows();
  countryOptions("#f-country");
  const fillOrigins = () => {
    const cc = $("#f-country").value;
    const origins = [...new Map(rows.filter((r) => !cc || r.origin_country === cc)
      .map((r) => [r.origin_icao, r])).values()].sort((a, b) => a.origin_name.localeCompare(b.origin_name));
    $("#f-origin").innerHTML = `<option value="">All</option>` +
      origins.map((r) => `<option value="${r.origin_icao}">${esc(r.origin_name)} (${r.origin_icao})</option>`).join("");
  };
  fillOrigins();
  $("#f-country").addEventListener("change", () => { fillOrigins(); renderOverview(); });
  ["#f-origin", "#f-season", "#f-city"].forEach((s) => $(s).addEventListener("change", renderOverview));
  renderOverview();
}

function filteredCandidates() {
  const cc = $("#f-country").value, o = $("#f-origin").value;
  return bySeason(candRows(), $("#f-season").value)
    .filter((r) => (!cc || r.origin_country === cc) && (!o || r.origin_icao === o));
}

function renderOverview() {
  const rows = filteredCandidates();
  const city = $("#f-city").checked;
  const cc = $("#f-country").value, o = $("#f-origin").value;

  // Flags of the current selection, next to the filters
  const sel = o ? candRows().find((r) => r.origin_icao === o) : null;
  $("#f-flags").innerHTML = sel ? chip(sel.origin_country, sel.origin_name)
    : cc ? chip(cc, COUNTRY_NAMES[cc]) : ["DK", "SE", "NO"].map((c) => chip(c, COUNTRY_NAMES[c])).join("");

  const count = (f) => rows.filter((r) => r.flag === f).length;
  const total = rows.reduce((s, r) => s + evTotal(r, city), 0);
  const meanP = rows.length ? rows.reduce((s, r) => s + r.p_survive, 0) / rows.length : null;
  const needInc = rows.filter((r) => r.min_incentive > 0);
  const kpi = (label, value, sub = "") =>
    `<div class="kpi"><span class="kpi-label">${label}</span><span class="kpi-value">${value}</span><span class="kpi-sub">${sub}</span></div>`;
  $("#kpis").innerHTML = [
    kpi("Candidate new routes", fmtInt(rows.length), "airport pairs with no service in 2024"),
    kpi("Commercial / public support / skip", `${count("commercial")} / ${count("public-support")} / ${count("skip")}`, "decision flag per route"),
    kpi("Mean survival probability", fmtPct(meanP), "service still running 12–15 months after launch"),
    kpi("Routes needing an incentive", fmtInt(needInc.length),
      `airline expects a loss; total minimum incentive ${fmtEurShort(needInc.reduce((s, r) => s + r.min_incentive, 0))}`),
    kpi(city ? "Expected value incl. city" : "Commercial expected value", fmtEurShort(total),
      city ? "airline + airport + city, all routes" : "airline + airport, all routes"),
  ].join("");

  // Chart: expected value by origin airport (top 15)
  const byOrigin = new Map();
  rows.forEach((r) => {
    const g = byOrigin.get(r.origin_icao) || { name: r.origin_name, airline: 0, airport: 0, city: 0 };
    g.airline += r.ev_airline; g.airport += r.ev_airport; g.city += r.ev_city || 0;
    byOrigin.set(r.origin_icao, g);
  });
  const top = [...byOrigin.values()].sort((a, b) => (b.airline + b.airport + (city ? b.city : 0)) - (a.airline + a.airport + (city ? a.city : 0))).slice(0, 15);
  const ds = [
    { label: "Airline", data: top.map((g) => g.airline / 1e6), backgroundColor: PALETTE[0] },
    { label: "Airport", data: top.map((g) => g.airport / 1e6), backgroundColor: PALETTE[1] },
  ];
  if (city) ds.push({ label: "City value", data: top.map((g) => g.city / 1e6), backgroundColor: PALETTE[3] });
  makeChart("chart-origins", {
    type: "bar",
    data: { labels: top.map((g) => g.name), datasets: ds },
    options: baseOptions({ indexAxis: "y",
      scales: { x: { stacked: true, title: { display: true, text: "EUR million" }, grid: { color: "#E6F0F7" } }, y: { stacked: true, grid: { display: false } } } }),
  });
  $("#origin-chart-note").textContent = "Sum of expected value if every candidate route from the airport were launched (top 15). " +
    "It shows where the opportunities are, not a plan.";

  // Wider economic impact by origin city (SPEC 7b). Jobs, connectivity and regional access sit beside the money.
  const showNet = hasAny(rows, "net_economic_value");
  const byCity = new Map();
  rows.forEach((r) => {
    const k = r.origin_city || r.origin_name;
    const g = byCity.get(k) || { city: k, cc: r.origin_country, routes: 0, ev: 0, tourism: 0, balance: 0, co2_cost: 0,
      net: 0, jobs: 0, links: 0, regional: 0 };
    g.routes += 1; g.ev += evCommercial(r); g.tourism += r.tourism || 0;
    g.balance += r.tourism_balance || 0; g.co2_cost += r.co2_cost || 0; g.net += r.net_economic_value || 0;
    g.jobs += r.jobs || 0; g.links += r.connectivity || 0; g.regional = Math.max(g.regional, r.regional_access || 0);
    byCity.set(k, g);
  });
  $("#impact-badge").innerHTML = placeholderBadge("candidates");
  $("#impact-pending").innerHTML = showNet ? "" : `<span class="pending">${impactPendingText()}</span>`;
  const sortVal = (g) => (showNet ? g.net : g.ev + (city ? g.tourism : 0));
  const list = [...byCity.values()].sort((a, b) => sortVal(b) - sortVal(a));
  const money = (v, neg) => (showNet ? `<td class="num ${neg ? "neg" : signCls(v)}">${fmtEurShort(neg ? -v : v)}</td>` : "");
  $("#impact-table").innerHTML = `<thead><tr><th>City</th><th class="num">Candidate routes</th>
      <th class="num">Airline + airport</th><th class="num">Tourism spending</th>
      ${showNet ? `<th class="num">CO2 cost</th><th class="num" title="Airline + airport + tourism − CO2 cost">Net economic value</th>
      <th class="num beside" title="Tourism spending of visitors minus residents' spending abroad. Shown separately, not in the net value">Tourism balance (in − out)</th>` : ""}
      <th class="num beside">Jobs</th><th class="num beside" title="Candidate routes to a major hub or capital">Hub links</th>
      <th class="beside" title="Remote origin (more than ${(D.candidates && D.candidates.regional_access_km) || 250} km from CPH, OSL and ARN)">Remote</th></tr></thead>
    <tbody>${list.map((g) => `<tr><td>${withFlag(g.cc, g.city)}</td><td class="num">${g.routes}</td>
      <td class="num ${signCls(g.ev)}">${fmtEurShort(g.ev)}</td><td class="num pos">${fmtEurShort(g.tourism)}</td>
      ${money(g.co2_cost, true)}${money(g.net, false)}${showNet ? `<td class="num beside ${signCls(g.balance)}">${fmtEurShort(g.balance)}</td>` : ""}
      <td class="num beside">${showNet ? fmtInt(g.jobs) : "—"}</td><td class="num beside">${fmtInt(g.links)}</td>
      <td class="beside">${g.regional ? '<span class="pill keep">yes</span>' : ""}</td></tr>`).join("")
      || `<tr><td colspan="10">No candidates match the filters.</td></tr>`}</tbody>`;
}

/* --------------------------------------------------------------- segments -- */
function renderSegments() {
  const s = D.segments;
  $("#seg-badge").innerHTML = placeholderBadge("segments") ||
    (s && s.chosen_k ? `<span class="chip">chosen k = ${s.chosen_k} · ${fmtInt(s.n_destinations)} destinations</span>` : "");
  if (!s) return;
  const line = (id, label, values, color, ytitle) => makeChart(id, {
    type: "line",
    data: { labels: s.k_range, datasets: [{ label, data: values, borderColor: color, backgroundColor: color, tension: .25,
      pointRadius: s.k_range.map((k) => (k === s.chosen_k ? 7 : 3)),
      pointBackgroundColor: s.k_range.map((k) => (k === s.chosen_k ? C.aurora : color)) }] },
    options: baseOptions({ plugins: { legend: { display: false } },
      scales: { x: { title: { display: true, text: "number of segments k" }, grid: { color: "#E6F0F7" } },
        y: { title: { display: true, text: ytitle }, grid: { color: "#E6F0F7" } } } }),
  });
  line("chart-elbow", "Inertia", s.inertia, PALETTE[0], "inertia (lower = tighter)");
  line("chart-silhouette", "Silhouette", s.silhouette, PALETTE[1], "silhouette (higher = better separated)");

  const nCand = new Map();
  bySeason(candRows(), "").forEach((r) => nCand.set(r.segment, (nCand.get(r.segment) || 0) + 1));
  $("#seg-cards").innerHTML = (s.segments || []).map((g) => {
    const m = g.means || {};
    const means = g.means ? `<div class="means">Average: ${fmtInt(Math.pow(10, m.log_pax))} passengers (geometric) ·
      growth since 2019 ${m.growth_5y >= 0 ? "+" : ""}${m.growth_5y.toFixed(2)} · summer share ${fmtPct(m.summer_share)} ·
      ${m.n_scandi_origins.toFixed(1)} Scandinavian origins · ${fmtInt(m.avg_distance_km)} km</div>` : "";
    return `
    <div class="card seg-card">
      <h3>${esc(g.name)}</h3>
      <div class="seg-size">${fmtInt(g.size)} <span class="kpi-sub">destinations</span></div>
      <div class="kpi-sub">${fmtInt(nCand.get(g.name) || 0)} candidate new routes to this segment</div>
      <dl><dt>Value</dt><dd>${esc(g.value)}</dd><dt>Action</dt><dd>${esc(g.action)}</dd></dl>
      ${means}
      <ul>${(g.top_destinations || []).map((d) => `<li>${withFlag(d.country, d.name)}</li>`).join("")}</ul>
    </div>`;
  }).join("");
}

/* ---------------------------------------------------- model in the browser -- */
// Gradient boosting exported by pipeline/07b_export_model.py (site/data/model.json).
// Each tree is a list of nodes: split {f, t, l, r} or leaf {v}.
// Prediction = sigmoid(init_log_odds + learning_rate * sum of leaf values).
// `features` is an object of feature values; dest_is_<CC> flags are filled from
// features.dest_country when not given. Values are rounded to float32 before
// comparing, exactly as scikit-learn does, so results match Python.
function featureVector(features, m) {
  return m.feature_order.map((name) => {
    if (name.startsWith("dest_is_") && features[name] === undefined) {
      return String(features.dest_country || "").toUpperCase() === name.slice(8) ? 1 : 0;
    }
    return Number(features[name]);
  });
}

function predictProbaWith(m, features) {
  if (!m || !m.trees || m.trees.length === 0) return null;
  const x = featureVector(features, m).map(Math.fround);
  if (x.some((v) => Number.isNaN(v))) return null;   // a feature is missing
  let z = m.init_log_odds;
  for (const tree of m.trees) {
    let i = 0;
    while (tree[i].v === undefined) {
      const n = tree[i];
      i = x[n.f] <= n.t ? n.l : n.r;
    }
    z += m.learning_rate * tree[i].v;
  }
  return 1 / (1 + Math.exp(-z));
}

function predictProba(features) {
  return predictProbaWith(D.model, features);
}

function drivers(features) {
  const m = D.model, base = predictProba(features);
  if (base == null || !m.train_medians) return [];
  return m.feature_order.map((f) => {
    if (m.train_medians[f] === undefined) return null;
    const alt = predictProba({ ...features, [f]: m.train_medians[f] });
    return { feature: f, delta: base - alt };   // + = this value raises survival vs median
  }).filter(Boolean).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 6);
}

/* ---------------------------------------------------------------- predict -- */
const FEATURE_INPUTS = {
  distance_km: { label: "Distance (km)", type: "number", step: 10 },
  launch_month: { label: "Launch month", type: "number", min: 1, max: 12 },
  launch_season: { label: "Summer launch (1/0)", type: "number", min: 0, max: 1 },
  launch_year: { label: "Launch year", type: "number" },
  origin_pax_12m: { label: "Origin pax, last 12m", type: "number", step: 10000 },
  origin_is_hub: { label: "Origin is hub (1/0)", type: "number", min: 0, max: 1 },
  dest_scandi_links: { label: "Dest. Scandi links", type: "number", min: 0 },
  dest_scandi_pax_12m: { label: "Dest. Scandi pax, 12m", type: "number", step: 10000 },
  domestic: { label: "Domestic (1/0)", type: "number", min: 0, max: 1 },
  intra_scandi: { label: "Intra-Scandinavian (1/0)", type: "number", min: 0, max: 1 },
  previously_served: { label: "Previously served (1/0)", type: "number", min: 0, max: 1 },
  dest_country: { label: "Destination country (ISO-2)", type: "text" },   // becomes dest_is_<CC> flags
};
const featureLabel = (f) => (f.startsWith("dest_is_") ? `Destination in ${f.slice(8)}` : (FEATURE_INPUTS[f] || {}).label || f);

// Money assumptions (site/data/assumptions.json) by key
const A = (key) => {
  const it = ((D.assumptions && D.assumptions.items) || []).find((a) => a.key === key);
  return it ? Number(it.value) : NaN;
};

/* Expected passengers for a route: segment x origin_is_hub lookup from training launches
   (09_candidates.py). surv = surviving launches (airport, city, tourism, CO2, jobs, G_air),
   fail = failed launches (L_air). Unknown group -> overall medians. */
function paxFor(segment, hub) {
  const lk = (D.candidates && D.candidates.expected_pax_lookup) || null;
  const base = (D.candidates && D.candidates.expected_pax) || (D.metrics && D.metrics.main.expected_value.expected_pax);
  if (!lk) return { surv: base, fail: null, survAll: base, failAll: null };
  const g = lk.rows.find((x) => x.segment === segment && x.origin_is_hub === (Number(hub) === 1 ? 1 : 0));
  return { surv: g ? g.used_survived : lk.overall_survived, fail: g ? g.used_failed : lk.overall_failed,
    survAll: lk.overall_survived, failAll: lk.overall_failed };
}

/* Same formulas as expected_values() in pipeline/07_model.py, with the per-route
   expected passengers and G_air / L_air scaled by them (09_candidates.py). */
function expectedValues(p, domestic, pax) {
  pax = pax || paxFor(null, 0);
  const exp = pax.surv;
  const gAir = A("G_air") * (pax.survAll ? pax.surv / pax.survAll : 1);
  const lAir = A("L_air") * (pax.failAll ? pax.fail / pax.failAll : 1);
  const share = domestic ? A("inbound_share_domestic") : A("inbound_share");
  const ev = {
    airline: p * gAir - (1 - p) * lAir,
    airport: p * A("airport_charge_per_pax") * exp,
    city: p * share * (exp / 2) * A("visitor_spend_per_trip"),
  };
  ev.minIncentive = Math.max(0, -ev.airline);
  const commercial = ev.airline + ev.airport;
  ev.flag = commercial > 0 ? "commercial" : commercial + ev.city > 0 ? "public-support" : "skip";
  return ev;
}

/* Wider economic impact (SPEC 7b), same formulas as economic_impact() in
   pipeline/09_candidates.py. Missing assumptions give null. */
function economicImpact(p, domestic, distanceKm, exp) {
  exp = exp || (D.candidates && D.candidates.expected_pax) || 0;
  const share = domestic ? A("inbound_share_domestic") : A("inbound_share");
  const trips = exp / 2, ok = (x) => !Number.isNaN(x);
  const tourism = p * share * trips * A("visitor_spend_per_trip");
  const money_leaving = ok(A("spend_abroad_per_trip")) ? (domestic ? 0 : p * (1 - share) * trips * A("spend_abroad_per_trip")) : null;
  const co2_cost = ok(A("co2_kg_per_pax_km")) && ok(A("carbon_price_eur_per_t"))
    ? p * exp * distanceKm * A("co2_kg_per_pax_km") / 1000 * A("carbon_price_eur_per_t") : null;
  const jobs = ok(A("jobs_per_million_pax")) ? p * exp / 1e6 * A("jobs_per_million_pax") : null;
  return { tourism, money_leaving, co2_cost, jobs };
}

function initPredict() {
  const rows = candRows();
  $("#pred-badge").innerHTML = [placeholderBadge("model"), placeholderBadge("candidates")].join(" ");
  const origins = [...new Map(rows.map((r) => [r.origin_icao, r])).values()].sort((a, b) => a.origin_name.localeCompare(b.origin_name));
  $("#p-origin").innerHTML = origins.map((r) => `<option value="${r.origin_icao}">${esc(r.origin_name)} (${r.origin_icao})</option>`).join("");
  const fillDest = () => {
    const o = $("#p-origin").value;
    const dests = [...new Map(rows.filter((r) => r.origin_icao === o).map((r) => [r.dest_icao, r])).values()]
      .sort((a, b) => a.dest_name.localeCompare(b.dest_name));
    $("#p-dest").innerHTML = dests.map((r) => `<option value="${r.dest_icao}">${esc(r.dest_name)} (${r.dest_icao})</option>`).join("");
  };
  fillDest();

  $("#p-features").innerHTML = Object.keys(FEATURE_INPUTS).map((f) => {
    const s = FEATURE_INPUTS[f];
    const attrs = ["min", "max", "step"].filter((a) => s[a] !== undefined).map((a) => `${a}="${s[a]}"`).join(" ");
    return `<label>${s.label}<input type="${s.type}" id="feat-${f}" data-feature="${f}" ${attrs}></label>`;
  }).join("");

  const loadRoute = () => { setFeaturesFromRoute(); renderPredict(); };
  $("#p-origin").addEventListener("change", () => { fillDest(); loadRoute(); });
  $("#p-dest").addEventListener("change", loadRoute);
  $("#p-season").addEventListener("change", loadRoute);
  $("#p-reset").addEventListener("click", loadRoute);
  $("#p-features").addEventListener("input", renderPredict);
  $("#p-incentive").addEventListener("input", renderPredict);
  $("#p-set-min").addEventListener("click", () => {
    const el = $("#p-incentive"), step = Number(el.step);
    el.value = Math.min(Number(el.max), Math.ceil((window.__minIncentive || 0) / step) * step);
    renderPredict();
  });
  loadRoute();
}

// Open a route in the Predict tab (used by the action list)
function openInPredict(o, d, season) {
  $("#p-origin").value = o;
  $("#p-origin").dispatchEvent(new Event("change"));
  $("#p-dest").value = d;
  $("#p-season").value = season;
  setFeaturesFromRoute(); renderPredict();
  showTab("predict"); history.replaceState(null, "", "#predict"); window.scrollTo(0, 0);
}

function currentRoute() {
  const o = $("#p-origin").value, d = $("#p-dest").value, s = $("#p-season").value;
  return candRows().find((r) => r.origin_icao === o && r.dest_icao === d && r.season === s);
}

function setFeaturesFromRoute() {
  const r = currentRoute() || {};
  document.querySelectorAll("#p-features input").forEach((el) => {
    const f = el.dataset.feature;
    el.value = ((r.features && r.features[f]) ?? r[f]) ?? "";
  });
  $("#p-incentive").value = 0;
}

function renderPredict() {
  const r = currentRoute();
  $("#p-route").innerHTML = r
    ? `${withFlag(r.origin_country, r.origin_name)} &nbsp;→&nbsp; ${withFlag(r.dest_country, r.dest_name)}
       <span class="kpi-sub">· ${fmtInt(r.distance_km)} km · ${esc(r.segment)}${r.low_confidence
         ? ' · <span class="pill lowconf">low confidence</span>' : ""}</span>` : "No route selected";
  const feats = {};
  document.querySelectorAll("#p-features input").forEach((el) => {
    feats[el.dataset.feature] = el.type === "text" ? el.value.trim() : el.value === "" ? NaN : Number(el.value);
  });

  // Probability from the browser model (same trees as Python)
  const pModel = predictProba(feats);
  const p = pModel ?? (r ? r.p_survive : null);
  $("#p-prob").textContent = fmtPct(p);
  if (p == null) { $("#p-flag").textContent = "—"; $("#p-ev").innerHTML = ""; return; }

  // EV per party from p; the incentive is a transfer from the airport to the airline
  const pax = paxFor(r ? r.segment : null, feats.origin_is_hub);
  const ev = expectedValues(p, feats.domestic === 1, pax);
  window.__minIncentive = ev.minIncentive;
  const inc = Number($("#p-incentive").value);
  $("#p-incentive-val").textContent = inc.toLocaleString("en-GB");
  const air = ev.airline + inc, apt = ev.airport - inc;
  const eco = economicImpact(p, feats.domestic === 1, feats.distance_km, pax.surv);
  // the incentive is a transfer between airline and airport: it cancels out of the net value.
  // Money leaving is not in the net value; it is shown as the tourism balance (inbound - outbound).
  const net = eco.co2_cost == null ? null : air + apt + eco.tourism - eco.co2_cost;
  const balance = eco.money_leaving == null ? null : eco.tourism - eco.money_leaving;
  $("#p-flag").innerHTML = `<span class="pill ${ev.flag}">${ev.flag.replace("-", " ")}</span>`;
  $("#p-incentive-note").innerHTML = ev.minIncentive === 0
    ? "The airline expects a profit without an incentive."
    : air >= 0 ? `With this incentive the airline expects at least to break even (minimum needed: ${fmtEur(ev.minIncentive)}).`
      : `<span class="neg">The airline still expects a loss: it needs ${fmtEur(ev.minIncentive - inc)} more.</span>`;

  $("#p-ev").innerHTML = `<thead><tr><th>Party</th><th class="num">Expected value</th></tr></thead><tbody>
    <tr><td>Airline (incl. incentive)</td><td class="num ${signCls(air)}">${fmtEur(air)}</td></tr>
    <tr><td>Airport (after incentive)</td><td class="num ${signCls(apt)}">${fmtEur(apt)}</td></tr>
    <tr><td>City / region (visitor spending)</td><td class="num ${signCls(ev.city)}">${fmtEur(ev.city)}</td></tr>
    <tr><td>Airline + airport (decides "commercial")</td><td class="num ${signCls(air + apt)}">${fmtEur(air + apt)}</td></tr>
    <tr><td>Minimum incentive (EV airline = 0)</td><td class="num">${fmtEur(ev.minIncentive)}</td></tr>
    <tr><td>Net economic value (airline + airport + tourism − CO2)</td>
      <td class="num ${signCls(net)}"><strong>${net == null ? "—" : fmtEur(net)}</strong></td></tr>
    <tr class="beside-line"><td>Tourism balance (inbound − outbound spending), shown separately, not in the net value</td>
      <td class="num ${signCls(balance)}">${balance == null ? "—" : fmtEur(balance)}</td></tr>
    <tr class="beside-line"><td>Expected passengers if the route survives (${esc(r ? r.segment : "overall")}, ${feats.origin_is_hub === 1 ? "hub" : "non-hub"} origin)</td>
      <td class="num">${fmtInt(pax.surv)}</td></tr></tbody>`;
  $("#p-beside").innerHTML = `<span class="chip">Jobs: ${eco.jobs == null ? "—" : eco.jobs.toFixed(1)}</span>
    <span class="chip">Hub / capital link: ${r && r.connectivity ? "yes" : "no"}</span>
    <span class="chip">Regional access: ${r && r.regional_access ? "remote origin" : "no"}</span>
    <span class="kpi-sub">Shown beside the money, never added to it.</span>`;

  const dr = drivers(feats);
  makeChart("chart-drivers", {
    type: "bar",
    data: {
      labels: dr.length ? dr.map((d) => featureLabel(d.feature)) : ["Model not available"],
      datasets: [{ data: dr.length ? dr.map((d) => d.delta * 100) : [0], backgroundColor: dr.map((d) => (d.delta >= 0 ? C.glacier : C.ember)) }],
    },
    options: baseOptions({ indexAxis: "y", plugins: { legend: { display: false } },
      scales: { x: { title: { display: true, text: "percentage points vs median" }, grid: { color: "#E6F0F7" } }, y: { grid: { display: false } } } }),
  });

  // Stacked bar of economic effects: gains right, costs left (SPEC 7b)
  const parts = [
    ["Airline", air, PALETTE[0]],
    ["Airport", apt, PALETTE[1]],
    ["Tourism spending", eco.tourism, PALETTE[3]],
    ["CO2 cost", eco.co2_cost == null ? null : -eco.co2_cost, PALETTE[4]],
  ].filter(([, v]) => v != null);
  $("#p-econ-note").textContent = net == null ? impactPendingText()
    : `Net economic value ${fmtEur(net)} = the bars to the right minus the bars to the left.`;
  makeChart("chart-econ", {
    type: "bar",
    data: { labels: ["EUR"], datasets: parts.map(([label, v, color]) => ({ label, data: [v], backgroundColor: color })) },
    options: baseOptions({ indexAxis: "y", scales: {
      x: { stacked: true, grid: { color: "#E6F0F7" }, title: { display: true, text: "EUR million" },
        ticks: { maxRotation: 0, callback: (v) => (v / 1e6).toLocaleString("en-GB") } },
      y: { stacked: true, grid: { display: false } } } }),
  });
}

/* ----------------------------------------------------------- action list -- */
const CAND_COLS = ["rank", "season", "origin_icao", "origin_name", "origin_country", "dest_icao", "dest_name", "dest_country",
  "distance_km", "segment", "p_survive", "ev_airline", "ev_airport", "ev_city", "ev_commercial", "flag", "min_incentive",
  "low_confidence", "top_pick", "exp_pax", "tourism", "co2_cost", "net_economic_value", "money_leaving", "tourism_balance"];
const REVIEW_COLS = ["origin_icao", "origin_name", "origin_country", "dest_icao", "dest_name", "dest_country", "segment",
  "months_served", "pax_2024", "pax_2023_same_months", "pax_trend", "load_factor", "flights_per_month", "seats_per_flight",
  "basis", "action", "new_in_2024"];
const PAGE = 100;
let actionLimit = PAGE;

function initActions() {
  countryOptions("#a-country");
  const segs = [...new Set(candRows().map((r) => r.segment))].sort();
  $("#a-segment").innerHTML = `<option value="">All</option>` + segs.map((s) => `<option>${esc(s)}</option>`).join("");
  ["#a-season", "#a-country", "#a-flag", "#a-segment", "#a-lowconf", "#a-top"].forEach((s) =>
    $(s).addEventListener("change", () => { actionLimit = PAGE; renderActions(); }));
  $("#a-search").addEventListener("input", () => { actionLimit = PAGE; renderActions(); });
  $("#a-more").addEventListener("click", () => { actionLimit += PAGE; renderActions(); });
  $("#dl-cand").addEventListener("click", () => {
    const s = $("#a-season").value || "best-season";
    downloadCsv(`candidates_${s}.csv`, actionRows().map((r) => ({ ...r, ev_commercial: evCommercial(r) })), CAND_COLS);
  });
  // Click a route to open it in Predict & what-if
  $("#cand-table").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-o]");
    if (tr) openInPredict(tr.dataset.o, tr.dataset.d, tr.dataset.s);
  });
  renderActions();
  initReview();
}

function actionRows() {
  const cc = $("#a-country").value, fl = $("#a-flag").value, sg = $("#a-segment").value;
  const lc = $("#a-lowconf").checked, q = $("#a-search").value.trim().toLowerCase();
  const top = $("#a-top").checked;
  const match = (r) => !q || [r.origin_icao, r.origin_name, r.origin_city, r.dest_icao, r.dest_name, r.dest_city]
    .some((v) => String(v || "").toLowerCase().includes(q));
  // Top picks are set per season; with "best season" a pair shows its best top-pick season
  return bySeason(top ? candRows().filter((r) => r.top_pick) : candRows(), $("#a-season").value)
    .filter((r) => (!cc || r.origin_country === cc) && (!fl || r.flag === fl) && (!sg || r.segment === sg)
      && (lc || !r.low_confidence) && match(r))
    .sort((a, b) => a.rank - b.rank);
}

function renderActions() {
  const rows = actionRows();
  const cc = $("#a-country").value;
  $("#a-flags").innerHTML = cc ? chip(cc, COUNTRY_NAMES[cc]) : ["DK", "SE", "NO"].map((c) => chip(c, COUNTRY_NAMES[c])).join("");
  $("#cand-badge").innerHTML = placeholderBadge("candidates");
  const showNet = hasAny(rows, "net_economic_value");
  const shown = rows.slice(0, actionLimit);
  const tp = D.candidates && D.candidates.top_picks_rule;
  $("#a-count").innerHTML = `${fmtInt(rows.length)} routes match; showing ${fmtInt(shown.length)}. Ranked by EV airline + airport;
    low-confidence routes (regional long-haul) last. ${$("#a-top").checked && tp ? `Top picks: the best ${tp.hub} routes per hub
    (CPH, OSL, ARN) and the best ${tp.other} per other airport, per season, low-confidence routes left out.` : ""}
    Net economic value = airline + airport + tourism − CO2 cost. Click a route to open it in Predict &amp; what-if.
    ${showNet ? "" : `<span class="pending">${impactPendingText()}</span>`}`;
  $("#cand-table").innerHTML = `<thead><tr><th>#</th><th>Season</th><th>Origin</th><th>Destination</th><th>Segment</th>
      <th class="num">Distance</th><th class="num">P(survive)</th><th class="num">EV airline + airport</th><th>Flag</th>
      <th class="num">Minimum incentive</th>${showNet ? `<th class="num" title="Airline + airport + tourism − CO2 cost (money leaving is shown separately as the tourism balance)">Net economic value</th>` : ""}</tr></thead>
    <tbody>${shown.map((r, i) => `<tr class="clickable" data-o="${r.origin_icao}" data-d="${r.dest_icao}" data-s="${r.season}">
      <td>${i + 1}</td><td>${r.season}</td><td>${withFlag(r.origin_country, r.origin_name)}</td>
      <td>${withFlag(r.dest_country, r.dest_name)}</td><td>${esc(r.segment)}</td><td class="num">${fmtInt(r.distance_km)} km</td>
      <td class="num">${fmtPct(r.p_survive)}</td><td class="num ${signCls(evCommercial(r))}">${fmtEur(evCommercial(r))}</td>
      <td><span class="pill ${esc(r.flag)}">${esc(String(r.flag).replace("-", " "))}</span>${r.top_pick
        ? ' <span class="pill top-pick" title="Capacity rule: top 3 per hub, top 1 per other airport, per season">top pick</span>' : ""}${r.low_confidence
        ? ' <span class="pill lowconf" title="Long-haul from a regional airport: outside the model\'s experience">low confidence</span>' : ""}</td>
      <td class="num">${fmtEur(r.min_incentive)}</td>${showNet ? `<td class="num ${signCls(r.net_economic_value)}">${fmtEur(r.net_economic_value)}</td>` : ""}</tr>`).join("")
      || `<tr><td colspan="11">No routes match the filters.</td></tr>`}</tbody>`;
  $("#a-more").style.display = rows.length > shown.length ? "" : "none";
}

/* Existing route review (SPEC 8b): rule-based, from pipeline/10_route_review.py */
let reviewLimit = PAGE;
const reviewReal = () => D.route_review && !D.route_review._placeholder;

function initReview() {
  const rr = D.route_review || {};
  countryOptions("#r-country");
  const segs = [...new Set((rr.rows || []).map((r) => r.segment))].sort();
  $("#r-segment").innerHTML = `<option value="">All</option>` + segs.map((s) => `<option>${esc(s)}</option>`).join("");
  ["#r-action", "#r-country", "#r-segment"].forEach((s) =>
    $(s).addEventListener("change", () => { reviewLimit = PAGE; renderReview(); }));
  $("#r-search").addEventListener("input", () => { reviewLimit = PAGE; renderReview(); });
  $("#r-more").addEventListener("click", () => { reviewLimit += PAGE; renderReview(); });
  $("#dl-review").addEventListener("click", () => {
    if (reviewReal()) downloadCsv(`route_review_${$("#r-action").value || "all"}.csv`, reviewRows(), REVIEW_COLS);
  });
  const t = rr.thresholds;
  if (t) $("#r-rule").innerHTML = `Rule-based review of every route served in ${rr.data_year}, not a trained model.
    <strong>Increase</strong>: load factor ≥ ${fmtPct(t.lf_increase)} and passengers growing vs the same months of ${rr.compare_year}.
    <strong>Reduce</strong> (fewer flights or a smaller aircraft): load factor &lt; ${fmtPct(t.lf_reduce)} and passengers falling.
    <strong>Keep</strong>: everything else, including routes new in ${rr.data_year}. Thresholds are documented assumptions.
    Load factor = passengers on board / seats; flights counted in both directions. ${esc(rr.excluded ? "Left out: " + rr.excluded + "." : "")}
    ${rr.n_trend_only ? `${rr.n_trend_only} routes have no seat data and use the passenger trend only.` : "Seat and flight data are available for every route."}`;
  renderReview();
}

function reviewRows() {
  const rows = reviewReal() ? D.route_review.rows || [] : [];
  const ac = $("#r-action").value, cc = $("#r-country").value, sg = $("#r-segment").value;
  const q = $("#r-search").value.trim().toLowerCase();
  const match = (r) => !q || [r.origin_icao, r.origin_name, r.dest_icao, r.dest_name]
    .some((v) => String(v || "").toLowerCase().includes(q));
  return rows.filter((r) => (!ac || r.action === ac) && (!cc || r.origin_country === cc) && (!sg || r.segment === sg) && match(r));
}

function renderReview() {
  const real = reviewReal();
  const rows = reviewRows();
  const shown = rows.slice(0, reviewLimit);
  const cc = $("#r-country").value;
  $("#r-flags").innerHTML = cc ? chip(cc, COUNTRY_NAMES[cc]) : ["DK", "SE", "NO"].map((c) => chip(c, COUNTRY_NAMES[c])).join("");
  $("#review-badge").innerHTML = real ? "" : `<span class="pending">Filled in step F4 (existing route review).</span>`;
  $("#dl-review").disabled = !real;
  const n = (a) => rows.filter((r) => r.action === a).length;
  $("#r-count").innerHTML = real ? `${fmtInt(rows.length)} routes match (increase ${n("increase")} · keep ${n("keep")} · reduce ${n("reduce")});
    showing ${fmtInt(shown.length)}. Sorted: increase, then reduce, then keep; busiest first.` : "";
  $("#review-table").innerHTML = `<thead><tr><th>Origin</th><th>Destination</th><th>Segment</th>
      <th class="num">Passengers ${real ? D.route_review.data_year : ""}</th><th class="num">Trend vs ${real ? D.route_review.compare_year : "prior year"}</th>
      <th class="num">Load factor</th><th class="num">Flights / month</th><th class="num">Seats / flight</th><th>Action</th></tr></thead>
    <tbody>${shown.map((r) => `<tr><td>${withFlag(r.origin_country, r.origin_name)}</td><td>${withFlag(r.dest_country, r.dest_name)}</td>
      <td>${esc(r.segment)}</td><td class="num">${fmtInt(r.pax_2024)}</td>
      <td class="num ${signCls(r.pax_trend)}">${r.pax_trend == null ? (r.new_in_2024 ? "new" : "—") : (r.pax_trend > 0 ? "+" : "") + fmtPct(r.pax_trend, 1)}</td>
      <td class="num">${fmtPct(r.load_factor, 1)}</td><td class="num">${fmtInt(r.flights_per_month)}</td>
      <td class="num">${fmtInt(r.seats_per_flight)}</td>
      <td><span class="pill ${esc(r.action)}">${esc(r.action)}</span>${r.basis === "trend only" ? ' <span class="kpi-sub">trend only</span>' : ""}</td></tr>`).join("")
      || `<tr><td colspan="9">${real ? "No routes match the filters." : "No rows yet: the existing route review is built in step F4."}</td></tr>`}</tbody>`;
  $("#r-more").style.display = rows.length > shown.length ? "" : "none";
}

/* Expected passengers lookup and the change to net economic value (09_candidates.py, 4 Dec) */
function renderExpectedPax(lk) {
  const card = $("#mc-pax-card");
  if (!lk || !lk.rows) { card.style.display = "none"; return; }
  card.style.display = "";
  $("#mc-pax-note").textContent = `Median passengers in the first 12 months of training launches (2006–2018), by destination segment and
    whether the origin is a hub. Groups with fewer than ${lk.min_group} launches (*) use the overall median
    (${fmtInt(lk.overall_survived)} surviving, ${fmtInt(lk.overall_failed)} failed).`;
  const v = (n, used, fb) => `${fmtInt(used)}${fb ? "*" : ""}`;
  $("#mc-pax-table").innerHTML = `<thead><tr><th>Destination segment</th><th>Origin</th>
      <th class="num">Survived: n</th><th class="num">Expected pax</th><th class="num">Failed: n</th><th class="num">Expected pax</th></tr></thead>
    <tbody>${lk.rows.map((r) => `<tr><td>${esc(r.segment)}</td><td>${r.origin_is_hub ? "hub" : "other"}</td>
      <td class="num">${r.n_survived}</td><td class="num">${v(r.n_survived, r.used_survived, r.fallback_survived)}</td>
      <td class="num">${r.n_failed}</td><td class="num">${v(r.n_failed, r.used_failed, r.fallback_failed)}</td></tr>`).join("")}</tbody>`;
  const items = [
    ["Expected passengers per route",
      `Before, every route used one figure (${fmtInt(lk.overall_survived)}). Now the surviving-launch median of the route's group sets airport,
       city and tourism value, CO2 and jobs, and scales the airline gain (G_air); the failed-launch median scales the airline loss (L_air).
       G_air and L_air were built as profit or loss per passenger × the overall median, so a fallback group keeps them unchanged.`],
    ["Net economic value",
      `Now airline + airport + tourism − CO2 cost. Money leaving (residents' spending abroad) is no longer subtracted: it is not lost because
       of the route (residents would travel anyway, by another route), and the outbound figure (long holidays incl. package prices) is not like
       for like with inbound spending (city trips). It is shown separately as the tourism balance (inbound − outbound spending).`],
    ["What did not change",
      `The model, its features and the threshold (${(D.metrics && D.metrics.main.expected_value.threshold) ?? "—"}, chosen on validation with the single
       expected-passengers figure) are unchanged; nothing was refitted or re-tuned. The decision flags now use each route's own expected value.`],
  ];
  $("#mc-changes").innerHTML = items.map(([t, x]) => `<li><strong>${esc(t)}</strong>${esc(x.replace(/\s+/g, " "))}</li>`).join("");
}

/* Where the model fails (step G2, from pipeline/12_failure_patterns.py) */
function renderDiagnostics(d) {
  if (!d) { $("#mc-diag").innerHTML = ""; return; }
  const sgn = (x) => (x >= 0 ? "+" : "") + fmt3(x);
  const tbl = (title, rows) => `<div><h3>${title}</h3><div class="table-wrap"><table class="diag-table"><thead><tr><th>${title.split(" by ")[1] || ""}</th>
      <th class="num">Launches</th><th class="num">Failed</th><th class="num">AUC main</th><th class="num">AUC baseline</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(r.group)}</td><td class="num">${r.n}</td><td class="num">${r.failed}</td>
      <td class="num">${r.auc_main == null ? "—" : fmt3(r.auc_main)}</td><td class="num">${r.auc_baseline == null ? "—" : fmt3(r.auc_baseline)}</td></tr>`).join("")}</tbody></table></div></div>`;
  $("#mc-diag").innerHTML = `<div class="nordic-divider" aria-hidden="true"></div>
    <h3>Post-test diagnostics</h3>
    <p class="note"><strong>Diagnostics after the single test evaluation:</strong> they describe the result and were not used to choose or change
      any model, feature or threshold. Test AUC: main ${fmt3(d.auc_test_main)}, baseline ${fmt3(d.auc_test_baseline)}.
      Main − baseline, paired bootstrap 95% interval (${fmtInt(d.bootstrap_resamples)} resamples): <strong>${sgn(d.auc_diff_ci95[0])} to ${sgn(d.auc_diff_ci95[1])}</strong>;
      the main model is better in ${fmtPct(d.share_bootstrap_main_better)} of resamples. "—" = every launch in the group survived, so AUC is undefined.
      Groups are small (7–99 launches), so per-group AUCs are rough.</p>
    <div class="grid-2">${tbl("Test AUC by launch year", d.by_launch_year)}${tbl("Test AUC by segment", d.by_segment)}</div>`;
}

function renderFailures(wf) {
  const card = $("#mc-fail-card");
  if (!wf || !wf.tables) { card.style.display = "none"; return; }
  card.style.display = "";
  renderDiagnostics(wf.post_test_diagnostics);
  $("#mc-fails").innerHTML = `The ${wf.n_errors} biggest test errors are all routes predicted to survive that failed.
    Main causes: origin traffic depressed by COVID, and short routes from large regional airports. Details below.`;
  $("#mc-fail-note").textContent = `${wf.n_test} test launches (the ${wf.n_errors} biggest errors counted separately) and
    ${wf.n_covid} COVID-period launches (${wf.covid_period}, AUC ${fmt3(wf.auc_covid)}), all scored by the main model.
    The chart compares the share that actually failed with the share the model expected to fail (1 − mean p). Nothing was re-tuned.`;
  $("#mc-findings").innerHTML = wf.findings.map((f, i) =>
    `<li class="${i === 1 ? "key" : ""}"><strong>${esc(f.title)}</strong>${esc(f.text)}</li>`).join("");
  const sel = $("#mc-fail-dim");
  if (!sel.options.length) {
    sel.innerHTML = Object.entries(wf.tables).map(([k, t]) => `<option value="${k}">${esc(t.label)}</option>`).join("");
    sel.value = "size";
    sel.addEventListener("change", () => renderFailures(wf));
  }
  const rows = wf.tables[sel.value].rows;
  makeChart("chart-fails", {
    type: "bar",
    data: { labels: rows.map((r) => r.group), datasets: [
      { label: "Actually failed (test)", data: rows.map((r) => r.test_fail_rate == null ? null : r.test_fail_rate * 100), backgroundColor: C.ember },
      { label: "Model expected to fail (1 − mean p)", data: rows.map((r) => r.test_mean_p == null ? null : (1 - r.test_mean_p) * 100), backgroundColor: PALETTE[0] },
      { label: "Failed, COVID-period launches", data: rows.map((r) => r.covid_fail_rate == null ? null : r.covid_fail_rate * 100), backgroundColor: PALETTE[2] },
    ] },
    options: baseOptions({ scales: { y: { min: 0, max: 100, title: { display: true, text: "% of launches" }, grid: { color: "#E6F0F7" } },
      x: { grid: { display: false } } } }),
  });
  const pc = (x) => (x == null ? "—" : fmtPct(x));
  $("#mc-fail-table").innerHTML = `<thead><tr><th></th><th class="num" colspan="4">Test 2022–23</th>
      <th class="num" colspan="2">COVID period</th><th class="num">Training</th></tr>
      <tr><th>Group</th><th class="num">n</th><th class="num">Failed</th><th class="num">Mean p</th><th class="num" title="Of the 20 biggest errors">Top-20 errors</th>
      <th class="num">n</th><th class="num">Failed</th><th class="num">Failed</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(r.group)}</td><td class="num">${r.test_n}</td><td class="num">${pc(r.test_fail_rate)}</td>
      <td class="num">${r.test_mean_p == null ? "—" : r.test_mean_p.toFixed(2)}</td><td class="num"><strong>${r.errors_20}</strong></td>
      <td class="num">${r.covid_n}</td><td class="num">${pc(r.covid_fail_rate)}</td><td class="num">${pc(r.train_fail_rate)}</td></tr>`).join("")}</tbody>`;
}

/* ------------------------------------------------------------ model card -- */
function renderModelCard() {
  const m = D.metrics || {};
  const b = m.baseline || {}, g = m.main || {}, ev = g.expected_value || {};
  const vm = ev.validation_main || {}, vb = ev.validation_baseline || b.validation_at_threshold || {};
  const pend = `<span class="pending">after final test evaluation</span>`;
  const row = (label, base, main) => `<tr><td>${label}</td><td class="num">${base}</td><td class="num">${main}</td></tr>`;
  const pr = (x) => (x && x.precision != null ? `${fmt3(x.precision)} / ${fmt3(x.recall)}` : "—");
  const ci = g.auc_diff_vs_baseline_ci95;
  $("#mc-metrics").innerHTML = `<thead><tr><th>Metric</th><th class="num">Baseline (logistic)</th><th class="num">Main model (GB)</th></tr></thead><tbody>
    ${row("AUC on fit data (2006–2014)", fmt3(b.auc_fit), fmt3(g.auc_fit))}
    ${row("Validation AUC (2015–2018)", fmt3(b.auc_validation), fmt3(g.auc_validation))}
    ${row("Main − baseline, 95% bootstrap interval", "", ci ? `${ci[0] >= 0 ? "+" : ""}${fmt3(ci[0])} to +${fmt3(ci[1])}` : "—")}
    ${row("Rolling AUC, mean 2011–2018", fmt3(b.rolling_auc_mean), fmt3(g.rolling_auc_mean))}
    ${row("Threshold (from expected value)", b.threshold ?? "—", ev.threshold ?? "—")}
    ${row("Validation precision / recall at threshold", pr(vb), pr(vm))}
    ${row("Validation realised value at threshold", fmtEur(vb.realised_value_eur), fmtEur(vm.realised_value_eur))}
    ${row("Test AUC (2022–2023 launches)", g.auc_test != null ? fmt3(b.auc_test) : pend, g.auc_test != null ? fmt3(g.auc_test) : pend)}
    ${row("Test precision / recall", g.precision_test != null ? `${fmt3(b.precision_test)} / ${fmt3(b.recall_test)}` : pend,
      g.precision_test != null ? `${fmt3(g.precision_test)} / ${fmt3(g.recall_test)}` : pend)}
    ${row("Total EV at threshold (test)", g.ev_test != null ? fmtEur(b.ev_test) : pend, g.ev_test != null ? fmtEur(g.ev_test) : pend)}</tbody>`;
  $("#mc-split").textContent = b.split
    ? `Fit ${b.split.fit} (${b.n_fit} launches) · validation ${b.split.validation} (${b.n_validation} launches). ` +
      `Test launches (Jan 2022 – Sep 2023) are only scored in the final test evaluation.`
    : "";

  const years = (g.rolling_auc || b.rolling_auc || []).map((r) => r.year);
  const byYear = (arr) => years.map((y) => ((arr || []).find((r) => r.year === y) || {}).auc ?? null);
  makeChart("chart-rolling", {
    type: "line",
    data: { labels: years, datasets: [
      { label: "Main model (GB)", data: byYear(g.rolling_auc), borderColor: PALETTE[0], backgroundColor: PALETTE[0], tension: .2 },
      { label: "Baseline (logistic)", data: byYear(b.rolling_auc), borderColor: PALETTE[1], backgroundColor: PALETTE[1], tension: .2 },
      { label: "Chance (0.5)", data: years.map(() => 0.5), borderColor: PALETTE[2], borderDash: [5, 5], pointRadius: 0 },
    ] },
    options: baseOptions({ scales: { y: { min: 0, max: 1, title: { display: true, text: "AUC" }, grid: { color: "#E6F0F7" } }, x: { grid: { display: false } } } }),
  });

  // Confusion matrix: test after G1, validation until then
  const test = g.confusion_test;
  const cm = test || (vm.confusion || null);
  $("#mc-confusion-note").textContent = test ? `Test launches, threshold ${ev.threshold}.`
    : `Validation launches 2015–2018 at threshold ${ev.threshold ?? "—"} (the test matrix replaces this after the final test evaluation). ` +
      `Every validation route scores above the threshold, so none is predicted to fail.`;
  const cell = (v) => `<div class="cell">${cm ? fmtInt(v) : "—"}</div>`;
  $("#mc-confusion").innerHTML = `<div></div><div class="head">Predicted survive</div><div class="head">Predicted fail</div>
    <div class="head">Actual survive</div>${cell(cm && cm.tp)}${cell(cm && cm.fn)}
    <div class="head">Actual fail</div>${cell(cm && cm.fp)}${cell(cm && cm.tn)}`;
  renderExpectedPax(m.expected_pax_lookup);
  renderFailures(m.where_it_fails);

  // Threshold curve: realised value on validation by cut-off
  const curve = ev.threshold_curve || [];
  const be = ev.break_even_p ? ev.break_even_p.commercial : null;
  $("#mc-threshold-note").innerHTML = curve.length
    ? `Value actually realised on the validation launches if every route with p above the cut-off is launched
       (gain EUR ${fmtInt(A("G_air") + A("airport_charge_per_pax") * ev.expected_pax)} per surviving route, loss ${fmtEur(A("L_air"))} per failed route).
       The best cut-off is <strong>${ev.threshold}</strong>; the break-even probability is ${be != null ? be.toFixed(3) : "—"}.
       The model gives every validation route p above ${ev.threshold}, so the chosen cut-off launches all of them.`
    : "";
  makeChart("chart-threshold", {
    type: "line",
    data: { labels: curve.map((c) => c.t.toFixed(2)), datasets: [
      { label: "Realised value (EUR million)", data: curve.map((c) => c.value / 1e6), borderColor: PALETTE[0], backgroundColor: PALETTE[0],
        pointRadius: curve.map((c) => (Math.abs(c.t - ev.threshold) < 1e-9 ? 6 : 0)),
        pointBackgroundColor: curve.map((c) => (Math.abs(c.t - ev.threshold) < 1e-9 ? C.aurora : PALETTE[0])), tension: .1 },
    ] },
    options: baseOptions({ plugins: { legend: { display: false } },
      scales: { x: { title: { display: true, text: "cut-off on survival probability" }, ticks: { maxTicksLimit: 11 }, grid: { display: false } },
        y: { title: { display: true, text: "EUR million" }, grid: { color: "#E6F0F7" } } } }),
  });

  const imp = Object.entries(g.feature_importance || {}).sort((a, b) => b[1] - a[1]).slice(0, 10);
  makeChart("chart-importance", {
    type: "bar",
    data: { labels: imp.map(([f]) => featureLabel(f)), datasets: [{ data: imp.map(([, v]) => v * 100), backgroundColor: PALETTE[0] }] },
    options: baseOptions({ indexAxis: "y", plugins: { legend: { display: false } },
      scales: { x: { title: { display: true, text: "% of total importance" }, grid: { color: "#E6F0F7" } }, y: { grid: { display: false } } } }),
  });

  const items = (D.assumptions && D.assumptions.items) || [];
  $("#assump-badge").innerHTML = placeholderBadge("assumptions");
  const val = (v) => (v == null ? "—" : Number(v) >= 1000 ? fmtInt(v) : String(v));
  $("#mc-assumptions").innerHTML = `<thead><tr><th>Assumption</th><th>Party</th><th class="num">Value</th><th>Unit</th><th>Range</th><th>Source</th></tr></thead>
    <tbody>${items.map((a) => `<tr><td>${esc(a.label)}</td><td>${esc(a.party)}</td><td class="num">${val(a.value)}</td>
      <td>${esc(a.unit)}</td><td>${esc(a.range || "")}</td><td>${esc(a.source)}</td></tr>`).join("")}</tbody>`;
}

/* ------------------------------------------------------------------ start -- */
(async function main() {
  if (typeof Chart !== "undefined") {
    Chart.defaults.font.family = "Inter, system-ui, sans-serif";
    Chart.defaults.color = C.night;
    // Readable on a projector: larger chart text, thicker lines (same on every page)
    Chart.defaults.font.size = 13;
    Chart.defaults.elements.line.borderWidth = 2.5;
    Chart.defaults.elements.bar.borderRadius = 3;
    Chart.defaults.plugins.tooltip.backgroundColor = C.night;
  }
  await loadData();
  initTabs();
  initOverview();
  renderSegments();
  initPredict();
  initActions();
  renderModelCard();
})();
