
const API_BASE = "https://india-land-acquisition-risk-intelligence.onrender.com";

let modelSchema = {
    features: [],
    categorical_options: {}
};

let dashboardCharts = {};
let importanceChart = null;


// ==========================================
// CUSTOM CHART VALUE LABELS
// No external DataLabels plugin required
// ==========================================

const metricValueLabels = {
    id: "metricValueLabels",

    afterDatasetsDraw(chart) {
        if (chart.canvas.id !== "performanceChart") return;

        const { ctx } = chart;

        ctx.save();
        ctx.font = "bold 10px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = "#ffffff";

        chart.data.datasets.forEach((dataset, datasetIndex) => {
            const meta = chart.getDatasetMeta(datasetIndex);

            if (!chart.isDatasetVisible(datasetIndex)) return;

            meta.data.forEach((bar, index) => {
                const value = dataset.data[index];

                if (value === null || value === undefined) return;

                const position = bar.tooltipPosition();

                ctx.fillText(
                    Number(value).toFixed(2) + "%",
                    position.x,
                    position.y - 5
                );
            });
        });

        ctx.restore();
    }
};


// ==========================================
// API FUNCTIONS
// ==========================================

async function apiGet(endpoint) {
    const response = await fetch(`${API_BASE}${endpoint}`);
    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.detail || `API error: ${response.status}`);
    }

    return result;
}

async function apiPost(endpoint, data) {
    const response = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(data)
    });

    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.detail || "Request failed");
    }

    return result;
}


// ==========================================
// UTILITY FUNCTIONS
// ==========================================

function formatFeatureName(feature) {
    return String(feature || "")
        .replace(/_/g, " ")
        .replace(/\b\w/g, c => c.toUpperCase());
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[c]);
}

function showElement(id) {
    document.getElementById(id)?.classList.remove("hidden");
}

function hideElement(id) {
    document.getElementById(id)?.classList.add("hidden");
}

function showError(id, message) {
    const element = document.getElementById(id);

    if (element) {
        element.textContent = message;
        element.style.display = "block";
    }
}

function clearError(id) {
    const element = document.getElementById(id);

    if (element) {
        element.textContent = "";
        element.style.display = "none";
    }
}


// ==========================================
// NAVIGATION
// ==========================================

function showPage(pageName) {
    document.querySelectorAll(".page").forEach(page => {
        page.classList.remove("active");
    });

    document.querySelectorAll(".nav-link").forEach(link => {
        link.classList.remove("active");
    });

    const target = document.getElementById(pageName);

    if (target) {
        target.classList.add("active");
    }

    const activeLink = document.querySelector(
        `.nav-link[data-page="${pageName}"]`
    );

    if (activeLink) {
        activeLink.classList.add("active");
    }

    const titles = {
        dashboard: "Risk Intelligence Dashboard",
        prediction: "Prediction Lab",
        simulator: "What-if Risk Simulator",
        insights: "Model Insights"
    };

    const title = document.getElementById("pageTitle");
    const breadcrumb = document.getElementById("pageName");

    if (title) {
        title.textContent = titles[pageName] || pageName;
    }

    if (breadcrumb) {
        breadcrumb.textContent = pageName.toUpperCase();
    }

    if (pageName === "insights") {
        loadInsights();
    }
}

function initializeNavigation() {
    document.querySelectorAll(".nav-link").forEach(button => {
        button.addEventListener("click", () => {
            showPage(button.dataset.page);
        });
    });

    document.querySelectorAll("[data-go]").forEach(button => {
        button.addEventListener("click", () => {
            showPage(button.dataset.go);
        });
    });
}


// ==========================================
// BACKEND CONNECTION
// ==========================================

async function checkBackend() {
    const status = document.getElementById("apiStatus");
    const dot = document.getElementById("apiDot");

    try {
        const result = await apiGet("/api/health");

        if (result.status === "healthy") {
            if (status) status.textContent = "API Connected";
            if (dot) dot.classList.add("connected");
            return true;
        }

        throw new Error("Backend is not healthy");

    } catch (error) {
        console.error("Backend connection:", error);

        if (status) status.textContent = "API Disconnected";
        if (dot) dot.classList.remove("connected");

        return false;
    }
}


