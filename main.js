import { Chart, registerables } from "chart.js";

Chart.register(...registerables);

const DEFAULT_BASE_URL = "http://ec2-54-204-61-138.compute-1.amazonaws.com:3000";
const LEGACY_BASE_URLS = new Set([
  "http://ec2-54-226-204-58.compute-1.amazonaws.com:3000",
]);
const STORAGE_KEY = "electricitygrid-demo-settings";
const REGIONS_BY_NETWORK = {
  NEM: ["NSW1", "QLD1", "VIC1", "SA1", "TAS1"],
  WEM: ["WEM"],
};

const defaultSettings = {
  baseUrl: DEFAULT_BASE_URL,
  token: "local-dev-token",
  network: "NEM",
  region: "NSW1",
  metric: "price",
  interval: "1h",
  historyRange: "7d",
  statsRange: "30d",
  fueltech: "",
};

const elements = {
  configForm: document.querySelector("#config-form"),
  analyticsForm: document.querySelector("#analytics-form"),
  refreshAllButton: document.querySelector("#refresh-all"),
  refreshAnalyticsButton: document.querySelector("#refresh-analytics"),
  resetSettingsButton: document.querySelector("#reset-settings"),
  baseUrl: document.querySelector("#base-url"),
  token: document.querySelector("#api-token"),
  network: document.querySelector("#network"),
  region: document.querySelector("#region"),
  metric: document.querySelector("#metric"),
  interval: document.querySelector("#interval"),
  historyRange: document.querySelector("#history-range"),
  statsRange: document.querySelector("#stats-range"),
  fueltech: document.querySelector("#fueltech"),
  statusBanner: document.querySelector("#status-banner"),
  lastUpdated: document.querySelector("#last-updated"),
  overviewCards: document.querySelector("#overview-cards"),
  historyInsights: document.querySelector("#history-insights"),
  statsCards: document.querySelector("#stats-cards"),
  priceChart: document.querySelector("#price-chart"),
  generationChart: document.querySelector("#generation-chart"),
  historyChart: document.querySelector("#history-chart"),
};

const charts = {
  price: null,
  generation: null,
  history: null,
};

function loadSettings() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) {
    return { ...defaultSettings };
  }

  try {
    const parsed = { ...defaultSettings, ...JSON.parse(saved) };
    return sanitiseSettings(parsed);
  } catch {
    return { ...defaultSettings };
  }
}

let settings = loadSettings();

function saveSettings() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

function normaliseBaseUrl(url) {
  const trimmed = url.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return DEFAULT_BASE_URL;
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    return `http://${trimmed}`;
  }

  return trimmed;
}

function sanitiseSettings(candidate) {
  const next = { ...defaultSettings, ...candidate };
  next.baseUrl = normaliseBaseUrl(next.baseUrl);
  next.token = typeof next.token === "string" && next.token.trim() ? next.token.trim() : defaultSettings.token;

  if (LEGACY_BASE_URLS.has(next.baseUrl)) {
    next.baseUrl = DEFAULT_BASE_URL;
  }

  if (!REGIONS_BY_NETWORK[next.network]?.includes(next.region)) {
    next.region = REGIONS_BY_NETWORK[next.network][0];
  }

  return next;
}

function showStatus(message, kind = "error") {
  elements.statusBanner.hidden = false;
  elements.statusBanner.textContent = message;
  elements.statusBanner.className = `status-banner${kind === "success" ? " is-success" : ""}`;
}

function clearStatus() {
  elements.statusBanner.hidden = true;
  elements.statusBanner.textContent = "";
  elements.statusBanner.className = "status-banner";
}

function formatNumber(value, decimals = 1) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return "N/A";
  }

  return new Intl.NumberFormat("en-AU", {
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals === 0 ? 0 : 1,
  }).format(value);
}

