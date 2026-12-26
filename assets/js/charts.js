// ==========================================
// CHARTS: the three charts on Home, drawn with evilcharts (assets/vendor).
// The library is loaded after the page is up. If it can't load, the numbers
// beside each chart still tell the whole story.
// ==========================================

const CHARTS = { loading: null, roots: new Map(), queue: [] };

function loadCharts() {
  if (window.EvilCharts) return Promise.resolve(window.EvilCharts);
  if (!CHARTS.loading) {
    CHARTS.loading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "assets/vendor/evil-charts.js";
      s.onload = () => resolve(window.EvilCharts);
      s.onerror = () => {
        CHARTS.loading = null; // try again the next time Home is drawn
        reject(new Error("Charts didn't load"));
      };
      document.head.append(s);
    });
  }
  return CHARTS.loading;
}

// Charts whose box was replaced by a newer drawing of the page
function sweepCharts() {
  CHARTS.roots.forEach((root, el) => {
    if (el.isConnected) return;
    root.unmount();
    CHARTS.roots.delete(el);
  });
}

/** Draws build(E, h, v, base) into the element with this id. v("pri") reads a colour token. */
function drawChart(id, build, animate) {
  loadCharts()
    .then((E) => {
      sweepCharts();
      const el = document.getElementById(id);
      if (!el || !el.offsetWidth) return; // hidden at this screen size
      const css = getComputedStyle(el);
      const v = (name) => css.getPropertyValue(`--${name}`).trim();
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const base = {
        className: "h-full w-full",
        animation: !!animate && !calm,
        chartOptions: { textStyle: { fontFamily: "Plus Jakarta Sans Variable" } },
      };
      let root = CHARTS.roots.get(el);
      if (!root) {
        root = E.createRoot(el);
        CHARTS.roots.set(el, root);
      }
      root.render(build(E, E.createElement, v, base));
    })
    .catch((err) => console.warn(err.message));
}

const chartPHP = (n) => (n >= 1000 ? `₱${(n / 1000).toFixed(n % 1000 && n < 10000 ? 1 : 0)}k` : `₱${Math.round(n)}`);

/** Running total against an even budget pace. data: [{ day, you, pace }] */
function paceChart(id, data, { dark = false, hasPace = true, animate = false } = {}) {
  drawChart(id, (E, h, v, base) => {
    const L = E.EChartsLineChart;
    const config = { you: { label: "Your spending", colors: { light: [dark ? v("spark") : v("pri")] } } };
    if (hasPace) config.pace = { label: "Budget pace", colors: { light: [dark ? v("hero-2") : v("ink-3")] } };
    return h(
      L,
      { ...base, data, xDataKey: "day", curveType: "monotone", config },
      h(L.Grid),
      h(L.XAxis, { dataKey: "day", tickFormatter: (d) => d }),
      h(L.YAxis, { tickFormatter: chartPHP }),
      h(L.Tooltip, { roundness: "lg" }),
      hasPace ? h(L.Line, { dataKey: "pace", strokeVariant: "dashed", strokeWidth: 1.5 }) : null,
      h(L.Line, { dataKey: "you", strokeVariant: "solid", strokeWidth: 3, glowing: dark })
    );
  }, animate);
}

/** Spending per day, the highest one lit. data: [{ day, spent }] */
function dailyChart(id, data, animate) {
  drawChart(id, (E, h, v, base) => {
    const X = E.EChartsBarChart;
    return h(
      X,
      { ...base, data, xDataKey: "day", barRadius: 7, enableMaxValueHighlight: true, config: { spent: { label: "Spent", colors: { light: [v("pri")] } } } },
      h(X.Grid),
      h(X.XAxis, { dataKey: "day", hideDots: true, tickFormatter: (d) => String(d).split(" ")[1] }),
      h(X.YAxis, { tickFormatter: chartPHP }),
      h(X.Tooltip, { roundness: "lg" }),
      h(X.Bar, { dataKey: "spent", radius: 7 })
    );
  }, animate);
}

/** Share per category. data: [{ id, label, color (token name), value }] */
function shareChart(id, data, animate) {
  drawChart(id, (E, h, v, base) => {
    const P = E.EChartsPieChart;
    const config = Object.fromEntries(data.map((d) => [d.id, { label: d.label, colors: { light: [v(d.color)] } }]));
    return h(
      P,
      { ...base, data: data.map(({ id: key, value }) => ({ id: key, value })), dataKey: "value", nameKey: "id", config },
      h(P.Tooltip, { roundness: "lg" }),
      h(P.Pie, { innerRadius: "68%", outerRadius: "96%", paddingAngle: data.length > 1 ? 3 : 0, cornerRadius: 6, startAngle: 90, endAngle: -270 })
    );
  }, animate);
}
