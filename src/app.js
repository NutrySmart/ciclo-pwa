import {
  getAllDailyLogs,
  saveDailyLog,
  deleteDailyLog,
  getSettings,
  saveSettings,
  exportBackup,
  importBackup,
} from "./db.js";
import { analyzeCycle, getTodayString } from "./cycleEngine.js";

// ==========================================
// Catálogos de la interfaz
// ==========================================

const FLOW_OPTIONS = [
  { id: "none", label: "Nada" },
  { id: "spotting", label: "Manch." },
  { id: "light", label: "Ligero" },
  { id: "medium", label: "Medio" },
  { id: "heavy", label: "Fuerte" },
];

const SYMPTOM_OPTIONS = [
  { id: "colicos", label: "Cólicos" },
  { id: "dolor_cabeza", label: "Dolor de cabeza" },
  { id: "fatiga", label: "Fatiga" },
  { id: "hinchazon", label: "Hinchazón" },
  { id: "sensibilidad", label: "Sensibilidad" },
  { id: "acne", label: "Acné" },
  { id: "antojos", label: "Antojos" },
];

const MOOD_OPTIONS = [
  { id: "tranquila", label: "Tranquila" },
  { id: "feliz", label: "Feliz" },
  { id: "sensible", label: "Sensible" },
  { id: "irritable", label: "Irritable" },
  { id: "ansiosa", label: "Ansiosa" },
  { id: "cansada", label: "Cansada" },
];

const BLEEDING_FLOWS = new Set(["light", "medium", "heavy"]);

// ==========================================
// Estado en memoria
// ==========================================

const todayStr = getTodayString();
const [todayYear, todayMonth] = todayStr.split("-").map(Number);

const state = {
  logs: [],
  logsByDate: new Map(),
  settings: null,
  analysis: null,
  viewYear: todayYear,
  viewMonth: todayMonth - 1, // 0-11
  selectedDate: todayStr,
  draft: {
    flow: "none",
    symptoms: new Set(),
    mood: null,
    note: "",
  },
};

// ==========================================
// Referencias al DOM
// ==========================================

const el = {
  headerToday: document.getElementById("header-today"),
  summaryCard: document.getElementById("summary-card"),
  monthLabel: document.getElementById("calendar-month-label"),
  calendarGrid: document.getElementById("calendar-grid"),
  btnPrevMonth: document.getElementById("btn-prev-month"),
  btnNextMonth: document.getElementById("btn-next-month"),
  btnGoToday: document.getElementById("btn-go-today"),
  editorDateLabel: document.getElementById("editor-date-label"),
  btnDeleteLog: document.getElementById("btn-delete-log"),
  dayForm: document.getElementById("day-form"),
  flowOptions: document.getElementById("flow-options"),
  symptomOptions: document.getElementById("symptom-options"),
  moodOptions: document.getElementById("mood-options"),
  inputNote: document.getElementById("input-note"),
  settingsModal: document.getElementById("settings-modal"),
  btnOpenSettings: document.getElementById("btn-open-settings"),
  btnCloseSettings: document.getElementById("btn-close-settings"),
  settingsForm: document.getElementById("settings-form"),
  setCycle: document.getElementById("set-cycle"),
  setPeriod: document.getElementById("set-period"),
  setLuteal: document.getElementById("set-luteal"),
  btnExportJson: document.getElementById("btn-export-json"),
  inputImportJson: document.getElementById("input-import-json"),
  toast: document.getElementById("toast"),
};

// ==========================================
// Utilidades de formato y notificaciones
// ==========================================

function formatLocalDate(dateStr, options) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es-MX", options);
}

function buildDateStr(year, monthIndex, day) {
  const m = String(monthIndex + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

let toastTimer = null;
function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.classList.add("hidden");
  }, 2400);
}

// ==========================================
// Carga de datos y recálculo
// ==========================================

async function refreshData() {
  const [logs, settings] = await Promise.all([getAllDailyLogs(), getSettings()]);
  state.logs = logs;
  state.logsByDate = new Map(logs.map((log) => [log.date, log]));
  state.settings = settings;
  state.analysis = analyzeCycle(logs, settings, todayStr);

  renderSummary();
  renderCalendar();
  loadSelectedDayIntoEditor();
}

