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
    c.columns.forEach((col, i) => { if (featCols.has(col)) r.features[col] = arr[i]; else r[col] = arr[i]; });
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

/* --------------------------------------------------------------- overview -- */
function initOverview() {
  const rows = candRows();
  const countries = ["DK", "SE", "NO"];
  $("#f-country").innerHTML = `<option value="">All</option>` +
    countries.map((c) => `<option value="${c}">${COUNTRY_NAMES[c]}</option>`).join("");
  $("#f-flags").innerHTML = countries.map(flag).join("");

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
  const cc = $("#f-country").value, o = $("#f-origin").value, s = $("#f-season").value;
  return candRows().filter((r) => (!cc || r.origin_country === cc) && (!o || r.origin_icao === o) && (!s || r.season === s));
}

function renderOverview() {
  const rows = filteredCandidates();
  const city = $("#f-city").checked;
  const b = D.metrics && D.metrics.baseline;
  const nLaunch = b ? b.n_fit + b.n_validation : null;
  const count = (f) => rows.filter((r) => r.flag === f).length;
  const total = rows.reduce((s, r) => s + evTotal(r, city), 0);

  const kpi = (label, value, sub = "") =>
    `<div class="kpi"><span class="kpi-label">${label}</span><span class="kpi-value">${value}</span><span class="kpi-sub">${sub}</span></div>`;
  $("#kpis").innerHTML = [
    kpi("Training launches", fmtInt(nLaunch), "2006–2018, labelled"),
    kpi("Candidate routes", fmtInt(rows.length), `${placeholderBadge("candidates")}`),
    kpi("Commercial / public-support / skip", `${count("commercial")} / ${count("public-support")} / ${count("skip")}`, "flags per SPEC 7"),
    kpi(city ? "Total EV incl. city value" : "Total commercial EV", fmtEur(total), city ? "airline + airport + city" : "airline + airport"),
  ].join("");

  // Economic impact by origin city
  const byCity = new Map();
  rows.forEach((r) => {
    const k = r.origin_city || r.origin_name;
    const g = byCity.get(k) || { city: k, cc: r.origin_country, routes: 0, tourism: 0, money_leaving: 0, co2_cost: 0, net: 0, jobs: 0 };
    g.routes += 1; g.tourism += r.tourism || 0; g.money_leaving += r.money_leaving || 0;
    g.co2_cost += r.co2_cost || 0; g.net += r.net_economic_value || 0; g.jobs += r.jobs || 0;
    byCity.set(k, g);
  });
  $("#impact-badge").innerHTML = placeholderBadge("candidates");
  const list = [...byCity.values()].sort((a, b) => b.net - a.net);
  $("#impact-table").innerHTML = `<thead><tr><th>City</th><th class="num">Routes</th><th class="num">Tourism spending</th>
      <th class="num">Money leaving</th><th class="num">CO2 cost</th><th class="num">Net economic value</th><th class="num">Jobs (not in total)</th></tr></thead>
    <tbody>${list.map((g) => `<tr><td>${withFlag(g.cc, g.city)}</td><td class="num">${g.routes}</td>
      <td class="num">${fmtEur(g.tourism)}</td><td class="num neg">${fmtEur(-g.money_leaving)}</td>
      <td class="num neg">${fmtEur(-g.co2_cost)}</td><td class="num ${signCls(g.net)}">${fmtEur(g.net)}</td>
      <td class="num">${fmtInt(g.jobs)}</td></tr>`).join("") || `<tr><td colspan="7">No candidates match the filters.</td></tr>`}</tbody>`;
}