// ==========================================
// LOAD MODEL SCHEMA
// ==========================================

async function loadSchema() {
    const count = document.getElementById("featureCount");

    try {
        const schema = await apiGet("/api/schema");

        if (!Array.isArray(schema.features) || !schema.features.length) {
            throw new Error("No model features returned by backend");
        }

        modelSchema = {
            features: schema.features,
            categorical_options: schema.categorical_options || {}
        };

        if (count) {
            count.textContent =
                `${modelSchema.features.length} model input features detected`;
        }

        renderPredictionFields();

        console.log("Loaded model features:", modelSchema.features);

    } catch (error) {
        console.error("Schema error:", error);

        if (count) {
            count.textContent = "Unable to load model features";
        }

        showError("predictionError", error.message);
    }
}


// ==========================================
// DYNAMIC FORM FIELDS
// ==========================================

function createFeatureField(feature, prefix) {
    const wrapper = document.createElement("div");
    wrapper.className = "form-group";

    const label = document.createElement("label");
    label.textContent = formatFeatureName(feature);

    const inputId = `${prefix}-${feature}`;
    label.htmlFor = inputId;

    const categories = modelSchema.categorical_options[feature];

    let input;

    if (Array.isArray(categories) && categories.length > 0) {
        input = document.createElement("select");

        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = `Select ${formatFeatureName(feature)}`;
        placeholder.disabled = true;
        placeholder.selected = true;

        input.appendChild(placeholder);

        categories.forEach(category => {
            const option = document.createElement("option");
            option.value = category;
            option.textContent = category;
            input.appendChild(option);
        });

    } else {
        input = document.createElement("input");
        input.type = "number";

        if (feature.includes("Month")) {
            input.min = "1";
            input.max = "12";
            input.step = "1";
        } else if (feature.includes("Year")) {
            input.step = "1";
        } else {
            input.step = "any";
        }

        input.placeholder = `Enter ${formatFeatureName(feature)}`;
    }

    input.id = inputId;
    input.name = feature;
    input.required = true;
    input.className = "form-control";

    wrapper.appendChild(label);
    wrapper.appendChild(input);

    return wrapper;
}

function renderPredictionFields() {
    const container = document.getElementById("predictionFields");

    if (!container) return;

    container.innerHTML = "";

    modelSchema.features.forEach(feature => {
        container.appendChild(
            createFeatureField(feature, "prediction")
        );
    });
}

function renderSimulatorFields() {
    const baseline = document.getElementById("baselineFields");
    const modified = document.getElementById("modifiedFields");

    if (!baseline || !modified) return;

    baseline.innerHTML = "";
    modified.innerHTML = "";

    modelSchema.features.forEach(feature => {
        baseline.appendChild(
            createFeatureField(feature, "baseline")
        );

        modified.appendChild(
            createFeatureField(feature, "modified")
        );
    });
}


// ==========================================
// COLLECT FORM INPUTS
// ==========================================

function collectFeatures(containerId) {
    const container = document.getElementById(containerId);

    if (!container) {
        throw new Error(`Input container not found: ${containerId}`);
    }

    const features = {};

    for (const feature of modelSchema.features) {
        const input = container.querySelector(
            `[name="${feature}"]`
        );

        if (!input || input.value.trim() === "") {
            throw new Error(
                `Please enter ${formatFeatureName(feature)}`
            );
        }

        if (input.type === "number") {
            const value = Number(input.value);

            if (!Number.isFinite(value)) {
                throw new Error(`Invalid value for ${feature}`);
            }

            if (input.min !== "" && value < Number(input.min)) {
                throw new Error(`${feature} is below its minimum`);
            }

            if (input.max !== "" && value > Number(input.max)) {
                throw new Error(`${feature} is above its maximum`);
            }

            features[feature] = value;

        } else {
            features[feature] = input.value;
        }
    }

    return features;
}


// ==========================================
// DISPLAY PREDICTION RESULT
// ==========================================