// ==========================================
// Render: Tarjeta de resumen
// ==========================================

function renderSummary() {
  const { analysis } = state;

  if (!analysis || !analysis.hasData) {
    el.summaryCard.innerHTML = `
      <div class="space-y-1">
        <span class="inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700">
          Sin historial aún
        </span>
        <h2 class="text-lg font-bold text-slate-800">Registra tu primer día</h2>
        <p class="text-xs text-slate-500">
          Selecciona un día en el calendario y marca tu flujo para comenzar a calcular tus ciclos y predicciones.
        </p>
      </div>
    `;
    return;
  }

  const { current, prediction, averages } = analysis;

  let badgeClass = "bg-slate-100 text-slate-700";
  let badgeText = "Fase regular";
  let headline = "";

  if (current.phase === "period") {
    badgeClass = "bg-rose-100 text-rose-700";
    badgeText = "En periodo";
    headline = `Día ${current.cycleDay} de tu ciclo`;
  } else if (current.phase === "late") {
    badgeClass = "bg-amber-100 text-amber-800";
    badgeText = "Posible retraso";
    headline = `${current.lateDays} ${current.lateDays === 1 ? "día" : "días"} de retraso`;
  } else if (current.phase === "fertile") {
    badgeClass = "bg-teal-100 text-teal-800";
    badgeText = "Ventana fértil estimada";
    headline = `Próximo periodo en ${current.daysUntilNextPeriod} ${current.daysUntilNextPeriod === 1 ? "día" : "días"}`;
  } else {
    headline =
      current.daysUntilNextPeriod === 0
        ? "Tu periodo podría empezar hoy"
        : `Próximo periodo en ${current.daysUntilNextPeriod} ${current.daysUntilNextPeriod === 1 ? "día" : "días"}`;
  }

  const nextDateText = formatLocalDate(prediction.nextPeriodStart, {
    day: "numeric",
    month: "short",
  });

  el.summaryCard.innerHTML = `
    <div class="flex items-start justify-between gap-2">
      <div class="space-y-1">
        <span class="inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${badgeClass}">
          ${badgeText}
        </span>
        <h2 class="text-lg font-bold text-slate-800 leading-snug">${headline}</h2>
        <p class="text-xs text-slate-500">
          Día ${current.cycleDay} del ciclo · Estimado: <strong class="text-slate-700">${nextDateText}</strong>
        </p>
      </div>
    </div>

    <div class="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
      <div class="bg-slate-50 rounded-xl p-2.5">
        <p class="text-[11px] text-slate-500">Ciclo promedio ${averages.isEstimated ? "(base)" : ""}</p>
        <p class="text-sm font-bold text-slate-800">${averages.cycleLength} días</p>
      </div>
      <div class="bg-slate-50 rounded-xl p-2.5">
        <p class="text-[11px] text-slate-500">Periodo promedio</p>
        <p class="text-sm font-bold text-slate-800">${averages.periodLength} días</p>
      </div>
    </div>
  `;
}

// ==========================================
// Render: Calendario mensual
// ==========================================