/* --------------------------------------------------------------- segments -- */
function renderSegments() {
  const s = D.segments;
  $("#seg-badge").innerHTML = placeholderBadge("segments");
  if (!s) return;
  const line = (id, label, values, color) => makeChart(id, {
    type: "line",
    data: { labels: s.k_range, datasets: [{ label, data: values, borderColor: color, backgroundColor: color, tension: .25, pointRadius: 4 }] },
    options: baseOptions({ plugins: { legend: { display: false } } }),
  });
  line("chart-elbow", "Inertia", s.inertia, PALETTE[0]);
  line("chart-silhouette", "Silhouette", s.silhouette, PALETTE[1]);

  $("#seg-cards").innerHTML = (s.segments || []).map((g) => `
    <div class="card seg-card">
      <h3>${esc(g.name)}</h3>
      <div class="seg-size">${fmtInt(g.size)} <span class="kpi-sub">destinations</span></div>
      <dl><dt>Value</dt><dd>${esc(g.value)}</dd><dt>Action</dt><dd>${esc(g.action)}</dd></dl>
      <ul>${(g.top_destinations || []).map((d) => `<li>${withFlag(d.country, d.name)}</li>`).join("")}</ul>
    </div>`).join("");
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

  const order = Object.keys(FEATURE_INPUTS);   // dest_is_<CC> flags come from dest_country
  $("#p-features").innerHTML = order.map((f) => {
    const s = FEATURE_INPUTS[f] || { label: f, type: "number" };
    const attrs = ["min", "max", "step"].filter((a) => s[a] !== undefined).map((a) => `${a}="${s[a]}"`).join(" ");
    return `<label>${s.label}<input type="${s.type}" id="feat-${f}" data-feature="${f}" ${attrs}></label>`;
  }).join("");

  const loadRoute = () => { setFeaturesFromRoute(); renderPredict(); };
  $("#p-origin").addEventListener("change", () => { fillDest(); loadRoute(); });
  $("#p-dest").addEventListener("change", loadRoute);
  $("#p-features").addEventListener("input", renderPredict);
  $("#p-incentive").addEventListener("input", renderPredict);
  loadRoute();
}

function currentRoute() {
  return candRows().find((r) => r.origin_icao === $("#p-origin").value && r.dest_icao === $("#p-dest").value);
}

function setFeaturesFromRoute() {
  const r = currentRoute() || {};
  document.querySelectorAll("#p-features input").forEach((el) => {
    const f = el.dataset.feature;
    const v = (r.features && r.features[f]) ?? r[f];
    el.value = v ?? "";
  });
}

function renderPredict() {
  const r = currentRoute();
  $("#p-route").innerHTML = r ? `${withFlag(r.origin_country, r.origin_name)} &nbsp;→&nbsp; ${withFlag(r.dest_country, r.dest_name)}` : "No route selected";
  const feats = {};
  document.querySelectorAll("#p-features input").forEach((el) => {
    feats[el.dataset.feature] = el.type === "text" ? el.value.trim() : el.value === "" ? NaN : Number(el.value);
  });

  // Probability: browser model if exported; otherwise the candidate's stored score
  const pModel = predictProba(feats);
  const p = pModel ?? (r ? r.p_survive : null);
  $("#p-prob").textContent = fmtPct(p);

  // Incentive is a transfer: it raises airline EV and lowers airport EV by the same amount
  const inc = Number($("#p-incentive").value);
  $("#p-incentive-val").textContent = inc.toLocaleString("en-GB");
  const air = (r ? r.ev_airline || 0 : 0) + inc;
  const apt = (r ? r.ev_airport || 0 : 0) - inc;
  const cityV = r ? r.ev_city || 0 : 0;
  const flagName = air + apt > 0 ? "commercial" : air + apt + cityV > 0 ? "public-support" : "skip";
  $("#p-flag").innerHTML = r ? `<span class="pill ${flagName}">${flagName.replace("-", " ")}</span>` : "—";

  $("#p-ev").innerHTML = `<thead><tr><th>Party</th><th class="num">Expected value</th></tr></thead><tbody>
    <tr><td>Airline (incl. incentive)</td><td class="num ${signCls(air)}">${fmtEur(air)}</td></tr>
    <tr><td>Airport (after incentive)</td><td class="num ${signCls(apt)}">${fmtEur(apt)}</td></tr>
    <tr><td>City / region</td><td class="num ${signCls(cityV)}">${fmtEur(cityV)}</td></tr>
    <tr><td>Minimum incentive (EV airline = 0)</td><td class="num">${fmtEur(r ? r.min_incentive : null)}</td></tr></tbody>`;

  const dr = drivers(feats);
  makeChart("chart-drivers", {
    type: "bar",
    data: {
      labels: dr.length ? dr.map((d) => d.feature) : ["Model not exported yet (step F1)"],
      datasets: [{ data: dr.length ? dr.map((d) => d.delta * 100) : [0], backgroundColor: dr.map((d) => (d.delta >= 0 ? C.glacier : C.ember)) }],
    },
    options: baseOptions({ indexAxis: "y", plugins: { legend: { display: false } },
      scales: { x: { title: { display: true, text: "percentage points vs median" }, grid: { color: "#E6F0F7" } }, y: { grid: { display: false } } } }),
  });

  // Stacked bar of economic effects (costs shown as negative)
  const parts = [
    ["Airline", r ? r.ev_airline : 0, PALETTE[0]],
    ["Airport", r ? r.ev_airport : 0, PALETTE[1]],
    ["Tourism", r ? r.tourism : 0, PALETTE[3]],
    ["Money leaving", r ? -(r.money_leaving || 0) : 0, PALETTE[2]],
    ["CO2 cost", r ? -(r.co2_cost || 0) : 0, PALETTE[4]],
  ];
  makeChart("chart-econ", {
    type: "bar",
    data: { labels: ["Economic effects (EUR)"], datasets: parts.map(([label, v, color]) => ({ label, data: [v || 0], backgroundColor: color })) },
    options: baseOptions({ indexAxis: "y", scales: { x: { stacked: true, grid: { color: "#E6F0F7" } }, y: { stacked: true, grid: { display: false } } } }),
  });
}