function displayPrediction(result) {
    const predictionResult = document.getElementById("predictionResult");
    const predictedRisk = document.getElementById("predictedRisk");
    const riskBadge = document.getElementById("riskBadge");
    const probabilityBars = document.getElementById("probabilityBars");

    if (!predictionResult) return;

    const risk = String(result.prediction || "Unknown");

    if (predictedRisk) {
        predictedRisk.textContent = risk;
    }

    if (riskBadge) {
        riskBadge.textContent = risk.toUpperCase();
        riskBadge.className = "result-badge " + risk.toLowerCase();
    }

    if (probabilityBars) {
        probabilityBars.innerHTML = "";

        Object.entries(result.probabilities || {}).forEach(
            ([label, probability]) => {
                const percentage = Number(probability) * 100;

                const row = document.createElement("div");
                row.className = "probability-item";

                row.innerHTML = `
                    <div class="probability-header">
                        <span>${escapeHTML(label)}</span>
                        <strong>${percentage.toFixed(2)}%</strong>
                    </div>
                    <div class="probability-track">
                        <div class="probability-fill"
                             style="width:${Math.max(0, Math.min(100, percentage))}%">
                        </div>
                    </div>
                `;

                probabilityBars.appendChild(row);
            }
        );
    }

    predictionResult.classList.remove("hidden");
}


// ==========================================
// GENERATE PREDICTION
// ==========================================

async function generatePrediction(event) {
    event.preventDefault();

    clearError("predictionError");

    const button = document.querySelector(
        "#predictionForm button[type='submit']"
    );

    try {
        const features = collectFeatures("predictionFields");

        if (button) {
            button.disabled = true;
            button.textContent = "Generating Prediction...";
        }

        const result = await apiPost("/api/predict", {
            features: features
        });

        displayPrediction(result);

        console.log("Prediction result:", result);

    } catch (error) {
        console.error("Prediction failed:", error);
        showError("predictionError", error.message);

    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = "Generate Risk Prediction →";
        }
    }
}


// ==========================================
// MODEL INSIGHTS
// ==========================================

async function loadInsights() {
    try {
        clearError("insightError");

        const result = await apiGet("/api/insights");
        const importance = result.feature_importance || {};

        const entries = Object.entries(importance);

        if (!entries.length) {
            showError(
                "insightError",
                result.message ||
                "No feature importance values returned by the backend."
            );
            return;
        }

        renderImportanceChart(entries);

    } catch (error) {
        console.error("Insights error:", error);
        showError("insightError", error.message);
    }
}

function renderImportanceChart(entries) {
    const canvas = document.getElementById("importanceChart");

    if (!canvas || typeof Chart === "undefined") return;

    if (importanceChart) {
        importanceChart.destroy();
    }

    importanceChart = new Chart(canvas, {
        type: "bar",

        data: {
            labels: entries.map(([name]) => formatFeatureName(name)),

            datasets: [{
                label: "Feature Importance",
                data: entries.map(([, value]) => Number(value)),
                backgroundColor: "#55c7dc",
                borderColor: "#249bb3",
                borderWidth: 1,
                borderRadius: 5
            }]
        },

        options: {
            indexAxis: "y",
            responsive: true,
            maintainAspectRatio: false,

            plugins: {
                legend: {
                    display: false
                },

                tooltip: {
                    enabled: true
                }
            },

            scales: {
                x: {
                    beginAtZero: true,

                    ticks: {
                        color: "#ffffff"
                    },

                    grid: {
                        color: "rgba(255,255,255,0.12)"
                    }
                },

                y: {
                    ticks: {
                        color: "#ffffff"
                    },

                    grid: {
                        display: false
                    }
                }
            }
        }
    });
}


// ==========================================
// DASHBOARD CHARTS
// ==========================================

