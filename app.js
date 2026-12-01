"use strict";
/* DAX-Anlagespiel – Dashboard (statisch, lädt data.json) */
(function () {
  const TABS = [["uebersicht", "Übersicht"], ["wert", "Wertentwicklung"], ["kml", "KML (μ-σ)"], ["wml", "WML (μ-β)"], ["portfolio", "Portfolio"]];
  const PALETTE = ["#1f77b4", "#d95f02", "#7570b3", "#1b9e77", "#e7298a", "#66a61e", "#a6761d", "#e6ab02", "#666666", "#17becf"];
  const SYMBOLS = ["circle", "square", "diamond", "triangle-up", "cross", "x", "triangle-down", "star"];
  const state = { data: null, tab: "uebersicht", day: 0, own: "", sort: { key: "rendite_kum", dir: -1 },
    log: false, timer: null, firstDay: 0, allPos: false };

  const $ = (s, r) => (r || document).querySelector(s);
  const nf = (d) => new Intl.NumberFormat("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
  const f0 = nf(0), f2 = nf(2);
  const isNum = (v) => typeof v === "number" && isFinite(v);
  const z = (v) => (Math.abs(v) < 0.005 ? 0 : v);
  const eur = (v) => (isNum(v) ? f2.format(z(v)) + " €" : "–");
  const eurS = (v) => (isNum(v) ? (z(v) > 0 ? "+" : "") + f2.format(z(v)) + " €" : "–");
  const pct = (v) => (isNum(v) ? f2.format(v * 100) + " %" : "–");
  const pctS = (v) => (isNum(v) ? (v > 0 ? "+" : "") + f2.format(v * 100) + " %" : "–");
  const num = (v, d) => (isNum(v) ? nf(d == null ? 2 : d).format(v) : "–");
  const dt = (iso) => iso.split("-").reverse().join(".");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const signCls = (v) => (isNum(v) ? (v > 0.005 ? "pos" : v < -0.005 ? "neg" : "") : "");
  const arrow = (v) => (isNum(v) ? (v > 0.005 ? "▲ " : v < -0.005 ? "▼ " : "") : "");
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  fetch("data.json?v=" + Date.now()).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(init).catch((e) => { $("#stand").textContent = "Daten konnten nicht geladen werden (" + e.message + ")."; });

  function init(d) {
    state.data = d;
    const m = d.meta;
    document.title = m.spiel;
    $("#titel").textContent = m.spiel;
    $("#stand").textContent = (m.beendet ? "Endstand: Schlusskurse vom " : "Datenstand: Schlusskurse vom ") + dt(m.datenstand) +
      (m.beendet ? " · Spiel beendet" : m.spielende ? " · Spielende: " + dt(m.spielende) : "");
    if (!m.beendet && m.datenalter_handelstage > m.max_datenalter_handelstage) {
      const b = $("#banner"); b.hidden = false;
      b.textContent = "Achtung: Die Kursdaten sind " + m.datenalter_handelstage + " Handelstage alt. Die Aktualisierung hat möglicherweise nicht funktioniert.";
    }
    state.pfs = d.portfolios.slice().sort((a, b) => a.id.localeCompare(b.id));
    state.color = {}; state.symbol = {};
    state.pfs.forEach((p, i) => { state.color[p.id] = PALETTE[i % PALETTE.length]; state.symbol[p.id] = SYMBOLS[Math.floor(i / PALETTE.length) % SYMBOLS.length]; });
    state.T = d.datum.length; state.day = state.T - 1;
    let fd = state.T - 1;
    state.pfs.forEach((p) => { const i = p.serie.mu.findIndex(isNum); if (i >= 0) fd = Math.min(fd, i); });
    state.firstDay = fd;
    state.rangeFrom = Math.min(state.T - 1, fd + 9);   // Achsen ohne die ersten, sehr schwankenden Tage
    const sel = $("#own");
    state.pfs.forEach((p) => sel.add(new Option(p.id, p.id)));
    const saved = store("own");
    if (saved && state.pfs.some((p) => p.id === saved)) { state.own = saved; sel.value = saved; }
    sel.onchange = () => { state.own = sel.value; store("own", sel.value); render(); };
    TABS.forEach(([id, label]) => {
      const b = document.createElement("button");
      b.type = "button"; b.role = "tab"; b.textContent = label; b.dataset.id = id;
      b.onclick = () => { stop(); state.tab = id; render(); };
      $("#tabs").appendChild(b);
    });
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => render());
    window.addEventListener("resize", () => document.querySelectorAll(".chart").forEach((c) => c.data && Plotly.Plots.resize(c)));
    render();
  }

  function stop() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }
  function render() {
    document.querySelectorAll("#tabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.id === state.tab));
    const m = $("#main"); m.innerHTML = "";
    if (!state.pfs.length) { m.innerHTML = "<p>Es sind noch keine Portfolios eingetragen.</p>"; return; }
    ({ uebersicht: vUebersicht, wert: vWert, kml: vKml, wml: vWml, portfolio: vPortfolio })[state.tab](m);
  }

  // ------------------------------------------------------------------ Hilfen
  function el(html) {
    const t = document.createElement("div"); t.innerHTML = html.trim();
    if (t.children.length === 1 && t.childNodes.length === 1) return t.firstChild;
    const f = document.createDocumentFragment(); while (t.firstChild) f.appendChild(t.firstChild); return f;
  }
  function layout(extra) {
    const line = css("--line");
    return Object.assign({
      paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)", font: { color: css("--fg"), size: 12 },
      margin: { l: 60, r: 20, t: 20, b: 50 }, legend: { orientation: "h", y: -0.2 },
      xaxis: { gridcolor: line, zerolinecolor: line, automargin: true, tickformat: "%d.%m.", hoverformat: "%d.%m.%Y" },
      yaxis: { gridcolor: line, zerolinecolor: line, automargin: true }, hovermode: "closest",
    }, extra);
  }
  const CONF = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d"] };
  const plot = (node, traces, lay) => Plotly.react(node, traces, layout(lay), CONF);
  const getPf = (id) => state.pfs.find((p) => p.id === id);
  const label = (p) => p.id + (isNum(p.aktuell.sharpe) ? " · SR " + num(p.aktuell.sharpe) : "");

  function sortableTable(cols, rows, opt) {
    opt = opt || {};
    const wrap = el('<div class="tablewrap"><table><thead></thead><tbody></tbody></table></div>');
    const sk = opt.sort || { key: cols[0].key, dir: 1 };
    const body = () => {
      const c = cols.find((x) => x.key === sk.key) || cols[0];
      const s = rows.slice().sort((a, b) => {
        const x = a[c.key], y = b[c.key];
        if (!isNum(x) && !isNum(y)) return String(x == null ? "" : x).localeCompare(String(y == null ? "" : y)) * sk.dir;
        if (!isNum(x)) return 1; if (!isNum(y)) return -1;
        return (x - y) * sk.dir;
      });
      $("tbody", wrap).innerHTML = s.map((r) => "<tr" + (opt.hl && opt.hl(r) ? ' class="own"' : "") + ">" + cols.map((c2) => {
        const v = c2.render ? c2.render(r) : esc(r[c2.key] == null ? "" : r[c2.key]);
        const cls = ((c2.cls ? c2.cls(r) : "") + (c2.left ? " l" : "")).trim();
        return "<td" + (cls ? ' class="' + cls + '"' : "") + ">" + v + "</td>";
      }).join("") + "</tr>").join("");
      $("thead", wrap).innerHTML = "<tr>" + cols.map((c2) => '<th scope="col" class="' + (c2.left ? "l" : "") + '"' +
        (c2.key === sk.key ? ' aria-sort="' + (sk.dir > 0 ? "ascending" : "descending") + '"' : "") + '><button type="button" data-k="' + c2.key + '" title="' + esc(c2.title || c2.label) + '">' + esc(c2.label) + "</button></th>").join("") + "</tr>";
      wrap.querySelectorAll("th button").forEach((b) => b.onclick = () => {
        if (sk.key === b.dataset.k) sk.dir = -sk.dir; else { sk.key = b.dataset.k; sk.dir = 1; }
        if (opt.onsort) opt.onsort(sk); body();
      });
    };
    body();
    return wrap;
  }

  // ------------------------------------------------------------------ Übersicht
  function vUebersicht(m) {
    const rows = state.pfs.map((p) => Object.assign({ id: p.id, status: p.status }, p.aktuell));
    rows.slice().sort((a, b) => b.rendite_kum - a.rendite_kum).forEach((r, i) => { r.rang = i + 1; });
    const cols = [
      { key: "rang", label: "Rang", title: "Rang nach Total Return" },
      { key: "id", label: "Portfolio", left: true, render: (r) => esc(r.id) + (r.status !== "aktiv" ? " (ausgeschieden)" : "") },
      { key: "rendite_kum", label: "Total Return", title: "Gesamtrendite seit Wertungsbeginn", render: (r) => arrow(r.rendite_kum) + pctS(r.rendite_kum), cls: (r) => signCls(r.rendite_kum) },
      { key: "sharpe", label: "Sharpe Ratio", title: "(Rendite − risikoloser Zins) / Volatilität, annualisiert", render: (r) => num(r.sharpe) },
      { key: "sigma", label: "Volatilität", title: "Standardabweichung der Tagesrenditen, annualisiert", render: (r) => pct(r.sigma) },
      { key: "beta_post", label: "Beta", title: "Beta gegenüber dem DAX (Regression der Überrenditen)", render: (r) => num(r.beta_post) },
      { key: "max_drawdown", label: "Max. Drawdown", render: (r) => pct(r.max_drawdown) },
      { key: "nav", label: "Portfoliowert", render: (r) => eur(r.nav) },
    ];
    m.appendChild(sortableTable(cols, rows, { sort: state.sort, hl: (r) => r.id === state.own, onsort: (s) => (state.sort = s) }));
  }

  // ------------------------------------------------------------------ Wertentwicklung
  function vWert(m) {
    m.appendChild(el('<div class="controls"><label><input type="checkbox" id="log"> logarithmische Achse</label></div>'));
    $("#log").checked = state.log;
    $("#log").onchange = (e) => { state.log = e.target.checked; draw(); };
    const c = el('<div class="chart" role="img" aria-label="Wertentwicklung der Portfolios und des DAX"></div>');
    m.appendChild(c);
    function draw() {
      const d = state.data, x = d.datum;
      const traces = state.pfs.map((p) => {
        const own = p.id === state.own;
        return { x, y: p.nav.map((v) => (v / p.nav[0]) * 100), name: label(p), type: "scatter", mode: "lines",
          line: { color: own || !state.own ? state.color[p.id] : css("--line"), width: own ? 3.5 : 1.6 },
          opacity: state.own && !own ? 0.6 : 1, hovertemplate: "%{y:.1f}<extra>" + esc(label(p)) + "</extra>" };
      });
      traces.push({ x, y: d.markt.index, name: "DAX" + (isNum(d.markt.sharpe[state.T - 1]) ? " · SR " + num(d.markt.sharpe[state.T - 1]) : ""), type: "scatter", mode: "lines", line: { color: css("--fg"), width: 3, dash: "dot" }, hovertemplate: "%{y:.1f}<extra>DAX</extra>" });
      plot(c, traces, { yaxis: { type: state.log ? "log" : "linear", title: "Wert (Wertungsbeginn = 100)", gridcolor: css("--line") }, hovermode: "x unified" });
    }
    draw();
  }

  // ------------------------------------------------------------------ Zeitregler
  function slider(m, onchange) {
    const d = state.data, lo = state.firstDay, hi = state.T - 1;
    const box = el('<div class="controls"><button type="button" class="btn" id="play" aria-label="Abspielen">▶ Abspielen</button>' +
      '<input type="range" id="sl" min="' + lo + '" max="' + hi + '" value="' + Math.max(lo, state.day) + '" aria-label="Handelstag"><strong id="sd"></strong></div>');
    m.appendChild(box);
    const sl = $("#sl", box), sd = $("#sd", box), pb = $("#play", box);
    const upd = () => { state.day = +sl.value; sd.textContent = dt(d.datum[state.day]); onchange(); };
    sl.oninput = () => { stop(); pb.textContent = "▶ Abspielen"; upd(); };
    pb.onclick = () => {
      if (state.timer) { stop(); pb.textContent = "▶ Abspielen"; return; }
      if (+sl.value >= hi) sl.value = lo;
      pb.textContent = "❚❚ Pause";
      state.timer = setInterval(() => { if (+sl.value >= hi) { stop(); pb.textContent = "▶ Abspielen"; return; } sl.value = +sl.value + 1; upd(); }, 250);
    };
    if (state.day < lo) state.day = hi;
    sl.value = state.day; sd.textContent = dt(d.datum[state.day]);
  }
  function range(vals, pad, clampLo, clampHi) {
    const v = vals.filter(isNum); if (!v.length) return undefined;
    let lo = Math.min(...v), hi = Math.max(...v); const w = (hi - lo) || 0.1;
    return [Math.max(clampLo, lo - w * pad), Math.min(clampHi, hi + w * pad)];
  }
  function scatterTrace(pts, text, i) {
    return {
      x: pts.map((q) => q.x), y: pts.map((q) => q.y), type: "scatter", mode: "markers+text", name: "Portfolios",
      text: pts.map((q) => q.p.id + (isNum(q.p.serie.sharpe[i]) ? " · SR " + num(q.p.serie.sharpe[i]) : "")), textposition: "top center", textfont: { size: 10, color: css("--muted") },
      marker: { size: pts.map((q) => (q.p.id === state.own ? 15 : 10)), color: pts.map((q) => (q.p.status !== "aktiv" ? css("--muted") : state.color[q.p.id])),
        symbol: pts.map((q) => (q.p.status !== "aktiv" ? "x" : state.symbol[q.p.id])), line: { width: pts.map((q) => (q.p.id === state.own ? 3 : 1)), color: css("--fg") } },
      customdata: pts.map((q) => text(q.p)), hovertemplate: "%{customdata}<extra></extra>",
    };
  }
  const ptsAt = (i, xf) => state.pfs.map((p) => ({ p, x: xf(p, i), y: p.serie.mu[i] })).filter((q) => isNum(q.x) && isNum(q.y));
  const marketTraces = (x_dax, i, mu_f, mu_m) => [
    { x: [x_dax], y: [mu_m], mode: "markers+text", type: "scatter", name: "DAX", text: ["DAX" + (isNum(state.data.markt.sharpe[i]) ? " · SR " + num(state.data.markt.sharpe[i]) : "")], textposition: "bottom center", marker: { size: 14, symbol: "diamond", color: css("--fg") }, hovertemplate: "DAX: " + pct(mu_m) + "<extra></extra>" },
    { x: [0], y: [mu_f], mode: "markers+text", type: "scatter", name: "risikolos", text: ["r<sub>f</sub>"], textposition: "top right", marker: { size: 11, symbol: "square", color: css("--muted") }, hovertemplate: "risikolos: " + pct(mu_f) + "<extra></extra>" },
  ];

  // ------------------------------------------------------------------ KML
  function vKml(m) {
    const d = state.data;
    m.appendChild(el('<div class="note">Die gestrichelten Linien verbinden den risikolosen Zins mit jedem Portfolio. Ihre Steigung ist die Sharpe Ratio (SR), die blaue Kapitalmarktlinie hat die Steigung des DAX.</div>'));
    const c = el('<div class="chart" role="img" aria-label="Portfolios im Rendite-Risiko-Diagramm mit Kapitalmarktlinie und Sharpe-Linien"></div>');
    slider(m, draw); m.appendChild(c);
    function draw() {
      const i = state.day, mk = d.markt, mx = mk.sigma[i], my = mk.mu[i], fy = mk.mu_f[i];
      const pts = ptsAt(i, (p, k) => p.serie.sigma[k]);
      const allX = [], allY = [];
      for (let k = state.rangeFrom; k < state.T; k++) state.pfs.forEach((p) => { allX.push(p.serie.sigma[k]); allY.push(p.serie.mu[k]); });
      const xr = range(allX.concat([0, mx]), 0.08, 0, 2.5), yr = range(allY.concat([my, fy]), 0.1, -1.5, 3);
      const xmax = xr ? xr[1] : 0.5, slope = isNum(mx) && mx > 0 ? (my - fy) / mx : 0;
      const sx = [], sy = [];
      pts.forEach((q) => { sx.push(0, q.x, null); sy.push(fy, q.y, null); });
      const tr = [
        { x: [0, xmax], y: [fy, fy + slope * xmax], mode: "lines", type: "scatter", name: "Kapitalmarktlinie", line: { color: css("--accent"), width: 2 }, hoverinfo: "skip" },
        { x: sx, y: sy, mode: "lines", type: "scatter", name: "Sharpe-Linien (Steigung = SR)", line: { color: css("--muted"), width: 1, dash: "dot" }, hoverinfo: "skip" },
        scatterTrace(pts, (p) => "<b>" + p.id + "</b><br>μ " + pct(p.serie.mu[i]) + " · σ " + pct(p.serie.sigma[i]) + "<br>Sharpe Ratio " + num(p.serie.sharpe[i]) + "<br>Beta " + num(p.serie.beta_post[i]), i),
      ].concat(marketTraces(mx, i, fy, my));
      plot(c, tr, { xaxis: { title: "Volatilität σ (p. a.)", range: xr, tickformat: ".0%", gridcolor: css("--line") }, yaxis: { title: "Rendite μ (p. a.)", range: yr, tickformat: ".0%", gridcolor: css("--line"), zerolinecolor: css("--muted") } });
    }
    draw();
  }

  // ------------------------------------------------------------------ WML
  function vWml(m) {
    const d = state.data;
    m.appendChild(el('<div class="note">Der senkrechte Abstand eines Portfolios zur Wertpapiermarktlinie ist Jensens Alpha.</div>'));
    const c = el('<div class="chart" role="img" aria-label="Portfolios im Rendite-Beta-Diagramm mit Wertpapiermarktlinie"></div>');
    slider(m, draw); m.appendChild(c);
    function draw() {
      const i = state.day, mk = d.markt, mu_f = mk.mu_f[i], mu_m = mk.mu[i];
      const pts = ptsAt(i, (p, k) => p.serie.beta_post[k]);
      const allX = [], allY = [];
      for (let k = state.rangeFrom; k < state.T; k++) state.pfs.forEach((p) => { allX.push(p.serie.beta_post[k]); allY.push(p.serie.mu[k]); });
      const xr = range(allX.concat([0, 1]), 0.1, -3, 4), yr = range(allY.concat([mu_m, mu_f]), 0.1, -1.5, 3);
      const x0 = xr ? xr[0] : -1, x1 = xr ? xr[1] : 2, wml = (b) => mu_f + b * (mu_m - mu_f);
      const ax = [], ay = [];
      pts.forEach((q) => { ax.push(q.x, q.x, null); ay.push(q.y, wml(q.x), null); });
      const tr = [
        { x: [x0, x1], y: [wml(x0), wml(x1)], mode: "lines", type: "scatter", name: "Wertpapiermarktlinie", line: { color: css("--accent"), width: 2 }, hoverinfo: "skip" },
        { x: ax, y: ay, mode: "lines", type: "scatter", name: "α (Abstand zur WML)", line: { color: css("--muted"), width: 1, dash: "dot" }, hoverinfo: "skip" },
        scatterTrace(pts, (p) => "<b>" + p.id + "</b><br>μ " + pct(p.serie.mu[i]) + " · Beta " + num(p.serie.beta_post[i]) + "<br>Alpha " + pctS(p.serie.alpha[i]) + "<br>Sharpe Ratio " + num(p.serie.sharpe[i]), i),
      ].concat(marketTraces(1, i, mu_f, mu_m));
      plot(c, tr, { xaxis: { title: "Beta", range: xr, gridcolor: css("--line"), zerolinecolor: css("--muted") }, yaxis: { title: "Rendite μ (p. a.)", range: yr, tickformat: ".0%", gridcolor: css("--line"), zerolinecolor: css("--muted") } });
    }
    draw();
  }

  // ------------------------------------------------------------------ Portfolio
  function vPortfolio(m) {
    if (!state.own) { m.appendChild(el('<p class="note">Bitte oben „Mein Portfolio“ auswählen.</p>')); return; }
    const p = getPf(state.own), a = p.aktuell, d = state.data, gv = p.gv;
    m.appendChild(el('<div class="cards">' +
      [["Total Return", pctS(a.rendite_kum)], ["Sharpe Ratio", num(a.sharpe)], ["Volatilität", pct(a.sigma)], ["Beta", num(a.beta_post)],
        ["Max. Drawdown", pct(a.max_drawdown)], ["Portfoliowert", eur(a.nav)], ["G/V seit Kauf", eurS(gv.gesamt)]]
        .map((x) => "<div class='card'><span>" + x[0] + "</span><b>" + x[1] + "</b></div>").join("") + "</div>"));
    if (p.status !== "aktiv") m.appendChild(el('<div class="banner">Ausgeschieden am ' + dt(p.ausgeschieden_am) + ": Portfoliowert ≤ 0, Portfolio eingefroren.</div>"));

    // Startportfolio: einmaliger Kauf
    const tx = p.transaktionen, budget = d.meta.parameter.spiel.startbudget_eur;
    if (tx.length) {
      const used = tx.reduce((s, t) => s + t.volumen, 0);
      const lg = tx.filter((t) => t.stueck > 0).reduce((s, t) => s + t.volumen, 0), sh = used - lg;
      m.appendChild(el("<h2>Startportfolio (Kauf am " + dt(tx[0].datum) + ")</h2>"));
      m.appendChild(el('<p class="note">Eingesetzt ' + eur(used) + " von " + eur(budget) + " (Long " + eur(lg) + ", Short " + eur(sh) + "), frei " + eur(budget - used) + ".</p>"));
      m.appendChild(sortableTable([
        { key: "name", label: "Titel", left: true },
        { key: "stueck", label: "Richtung", left: true, render: (r) => (r.stueck > 0 ? "▲ Long" : "▼ Short"), cls: (r) => (r.stueck > 0 ? "pos" : "neg") },
        { key: "stueck", label: "Stück", render: (r) => num(Math.abs(r.stueck), 3) },
        { key: "preis", label: "Kaufkurs", render: (r) => eur(r.preis) },
        { key: "volumen", label: "Volumen", render: (r) => eur(r.volumen) },
      ], tx, { sort: { key: "volumen", dir: -1 } }));
    }

    m.appendChild(el("<h2>Positionen und Gewinn/Verlust seit Kauf</h2>"));
    const money = (k, l, t) => ({ key: k, label: l, title: t, render: (r) => eurS(r[k]), cls: (r) => signCls(r[k]) });
    m.appendChild(sortableTable([
      { key: "name", label: "Titel", left: true },
      { key: "richtung", label: "Richtung", left: true, render: (r) => ({ long: "▲ Long", short: "▼ Short", geschlossen: "geschlossen" })[r.richtung] },
      { key: "stueck", label: "Stück", render: (r) => num(r.stueck, 3) },
      { key: "einstandskurs", label: "Kaufkurs", render: (r) => (isNum(r.einstandskurs) ? eur(r.einstandskurs) : "–") },
      { key: "kurs", label: "Kurs aktuell", render: (r) => eur(r.kurs) },
      { key: "wert", label: "Marktwert", render: (r) => eur(r.wert) },
      { key: "gewicht", label: "Gewicht", render: (r) => pctS(r.gewicht) },
      money("gv_kurs", "Kursgewinn", "Gewinn/Verlust aus der Kursentwicklung"),
      { key: "gv_unrealisiert_pct", label: "Kursgewinn %", render: (r) => pctS(r.gv_unrealisiert_pct), cls: (r) => signCls(r.gv_unrealisiert_pct) },
      money("dividenden", "Dividenden", "erhaltene bzw. gezahlte Dividenden (Short zahlt)"),
      money("gv_gesamt", "G/V gesamt"),
    ], p.positionen, { sort: { key: "gv_gesamt", dir: -1 } }));

    m.appendChild(el('<h2>Vom Startkapital zum Portfoliowert</h2><div class="chart" id="wf" role="img" aria-label="Wasserfalldiagramm der Gewinn- und Verlustbeiträge je Titel"></div>' +
      '<h2>Regression der Überrenditen (Beta)</h2><div class="chart small" id="reg" role="img" aria-label="Regression der Portfolio-Überrendite auf die Marktüberrendite"></div>'));

    // Wasserfall (Basic-Bundle kennt keinen Waterfall-Typ: gestapelte Balken mit unsichtbarer Basis)
    const steps = p.positionen.filter((x) => Math.abs(x.gv_gesamt) > 0.005).sort((a, b) => b.gv_gesamt - a.gv_gesamt).map((x) => [x.name, x.gv_gesamt]);
    if (Math.abs(gv.zinsen) > 0.005) steps.push(["Zinsen", gv.zinsen]);
    const labels = ["Start"], base = [0], up = [0], down = [0], tot = [budget];
    let run = budget;
    steps.forEach(([n, v]) => { labels.push(n); base.push(Math.min(run, run + v)); up.push(v > 0 ? v : 0); down.push(v < 0 ? -v : 0); tot.push(0); run += v; });
    labels.push("Ende"); base.push(0); up.push(0); down.push(0); tot.push(run);
    const all = [budget, run].concat(steps.map((s, i) => base[i + 1] + Math.abs(s[1])), base.slice(1, -1));
    const lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.15 || 50;
    const txt = (arr, sign) => arr.map((v) => (v ? (sign || "") + f0.format(v) : ""));
    plot($("#wf"), [
      { x: labels, y: base, type: "bar", marker: { color: "rgba(0,0,0,0)" }, hoverinfo: "skip", showlegend: false },
      { x: labels, y: tot, type: "bar", name: "Stand", marker: { color: css("--muted") }, text: txt(tot), textposition: "inside", hovertemplate: "%{x}: %{y:,.2f} €<extra></extra>" },
      { x: labels, y: up, type: "bar", name: "Gewinn ▲", marker: { color: css("--pos") }, text: txt(up, "+"), textposition: "outside", hovertemplate: "%{x}: +%{y:,.2f} €<extra></extra>" },
      { x: labels, y: down, type: "bar", name: "Verlust ▼", marker: { color: css("--neg") }, text: txt(down, "−"), textposition: "outside", hovertemplate: "%{x}: −%{y:,.2f} €<extra></extra>" },
    ], { barmode: "stack", yaxis: { range: [lo - pad, hi + pad], title: "EUR", gridcolor: css("--line") }, xaxis: { tickangle: -40 }, margin: { l: 60, r: 20, t: 20, b: 110 } });

    // Regression
    const rf = d.markt.rf_kum, idx = d.markt.index, xs = [], ys = [], tx2 = [];
    const stopAt = p.status !== "aktiv" ? d.datum.indexOf(p.ausgeschieden_am) : state.T;
    for (let i = 1; i < Math.min(state.T, stopAt + 1); i++) {
      const f = (1 + rf[i]) / (1 + rf[i - 1]) - 1;
      ys.push(p.nav[i] / p.nav[i - 1] - 1 - f); xs.push(idx[i] / idx[i - 1] - 1 - f); tx2.push(d.datum[i]);
    }
    const tr = [{ x: xs, y: ys, text: tx2, mode: "markers", type: "scatter", name: "Handelstage", marker: { size: 6, color: state.color[p.id], opacity: 0.8 }, hovertemplate: "%{text}<br>DAX %{x:.2%} · Portfolio %{y:.2%}<extra></extra>" }];
    if (isNum(a.beta_post) && xs.length) {
      const xmin = Math.min(...xs), xmax = Math.max(...xs), ad = (a.alpha || 0) / d.meta.parameter.kennzahlen.annualisierung;
      tr.push({ x: [xmin, xmax], y: [ad + a.beta_post * xmin, ad + a.beta_post * xmax], mode: "lines", type: "scatter", name: "Beta = " + num(a.beta_post), line: { color: css("--fg"), width: 2 } });
    }
    plot($("#reg"), tr, { xaxis: { title: "DAX-Überrendite (täglich)", tickformat: ".1%", gridcolor: css("--line") }, yaxis: { title: "Portfolio-Überrendite", tickformat: ".1%", gridcolor: css("--line") } });
  }
})();