/* ----------------------------------------------------------- action list -- */
const CAND_COLS = ["rank", "season", "low_confidence", "origin_icao", "origin_name", "origin_country", "dest_icao", "dest_name", "dest_country", "season", "segment",
  "p_survive", "ev_airline", "ev_airport", "ev_city", "flag", "min_incentive", "net_economic_value"];
const REVIEW_COLS = ["origin_icao", "origin_name", "origin_country", "dest_icao", "dest_name", "dest_country",
  "load_factor", "flights_per_month", "pax_trend", "action", "segment"];

function renderActions() {
  const rows = [...candRows()].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));   // pipeline ranking
  $("#cand-badge").innerHTML = placeholderBadge("candidates");
  $("#cand-table").innerHTML = `<thead><tr><th>#</th><th>Origin</th><th>Destination</th><th>Segment</th><th class="num">P(survive)</th>
      <th class="num">EV airline + airport</th><th>Flag</th><th class="num">Minimum incentive</th><th class="num">Net economic value</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${withFlag(r.origin_country, r.origin_name)}</td>
      <td>${withFlag(r.dest_country, r.dest_name)}</td><td>${esc(r.segment)}</td><td class="num">${fmtPct(r.p_survive)}</td>
      <td class="num ${signCls(evCommercial(r))}">${fmtEur(evCommercial(r))}</td>
      <td><span class="pill ${esc(r.flag)}">${esc(String(r.flag).replace("-", " "))}</span>${r.low_confidence
        ? ' <span class="pill lowconf" title="Long-haul from a regional airport: outside the model\'s experience">low confidence</span>' : ""}</td>
      <td class="num">${fmtEur(r.min_incentive)}</td><td class="num ${signCls(r.net_economic_value)}">${fmtEur(r.net_economic_value)}</td></tr>`).join("")}</tbody>`;

  const rev = (D.route_review && D.route_review.rows) || [];
  $("#review-badge").innerHTML = placeholderBadge("route_review");
  $("#review-table").innerHTML = `<thead><tr><th>Origin</th><th>Destination</th><th class="num">Load factor</th>
      <th class="num">Flights / month</th><th class="num">Pax trend vs 2023</th><th>Action</th><th>Segment</th></tr></thead>
    <tbody>${rev.map((r) => `<tr><td>${withFlag(r.origin_country, r.origin_name)}</td><td>${withFlag(r.dest_country, r.dest_name)}</td>
      <td class="num">${fmtPct(r.load_factor)}</td><td class="num">${fmtInt(r.flights_per_month)}</td>
      <td class="num ${signCls(r.pax_trend)}">${fmtPct(r.pax_trend, 1)}</td>
      <td><span class="pill ${esc(r.action)}">${esc(r.action)}</span></td><td>${esc(r.segment)}</td></tr>`).join("")}</tbody>`;

  $("#dl-cand").onclick = () => downloadCsv("candidates.csv", rows, CAND_COLS);
  $("#dl-review").onclick = () => downloadCsv("route_review.csv", rev, REVIEW_COLS);
}

/* ------------------------------------------------------------ model card -- */
function renderModelCard() {
  const m = D.metrics || {};
  const b = m.baseline || {}, g = m.main || {};
  const row = (label, base, main) => `<tr><td>${label}</td><td class="num">${base}</td><td class="num">${main}</td></tr>`;
  $("#mc-metrics").innerHTML = `<thead><tr><th>Metric</th><th class="num">Baseline (logistic)</th><th class="num">Main model (GB)</th></tr></thead><tbody>
    ${row("Validation AUC", fmt3(b.auc_validation), fmt3(g.auc_validation))}
    ${row("Rolling AUC (mean)", fmt3(b.rolling_auc_mean), fmt3(g.rolling_auc_mean))}
    ${row("Test AUC", fmt3(b.auc_test), fmt3(g.auc_test))}
    ${row("Test precision / recall", b.precision_test != null ? `${fmt3(b.precision_test)} / ${fmt3(b.recall_test)}` : "—",
      g.precision_test != null ? `${fmt3(g.precision_test)} / ${fmt3(g.recall_test)}` : "—")}
    ${row("Total EV at threshold (test)", fmtEur(b.ev_test), fmtEur(g.ev_test))}</tbody>`;
  $("#mc-split").textContent = b.split
    ? `Fit ${b.split.fit} (${b.n_fit} launches) · validation ${b.split.validation} (${b.n_validation} launches). Test results appear after the final test evaluation.`
    : "";

  const roll = b.rolling_auc || [];
  makeChart("chart-rolling", {
    type: "line",
    data: { labels: roll.map((r) => r.year), datasets: [
      { label: "Baseline AUC", data: roll.map((r) => r.auc), borderColor: PALETTE[0], backgroundColor: PALETTE[0], tension: .2 },
      { label: "Chance (0.5)", data: roll.map(() => 0.5), borderColor: PALETTE[2], borderDash: [5, 5], pointRadius: 0 },
    ] },
    options: baseOptions({ scales: { y: { min: 0, max: 1, grid: { color: "#E6F0F7" } }, x: { grid: { display: false } } } }),
  });

  const cm = g.confusion_test;   // {tp, fp, fn, tn} after final test evaluation
  const cell = (v) => `<div class="cell">${cm ? fmtInt(v) : "—"}</div>`;
  $("#mc-confusion").innerHTML = `<div></div><div class="head">Predicted survive</div><div class="head">Predicted fail</div>
    <div class="head">Actual survive</div>${cell(cm && cm.tp)}${cell(cm && cm.fn)}
    <div class="head">Actual fail</div>${cell(cm && cm.fp)}${cell(cm && cm.tn)}`;
  if (m.where_it_fails) $("#mc-fails").textContent = m.where_it_fails;

  const items = (D.assumptions && D.assumptions.items) || [];
  $("#assump-badge").innerHTML = placeholderBadge("assumptions");
  $("#mc-assumptions").innerHTML = `<thead><tr><th>Assumption</th><th>Party</th><th class="num">Value</th><th>Unit</th><th>Source</th></tr></thead>
    <tbody>${items.map((a) => `<tr><td>${esc(a.label)}</td><td>${esc(a.party)}</td><td class="num">${a.value ?? "—"}</td>
      <td>${esc(a.unit)}</td><td>${esc(a.source)}</td></tr>`).join("")}</tbody>`;
}

/* ------------------------------------------------------------------ start -- */
(async function main() {
  if (typeof Chart !== "undefined") {
    Chart.defaults.font.family = "Inter, system-ui, sans-serif";
    Chart.defaults.color = C.night;
  }
  await loadData();
  initTabs();
  initOverview();
  renderSegments();
  initPredict();
  renderActions();
  renderModelCard();
})();