function formatCompact(value) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return "N/A";
  }

  return new Intl.NumberFormat("en-AU", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function formatTimestamp(value) {
  if (!value) {
    return "N/A";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("en-AU", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function metricLabel(metric) {
  const labels = {
    price: "Price",
    demand_mw: "Demand",
    generation_mw: "Generation",
    renewables_pct: "Renewables %",
    emissions_volume: "Emissions volume",
    emission_intensity: "Emission intensity",
  };

  return labels[metric] ?? metric;
}

function metricUnit(metric) {
  const units = {
    price: "$/MWh",
    demand_mw: "MW",
    generation_mw: "MW",
    renewables_pct: "%",
    emissions_volume: "tCO2e / 30m",
    emission_intensity: "kgCO2e / MWh",
  };

  return units[metric] ?? "";
}

function setFormValues() {
  elements.baseUrl.value = settings.baseUrl;
  elements.token.value = settings.token;
  elements.network.value = settings.network;
  updateRegionOptions();
  elements.region.value = settings.region;
  elements.metric.value = settings.metric;
  elements.interval.value = settings.interval;
  elements.historyRange.value = settings.historyRange;
  elements.statsRange.value = settings.statsRange;
  elements.fueltech.value = settings.fueltech;
}

function updateRegionOptions() {
  const availableRegions = REGIONS_BY_NETWORK[settings.network];

  if (!availableRegions.includes(settings.region)) {
    settings.region = availableRegions[0];
  }

  elements.region.innerHTML = availableRegions
    .map((region) => `<option value="${region}">${region}</option>`)
    .join("");
}

function readFormValues() {
  settings = sanitiseSettings({
    ...settings,
    baseUrl: normaliseBaseUrl(elements.baseUrl.value || DEFAULT_BASE_URL),
    token: elements.token.value.trim(),
    network: elements.network.value,
    region: elements.region.value,
    metric: elements.metric.value,
    interval: elements.interval.value,
    historyRange: elements.historyRange.value,
    statsRange: elements.statsRange.value,
    fueltech: elements.fueltech.value.trim(),
  });
}

async function fetchEnvelope(path, params = {}, options = {}) {
  const url = new URL(`${settings.baseUrl}${path}`);
  const requiresAuth = options.requiresAuth ?? true;

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  const headers = { Accept: "application/json" };
  if (requiresAuth) {
    if (!settings.token) {
      throw new Error("Enter a bearer token to access the protected API endpoints.");
    }
    headers.Authorization = `Bearer ${settings.token}`;
  } else if (settings.token) {
    headers.Authorization = `Bearer ${settings.token}`;
  }

  const response = await fetch(url, { headers });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(payload.error ?? `Request failed with status ${response.status}`);
  }

  return payload;
}

function unwrapAttribute(envelope) {
  return envelope?.events?.[0]?.attribute;
}

function renderOverviewCards({ health, networkSnapshot, regionSnapshot }) {
  const cards = [
    {
      label: "API status",
      value: health?.status ?? "Unknown",
      subtext: `Buffer: ${health?.buffer_size ?? "N/A"} records`,
    },
    {
      label: `${settings.network} demand`,
      value: networkSnapshot?.summary?.demand_mw != null ? `${formatCompact(networkSnapshot.summary.demand_mw)} MW` : "N/A",
      subtext: `Updated ${formatTimestamp(networkSnapshot?.updated_at)}`,
    },
    {
      label: `${settings.network} renewables`,
      value:
        networkSnapshot?.summary?.renewables_pct != null
          ? `${formatNumber(networkSnapshot.summary.renewables_pct)}%`
          : "N/A",
      subtext:
        networkSnapshot?.summary?.renewables_mw != null
          ? `${formatCompact(networkSnapshot.summary.renewables_mw)} MW renewable generation`
          : "No data",
    },
    {
      label: `${settings.region} price`,
      value:
        regionSnapshot?.price_dollar_per_mwh != null
          ? `$${formatNumber(regionSnapshot.price_dollar_per_mwh)}`
          : "N/A",
      subtext: "Current regional spot price",
    },
    {
      label: `${settings.region} emissions`,
      value:
        regionSnapshot?.emissions?.intensity_kgco2e_per_mwh != null
          ? `${formatNumber(regionSnapshot.emissions.intensity_kgco2e_per_mwh)} kg`
          : "N/A",
      subtext: "Emission intensity per MWh",
    },
    {
      label: `${settings.region} demand`,
      value: regionSnapshot?.demand_mw != null ? `${formatCompact(regionSnapshot.demand_mw)} MW` : "N/A",
      subtext: "Regional live demand",
    },
  ];

  elements.overviewCards.innerHTML = cards
    .map(
      (card) => `
        <article class="card">
          <div class="card-label">${card.label}</div>
          <div class="card-value">${card.value}</div>
          <div class="card-subtext">${card.subtext}</div>
        </article>
      `,
    )
    .join("");
}

function destroyChart(chart) {
  if (chart) {
    chart.destroy();
  }
}

function resetProtectedViews() {
  destroyChart(charts.price);
  destroyChart(charts.generation);
  destroyChart(charts.history);
  charts.price = null;
  charts.generation = null;
  charts.history = null;
  elements.statsCards.innerHTML = "";
}

function renderPriceChart(priceRows) {
  const rows = [...priceRows]
    .filter((row) => typeof row.price_dollar_per_mwh === "number")
    .sort((left, right) => right.price_dollar_per_mwh - left.price_dollar_per_mwh);

  destroyChart(charts.price);
  charts.price = new Chart(elements.priceChart, {
    type: "bar",
    data: {
      labels: rows.map((row) => `${row.region} (${row.network})`),
      datasets: [
        {
          label: "Price ($/MWh)",
          data: rows.map((row) => row.price_dollar_per_mwh),
          backgroundColor: "#2563eb",
          borderRadius: 8,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false,
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          title: {
            display: true,
            text: "$/MWh",
          },
        },
      },
    },
  });
}

function renderGenerationChart(regionSnapshot, networkSnapshot) {
  const rows = [...(regionSnapshot?.generation?.length ? regionSnapshot.generation : networkSnapshot?.generation ?? [])]
    .filter((row) => typeof row.power_mw === "number" && row.power_mw > 0);

  destroyChart(charts.generation);

  if (rows.length === 0) {
    charts.generation = new Chart(elements.generationChart, {
      type: "doughnut",
      data: {
        labels: ["No generation data"],
        datasets: [{ data: [1], backgroundColor: ["#e5e7eb"] }],
      },
      options: {
        plugins: { legend: { position: "bottom" } },
      },
    });
    return;
  }

  charts.generation = new Chart(elements.generationChart, {
    type: "doughnut",
    data: {
      labels: rows.map((row) => row.label || row.fueltech),
      datasets: [
        {
          data: rows.map((row) => row.power_mw),
          backgroundColor: ["#2563eb", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#14b8a6", "#6b7280"],
          borderWidth: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "bottom",
        },
      },
    },
  });
}

function summariseHistory(series) {
  const points = series.filter((point) => typeof point.value === "number");
  if (points.length === 0) {
    return [
      { title: "Data quality", text: "No numeric points returned for the selected query." },
      { title: "Suggestion", text: "Try a different metric, interval, range, or fueltech filter." },
    ];
  }

  const first = points[0];
  const latest = points[points.length - 1];
  const values = points.map((point) => point.value);
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  const min = points.reduce((current, point) => (point.value < current.value ? point : current), points[0]);
  const max = points.reduce((current, point) => (point.value > current.value ? point : current), points[0]);
  const delta = latest.value - first.value;
  const direction = delta > 0 ? "up" : delta < 0 ? "down" : "flat";
  const percentChange = first.value === 0 ? null : (delta / Math.abs(first.value)) * 100;

  return [
    {
      title: "Trend",
      text:
        percentChange == null
          ? `${metricLabel(settings.metric)} is ${direction} by ${formatNumber(delta)} ${metricUnit(settings.metric)} from the first point.`
          : `${metricLabel(settings.metric)} is ${direction} by ${formatNumber(percentChange)}% across the selected window.`,
    },
    {
      title: "Average",
      text: `Average ${metricLabel(settings.metric).toLowerCase()} was ${formatNumber(average)} ${metricUnit(settings.metric)}.`,
    },
    {
      title: "High",
      text: `${formatNumber(max.value)} ${metricUnit(settings.metric)} at ${formatTimestamp(max.timestamp)}.`,
    },
    {
      title: "Low",
      text: `${formatNumber(min.value)} ${metricUnit(settings.metric)} at ${formatTimestamp(min.timestamp)}.`,
    },
  ];
}

function renderHistoryInsights(series) {
  const insights = summariseHistory(series);
  elements.historyInsights.innerHTML = insights
    .map(
      (item) => `
        <article class="insight-item">
          <div class="insight-title">${item.title}</div>
          <div>${item.text}</div>
        </article>
      `,
    )
    .join("");
}

function renderHistoryChart(historyPayload) {
  const series = [...(historyPayload?.series ?? [])].sort(
    (left, right) => new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime(),
  );

  destroyChart(charts.history);
  charts.history = new Chart(elements.historyChart, {
    type: "line",
    data: {
      labels: series.map((point) => formatTimestamp(point.timestamp)),
      datasets: [
        {
          label: `${metricLabel(settings.metric)} (${metricUnit(settings.metric)})`,
          data: series.map((point) => point.value),
          borderColor: "#111827",
          backgroundColor: "rgba(17, 24, 39, 0.08)",
          tension: 0.25,
          fill: true,
          pointRadius: 1.5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false,
      },
      plugins: {
        legend: {
          display: true,
        },
      },
      scales: {
        y: {
          title: {
            display: true,
            text: metricUnit(settings.metric),
          },
        },
      },
    },
  });

  renderHistoryInsights(series);
}

function renderStats(stats) {
  const rows = [
    ["Demand min", stats?.demand_mw?.min],
    ["Demand max", stats?.demand_mw?.max],
    ["Renewables min", stats?.renewables_pct?.min],
    ["Renewables max", stats?.renewables_pct?.max],
    ["Price min", stats?.price?.min],
    ["Price max", stats?.price?.max],
  ];

  elements.statsCards.innerHTML = rows
    .map(
      ([label, entry]) => `
        <article class="stat-card">
          <div class="stat-label">${label}</div>
          <div class="stat-value">${entry?.value == null ? "N/A" : formatNumber(entry.value)}</div>
          <div class="stat-subtext">${entry?.timestamp ? formatTimestamp(entry.timestamp) : "No timestamp available"}</div>
        </article>
      `,
    )
    .join("");
}

async function loadOverview() {
  const [healthEnvelope, liveEnvelope, regionEnvelope, priceEnvelope] = await Promise.all([
    fetchEnvelope("/v1/health", {}, { requiresAuth: false }),
    fetchEnvelope("/v1/live", { network: settings.network }),
    fetchEnvelope(`/v1/live/region/${settings.region}`),
    fetchEnvelope("/v1/live/price"),
  ]);

  const health = unwrapAttribute(healthEnvelope);
  const networkSnapshot = unwrapAttribute(liveEnvelope);
  const regionSnapshot = unwrapAttribute(regionEnvelope);
  const priceRows = unwrapAttribute(priceEnvelope) ?? [];

  elements.lastUpdated.textContent = `Updated ${formatTimestamp(networkSnapshot?.updated_at)}`;
  renderOverviewCards({ health, networkSnapshot, regionSnapshot });
  renderPriceChart(priceRows);
  renderGenerationChart(regionSnapshot, networkSnapshot);
}

async function loadAnalytics() {
  const historyParams = {
    metric: settings.metric,
    network: settings.network,
    interval: settings.interval,
    range: settings.historyRange,
    region: settings.region,
    fueltech: settings.fueltech || undefined,
  };

  const statsParams = {
    range: settings.statsRange,
    network: settings.network,
    region: settings.region,
  };

  const [historyEnvelope, statsEnvelope] = await Promise.all([
    fetchEnvelope("/v1/history", historyParams),
    fetchEnvelope("/v1/stats", statsParams),
  ]);

  renderHistoryChart(unwrapAttribute(historyEnvelope));
  renderStats(unwrapAttribute(statsEnvelope));
}

async function loadPage() {
  readFormValues();
  updateRegionOptions();
  elements.region.value = settings.region;
  saveSettings();

  try {
    clearStatus();

    const healthEnvelope = await fetchEnvelope("/v1/health", {}, { requiresAuth: false });
    const health = unwrapAttribute(healthEnvelope);
    renderOverviewCards({
      health,
      networkSnapshot: null,
      regionSnapshot: null,
    });

    if (!settings.token) {
      resetProtectedViews();
      elements.lastUpdated.textContent = "Waiting for bearer token";
      elements.historyInsights.innerHTML = `
        <article class="insight-item">
          <div class="insight-title">Protected endpoints</div>
          <div>Add the API token to load live snapshots, charts, and analytics.</div>
        </article>
      `;
      elements.statsCards.innerHTML = "";
      showStatus("Health check succeeded. Add the bearer token to load the protected data views.", "success");
      return;
    }

    await loadOverview();
    await loadAnalytics();
    clearStatus();
  } catch (error) {
    resetProtectedViews();
    showStatus(error instanceof Error ? error.message : "Something went wrong while loading the dashboard.");
  }
}

elements.network.addEventListener("change", () => {
  settings.network = elements.network.value;
  updateRegionOptions();
  elements.region.value = settings.region;
});

elements.configForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  await loadPage();
  showStatus("Connection settings saved and dashboard refreshed.", "success");
});

elements.analyticsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  readFormValues();
  saveSettings();

  try {
    clearStatus();
    await loadOverview();
    await loadAnalytics();
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Unable to refresh analytics.");
  }
});

elements.refreshAllButton.addEventListener("click", () => {
  void loadPage();
});

elements.refreshAnalyticsButton.addEventListener("click", async () => {
  readFormValues();
  saveSettings();

  try {
    clearStatus();
    await loadAnalytics();
    showStatus("Analytics refreshed.", "success");
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Unable to refresh analytics.");
  }
});

elements.resetSettingsButton.addEventListener("click", async () => {
  settings = { ...defaultSettings };
  setFormValues();
  saveSettings();
  await loadPage();
  showStatus("Demo settings reset to the default EC2 API target.", "success");
});

setFormValues();
void loadPage();
