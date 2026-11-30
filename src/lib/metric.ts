import { DEFAULT_METRIC, UNIT_FACTORS_FROM_PX, type LengthUnit, type MetricConfig } from "../types";

/**
 * Метрика креслення. Світові координати лишаються математичними (вісь Ox, графіки функцій),
 * а довжини, площі й підписи сторін переводяться в реальні одиниці.
 *
 * Для людини масштаб — це «скільки одиниць у одній одиниці сітки» (unitsPerCell):
 * якщо 1 клітинка = 5 м, то відрізок завдовжки 3 клітинки має 15 м.
 */

export const LENGTH_UNITS: LengthUnit[] = ["mm", "cm", "m", "km", "in", "ft", "px"];

export const isLengthUnit = (v: unknown): v is LengthUnit =>
  typeof v === "string" && (LENGTH_UNITS as string[]).includes(v);

const MIN_CELL = 1e-9;
const MAX_CELL = 1e12;

/** Множник: світова довжина → довжина у вибраних одиницях */
export function unitsPerCell(m: MetricConfig): number {
  return m.pixelsPerUnit * UNIT_FACTORS_FROM_PX[m.unit];
}

/** Метрика з людського опису «1 одиниця сітки = perCell одиниць» */
export function metricFromScale(unit: LengthUnit, perCell: number): MetricConfig {
  const safe = Math.min(MAX_CELL, Math.max(MIN_CELL, perCell));
  return { unit, pixelsPerUnit: safe / UNIT_FACTORS_FROM_PX[unit] };
}

/** Зміна одиниці зберігає масштаб клітинки: «1 од. = 5 см» стає «1 од. = 5 м» */
export function withUnit(m: MetricConfig, unit: LengthUnit): MetricConfig {
  return metricFromScale(unit, unitsPerCell(m));
}

/** Калібрування: відрізок завдовжки worldLen на кресленні насправді дорівнює realLen */
export function calibrate(m: MetricConfig, worldLen: number, realLen: number): MetricConfig | null {
  if (!(worldLen > 1e-9) || !(realLen > 0) || !Number.isFinite(realLen)) return null;
  return metricFromScale(m.unit, realLen / worldLen);
}

export const sameMetric = (a: MetricConfig, b: MetricConfig) =>
  a.unit === b.unit && Math.abs(a.pixelsPerUnit - b.pixelsPerUnit) < 1e-9 * Math.max(1, a.pixelsPerUnit);

export const isDefaultMetric = (m: MetricConfig) => sameMetric(m, DEFAULT_METRIC);

/** Перевіряє метрику зі сховища, файлу чи посилання; погане значення замінюється типовим */
export function parseMetric(raw: unknown): MetricConfig {
  if (typeof raw !== "object" || raw === null) return DEFAULT_METRIC;
  const r = raw as Record<string, unknown>;
  if (!isLengthUnit(r.unit)) return DEFAULT_METRIC;
  if (typeof r.pixelsPerUnit !== "number" || !Number.isFinite(r.pixelsPerUnit) || r.pixelsPerUnit <= 0) {
    return DEFAULT_METRIC;
  }
  const perCell = r.pixelsPerUnit * UNIT_FACTORS_FROM_PX[r.unit];
  if (perCell < MIN_CELL || perCell > MAX_CELL) return DEFAULT_METRIC;
  return { unit: r.unit, pixelsPerUnit: r.pixelsPerUnit };
}

const LENGTH_VARS = new Set(["x1", "y1", "x2", "y2", "d", "r", "a", "b", "c", "p", "h", "d1", "d2"]);
const AREA_VARS = new Set(["S"]);

/** Змінні фігури (з varsOf) у реальних одиницях: довжини ×k, площа ×k², кути й кількість сторін без змін */
export function scaleVars(vars: Record<string, number>, m: MetricConfig): Record<string, number> {
  const k = unitsPerCell(m);
  const out: Record<string, number> = {};
  for (const [name, v] of Object.entries(vars)) {
    const scaled = LENGTH_VARS.has(name) ? v * k : AREA_VARS.has(name) ? v * k * k : v;
    out[name] = Number(scaled.toFixed(4));
  }
  return out;
}