function renderCalendar() {
  const { viewYear, viewMonth, selectedDate, logsByDate, analysis } = state;

  const monthDate = new Date(viewYear, viewMonth, 1);
  el.monthLabel.textContent = monthDate.toLocaleDateString("es-MX", {
    month: "long",
    year: "numeric",
  });

  const firstWeekday = (monthDate.getDay() + 6) % 7; // 0 = Lunes, 6 = Domingo
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const prediction = analysis?.prediction || null;

  el.calendarGrid.innerHTML = "";

  // Espacios vacíos antes del día 1
  for (let i = 0; i < firstWeekday; i++) {
    const empty = document.createElement("div");
    empty.className = "h-10";
    el.calendarGrid.appendChild(empty);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = buildDateStr(viewYear, viewMonth, day);
    const log = logsByDate.get(dateStr);

    const isToday = dateStr === todayStr;
    const isSelected = dateStr === selectedDate;
    const isBleeding = log && BLEEDING_FLOWS.has(log.flow);
    const isSpotting = log && log.flow === "spotting";
    const hasMeta =
      log && ((log.symptoms && log.symptoms.length > 0) || Boolean(log.mood) || Boolean(log.note));

    const isPredictedPeriod =
      prediction &&
      !isBleeding &&
      dateStr >= prediction.nextPeriodStart &&
      dateStr <= prediction.nextPeriodEnd;

    const isFertile =
      prediction &&
      !isBleeding &&
      !isPredictedPeriod &&
      dateStr >= prediction.fertileStart &&
      dateStr <= prediction.fertileEnd;

    const isOvulation = prediction && dateStr === prediction.ovulationDate && !isBleeding;

    let styleClasses = "bg-slate-50/70 text-slate-700 hover:bg-rose-50";

    if (isBleeding) {
      styleClasses = "bg-rose-500 text-white font-semibold hover:bg-rose-600";
    } else if (isSpotting) {
      styleClasses = "bg-rose-100 text-rose-800 border border-rose-300";
    } else if (isPredictedPeriod) {
      styleClasses = "bg-rose-50 text-rose-700 border-2 border-dashed border-rose-300";
    } else if (isOvulation) {
      styleClasses = "bg-teal-500 text-white font-semibold";
    } else if (isFertile) {
      styleClasses = "bg-teal-100/80 text-teal-900 border border-teal-200";
    }

    const ringClasses = isSelected
      ? "ring-2 ring-slate-800 ring-offset-1"
      : isToday
        ? "ring-2 ring-rose-400"
        : "";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.date = dateStr;
    btn.className = `relative h-10 rounded-xl text-xs flex flex-col items-center justify-center transition active:scale-95 ${styleClasses} ${ringClasses}`;

    const label = document.createElement("span");
    label.textContent = String(day);
    btn.appendChild(label);

    if (hasMeta) {
      const dot = document.createElement("span");
      dot.className = `w-1.5 h-1.5 rounded-full mt-0.5 ${isBleeding || isOvulation ? "bg-amber-200" : "bg-amber-400"}`;
      btn.appendChild(dot);
    }

    btn.addEventListener("click", () => {
      state.selectedDate = dateStr;
      renderCalendar();
      loadSelectedDayIntoEditor();
    });

    el.calendarGrid.appendChild(btn);
  }
}

// ==========================================
// Render: Editor del día seleccionado
// ==========================================

