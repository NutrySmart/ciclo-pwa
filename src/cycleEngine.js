import { DEFAULT_SETTINGS } from "./db.js";

const BLEEDING_FLOWS = new Set(["light", "medium", "heavy"]);
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MIN_VALID_CYCLE = 15;
const MAX_VALID_CYCLE = 60;
const RECENT_CYCLES_LIMIT = 6;

// ==========================================
// Utilidades de fechas (seguras ante zona horaria)
// ==========================================

export function getTodayString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseDateUTC(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function formatDateUTC(ms) {
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDays(dateStr, days) {
  return formatDateUTC(parseDateUTC(dateStr) + days * MS_PER_DAY);
}

export function diffDays(startStr, endStr) {
  return Math.round((parseDateUTC(endStr) - parseDateUTC(startStr)) / MS_PER_DAY);
}

// ==========================================
// Detección de periodos y ciclos
// ==========================================

/**
 * Agrupa días con flujo menstrual (light, medium, heavy) en periodos.
 * Tolera hasta 1 día de hueco intermedio (diferencia de hasta 2 días).
 */
export function extractPeriods(logs, maxGapDays = 2) {
  const bleedingDates = logs
    .filter((log) => log && BLEEDING_FLOWS.has(log.flow))
    .map((log) => log.date)
    .sort();

  if (bleedingDates.length === 0) return [];

  const periods = [];
  let currentDates = [bleedingDates[0]];

  for (let i = 1; i < bleedingDates.length; i++) {
    const prev = bleedingDates[i - 1];
    const curr = bleedingDates[i];

    if (diffDays(prev, curr) <= maxGapDays) {
      currentDates.push(curr);
    } else {
      periods.push(buildPeriodSummary(currentDates));
      currentDates = [curr];
    }
  }

  periods.push(buildPeriodSummary(currentDates));
  return periods;
}

function buildPeriodSummary(dates) {
  const startDate = dates[0];
  const endDate = dates[dates.length - 1];
  return {
    startDate,
    endDate,
    durationDays: diffDays(startDate, endDate) + 1,
    dates,
  };
}

/**
 * Motor principal: calcula promedios, estado actual y predicciones.
 */
export function analyzeCycle(logs = [], userSettings = {}, today = getTodayString()) {
  const settings = { ...DEFAULT_SETTINGS, ...userSettings };
  const periods = extractPeriods(logs);

  if (periods.length === 0) {
    return {
      hasData: false,
      today,
      periods: [],
      cycles: [],
      averages: {
        cycleLength: settings.defaultCycleLength,
        periodLength: settings.defaultPeriodLength,
        isEstimated: true,
      },
      prediction: null,
      current: null,
    };
  }

  // 1. Construir historial de ciclos completados (inicio a inicio)
  const cycles = [];
  for (let i = 0; i < periods.length - 1; i++) {
    const start = periods[i].startDate;
    const nextStart = periods[i + 1].startDate;
    cycles.push({
      startDate: start,
      endDate: addDays(nextStart, -1),
      length: diffDays(start, nextStart),
      periodDuration: periods[i].durationDays,
    });
  }

  // 2. Promedio de duración del ciclo (últimos 6 ciclos válidos)
  const validCycles = cycles
    .filter((c) => c.length >= MIN_VALID_CYCLE && c.length <= MAX_VALID_CYCLE)
    .slice(-RECENT_CYCLES_LIMIT);

  const avgCycleLength =
    validCycles.length > 0
      ? Math.round(validCycles.reduce((acc, c) => acc + c.length, 0) / validCycles.length)
      : settings.defaultCycleLength;

  // 3. Promedio de duración del sangrado
  const recentPeriods = periods
    .filter((p) => p.durationDays >= 1 && p.durationDays <= 15)
    .slice(-RECENT_CYCLES_LIMIT);

  const avgPeriodLength =
    recentPeriods.length > 0
      ? Math.round(recentPeriods.reduce((acc, p) => acc + p.durationDays, 0) / recentPeriods.length)
      : settings.defaultPeriodLength;

  // 4. Predicciones a partir del último periodo registrado
  const lastPeriod = periods[periods.length - 1];
  const nextPeriodStart = addDays(lastPeriod.startDate, avgCycleLength);
  const nextPeriodEnd = addDays(nextPeriodStart, avgPeriodLength - 1);

  const lutealDays = settings.lutealPhaseLength || 14;
  const ovulationDate = addDays(nextPeriodStart, -lutealDays);
  const fertileStart = addDays(ovulationDate, -5);
  const fertileEnd = addDays(ovulationDate, 1);

  // 5. Estado al día de hoy
  const currentCycleDay = diffDays(lastPeriod.startDate, today) + 1;
  const daysUntilNextPeriod = diffDays(today, nextPeriodStart);
  const isPeriodToday = today >= lastPeriod.startDate && today <= lastPeriod.endDate;
  const isFertileToday = today >= fertileStart && today <= fertileEnd;
  const isLate = !isPeriodToday && daysUntilNextPeriod < 0;

  let phase = "regular";
  if (isPeriodToday) phase = "period";
  else if (isLate) phase = "late";
  else if (isFertileToday) phase = "fertile";

  return {
    hasData: true,
    today,
    periods,
    cycles,
    averages: {
      cycleLength: avgCycleLength,
      periodLength: avgPeriodLength,
      isEstimated: validCycles.length === 0,
    },
    prediction: {
      nextPeriodStart,
      nextPeriodEnd,
      ovulationDate,
      fertileStart,
      fertileEnd,
    },
    current: {
      cycleDay: currentCycleDay,
      daysUntilNextPeriod,
      lateDays: isLate ? Math.abs(daysUntilNextPeriod) : 0,
      phase,
      lastPeriodStart: lastPeriod.startDate,
    },
  };
}