function initializeDashboardCharts() {

    if (typeof Chart === "undefined") {
        console.warn("Chart.js is not loaded");
        return;
    }

    if (!Chart.registry.plugins.get("metricValueLabels")) {
        Chart.register(metricValueLabels);
    }


    // ======================================
    // RISK DISTRIBUTION DOUGHNUT CHART
    // ======================================

    const riskCanvas = document.getElementById("riskChart");

    if (riskCanvas && !dashboardCharts.risk) {

        dashboardCharts.risk = new Chart(riskCanvas, {

            type: "doughnut",

            data: {
                labels: ["Low", "Medium", "High"],

                datasets: [{
                    data: [1029, 495, 158],

                    backgroundColor: [
                        "#55c7dc",
                        "#f5c65e",
                        "#f08091"
                    ],

                    borderColor: "#111d31",
                    borderWidth: 4,
                    hoverOffset: 8
                }]
            },

            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: "65%",

                plugins: {
                    legend: {
                        position: "bottom",

                        labels: {
                            color: "#ffffff",
                            padding: 20,
                            usePointStyle: true,
                            pointStyle: "circle"
                        }
                    },

                    tooltip: {
                        callbacks: {
                            label: function (context) {
                                const total = context.dataset.data.reduce(
                                    (sum, value) => sum + value, 0
                                );

                                const percentage =
                                    (context.raw / total * 100).toFixed(2);

                                return `${context.label}: ${context.raw} (${percentage}%)`;
                            }
                        }
                    }
                }
            }
        });
    }


    // ======================================
    // MODEL PERFORMANCE GROUPED BAR CHART
    // ======================================

    const performanceCanvas =
        document.getElementById("performanceChart");

    if (performanceCanvas && !dashboardCharts.performance) {

        dashboardCharts.performance = new Chart(
            performanceCanvas,
            {
                type: "bar",

                data: {
                    labels: [
                        "Original XGBoost",
                        "Random Forest",
                        "Tuned XGBoost"
                    ],

                    datasets: [
                        {
                            label: "Accuracy (%)",
                            data: [80.42, 80.12, 76.85],
                            backgroundColor: "#38bdf8",
                            borderColor: "#0ea5e9",
                            borderWidth: 1,
                            borderRadius: 5
                        },

                        {
                            label: "Weighted Precision (%)",
                            data: [83.13, 81.30, 79.93],
                            backgroundColor: "#fb7185",
                            borderColor: "#f43f5e",
                            borderWidth: 1,
                            borderRadius: 5
                        },

                        {
                            label: "Weighted Recall (%)",
                            data: [80.42, 80.12, 76.85],
                            backgroundColor: "#a78bfa",
                            borderColor: "#8b5cf6",
                            borderWidth: 1,
                            borderRadius: 5
                        },

                        {
                            label: "Weighted F1 (%)",
                            data: [81.10, 80.49, 77.96],
                            backgroundColor: "#fbbf24",
                            borderColor: "#f59e0b",
                            borderWidth: 1,
                            borderRadius: 5
                        }
                    ]
                },

                options: {
                    responsive: true,
                    maintainAspectRatio: false,

                    layout: {
                        padding: {
                            top: 25,
                            right: 10
                        }
                    },

                    interaction: {
                        mode: "index",
                        intersect: false
                    },

                    plugins: {
                        legend: {
                            display: true,
                            position: "bottom",

                            labels: {
                                color: "#ffffff",
                                padding: 16,
                                usePointStyle: true,
                                pointStyle: "circle",

                                font: {
                                    size: 12,
                                    weight: "bold"
                                }
                            }
                        },

                        tooltip: {
                            enabled: true,

                            callbacks: {
                                label: function (context) {
                                    return `${context.dataset.label}: ${Number(context.raw).toFixed(2)}%`;
                                }
                            }
                        }
                    },

                    scales: {
                        x: {
                            ticks: {
                                color: "#ffffff",

                                font: {
                                    size: 11,
                                    weight: "bold"
                                }
                            },

                            grid: {
                                display: false
                            }
                        },

                        y: {
                            beginAtZero: true,
                            max: 100,

                            ticks: {
                                color: "#ffffff",

                                callback: function (value) {
                                    return value + "%";
                                }
                            },

                            grid: {
                                color: "rgba(255,255,255,0.15)"
                            }
                        }
                    }
                }
            }
        );
    }
}


// ==========================================
// INITIALIZE APPLICATION
// ==========================================

document.addEventListener("DOMContentLoaded", async () => {

    initializeNavigation();

    const predictionForm =
        document.getElementById("predictionForm");

    if (predictionForm) {
        predictionForm.addEventListener(
            "submit",
            generatePrediction
        );
    }

    await checkBackend();

    await loadSchema();

    initializeDashboardCharts();

    console.log("LandRisk AI initialized successfully");
});