function loadSelectedDayIntoEditor() {
  const log = state.logsByDate.get(state.selectedDate);

  el.editorDateLabel.textContent = formatLocalDate(state.selectedDate, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  state.draft = {
    flow: log?.flow || "none",
    symptoms: new Set(log?.symptoms || []),
    mood: log?.mood || null,
    note: log?.note || "",
  };

  el.inputNote.value = state.draft.note;
  el.btnDeleteLog.classList.toggle("hidden", !log);

  renderEditorControls();
}

function renderEditorControls() {
  // Flujo (selección única)
  el.flowOptions.innerHTML = "";
  for (const opt of FLOW_OPTIONS) {
    const active = state.draft.flow === opt.id;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = opt.label;
    btn.className = active
      ? "py-2 px-1 rounded-xl text-[11px] font-semibold bg-rose-600 text-white shadow-xs transition"
      : "py-2 px-1 rounded-xl text-[11px] font-medium bg-slate-50 text-slate-600 border border-slate-200 hover:bg-rose-50 transition";

    btn.addEventListener("click", () => {
      state.draft.flow = opt.id;
      renderEditorControls();
    });
    el.flowOptions.appendChild(btn);
  }

  // Síntomas (selección múltiple)
  el.symptomOptions.innerHTML = "";
  for (const opt of SYMPTOM_OPTIONS) {
    const active = state.draft.symptoms.has(opt.id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = opt.label;
    btn.className = active
      ? "px-3 py-1.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-700 border border-rose-300 transition"
      : "px-3 py-1.5 rounded-full text-xs font-medium bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100 transition";

    btn.addEventListener("click", () => {
      if (state.draft.symptoms.has(opt.id)) {
        state.draft.symptoms.delete(opt.id);
      } else {
        state.draft.symptoms.add(opt.id);
      }
      renderEditorControls();
    });
    el.symptomOptions.appendChild(btn);
  }

  // Estado de ánimo (selección única, clic de nuevo para desmarcar)
  el.moodOptions.innerHTML = "";
  for (const opt of MOOD_OPTIONS) {
    const active = state.draft.mood === opt.id;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = opt.label;
    btn.className = active
      ? "px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-800 text-white transition"
      : "px-3 py-1.5 rounded-full text-xs font-medium bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100 transition";

    btn.addEventListener("click", () => {
      state.draft.mood = active ? null : opt.id;
      renderEditorControls();
    });
    el.moodOptions.appendChild(btn);
  }
}

// ==========================================
// Eventos de formularios, navegación y respaldo
// ==========================================

function bindEvents() {
  el.btnPrevMonth.addEventListener("click", () => {
    state.viewMonth -= 1;
    if (state.viewMonth < 0) {
      state.viewMonth = 11;
      state.viewYear -= 1;
    }
    renderCalendar();
  });

  el.btnNextMonth.addEventListener("click", () => {
    state.viewMonth += 1;
    if (state.viewMonth > 11) {
      state.viewMonth = 0;
      state.viewYear += 1;
    }
    renderCalendar();
  });

  el.btnGoToday.addEventListener("click", () => {
    state.viewYear = todayYear;
    state.viewMonth = todayMonth - 1;
    state.selectedDate = todayStr;
    renderCalendar();
    loadSelectedDayIntoEditor();
  });

  el.dayForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const note = el.inputNote.value.trim();
    const isEmpty =
      state.draft.flow === "none" &&
      state.draft.symptoms.size === 0 &&
      !state.draft.mood &&
      !note;

    if (isEmpty) {
      await deleteDailyLog(state.selectedDate);
      showToast("Registro vacío eliminado");
    } else {
      const existing = state.logsByDate.get(state.selectedDate);
      await saveDailyLog({
        date: state.selectedDate,
        flow: state.draft.flow,
        symptoms: [...state.draft.symptoms],
        mood: state.draft.mood,
        note,
        extra: existing?.extra || {},
      });
      showToast("Día guardado");
    }

    await refreshData();
  });

  el.btnDeleteLog.addEventListener("click", async () => {
    await deleteDailyLog(state.selectedDate);
    showToast("Registro eliminado");
    await refreshData();
  });

  // Modal de ajustes
  el.btnOpenSettings.addEventListener("click", () => {
    el.setCycle.value = state.settings.defaultCycleLength;
    el.setPeriod.value = state.settings.defaultPeriodLength;
    el.setLuteal.value = state.settings.lutealPhaseLength;
    el.settingsModal.classList.remove("hidden");
  });

  el.btnCloseSettings.addEventListener("click", () => {
    el.settingsModal.classList.add("hidden");
  });

  el.settingsModal.addEventListener("click", (event) => {
    if (event.target === el.settingsModal) {
      el.settingsModal.classList.add("hidden");
    }
  });

  el.settingsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await saveSettings({
      defaultCycleLength: Number(el.setCycle.value),
      defaultPeriodLength: Number(el.setPeriod.value),
      lutealPhaseLength: Number(el.setLuteal.value),
    });
    el.settingsModal.classList.add("hidden");
    showToast("Ajustes guardados");
    await refreshData();
  });

  // Exportar JSON
  el.btnExportJson.addEventListener("click", async () => {
    const backup = await exportBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `mi-ciclo-respaldo-${todayStr}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast("Respaldo descargado");
  });

  // Importar JSON
  el.inputImportJson.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const confirmed = window.confirm(
        "Importar este respaldo reemplazará los registros actuales en este dispositivo. ¿Continuar?"
      );
      if (!confirmed) return;

      const { importedCount } = await importBackup(parsed, { mode: "replace" });
      el.settingsModal.classList.add("hidden");
      showToast(`Se importaron ${importedCount} registros`);
      await refreshData();
    } catch (error) {
      alert(`No se pudo importar el archivo: ${error.message}`);
    } finally {
      event.target.value = "";
    }
  });
}

// ==========================================
// Inicialización
// ==========================================

async function init() {
  el.headerToday.textContent = formatLocalDate(todayStr, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  bindEvents();
  await refreshData();
}

init();
