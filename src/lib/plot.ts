import type { MetricConfig, Pt } from "../types";
import { DEFAULT_METRIC, UNIT_FACTORS_FROM_PX } from "../types";
import { analyze, compile, derivativeExpr, type FnAnalysis, type Scope } from "./algebra";

export interface Viewport {
  cx: number;
  cy: number;
  scale: number;
}

export const DEFAULT_VIEW: Viewport = { cx: 0, cy: 0, scale: 0.05 };

export function toCanvas(p: Pt, v: Viewport, w: number, h: number): Pt {
  return {
    x: w / 2 + (p.x - v.cx) / v.scale,
    y: h / 2 - (p.y - v.cy) / v.scale,
  };
}

export function toWorld(p: Pt, v: Viewport, w: number, h: number): Pt {
  return {
    x: v.cx + (p.x - w / 2) * v.scale,
    y: v.cy - (p.y - h / 2) * v.scale,
  };
}

export function niceStep(scale: number): number {
  const target = 70 * scale;
  const pow = Math.pow(10, Math.floor(Math.log10(target)));
  const norm = target / pow;
  const mult = norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10;
  return mult * pow;
}

export function evalExpr(
  expr: string,
  x: number,
  opts: { deg?: boolean; allowParams?: boolean; scope?: Scope } = {}
): number {
  const compiled = compile(expr, {
    deg: opts.deg,
    allowParams: opts.allowParams ?? false,
  });
  return compiled.fn(x, opts.scope);
}

export function evaluateWithMeta(
  expr: string,
  opts: { x?: number; deg?: boolean; scope?: Scope } = {}
): { value: number; derivative: string | null; analysis: FnAnalysis | null } {
  const compiled = compile(expr, { deg: opts.deg, allowParams: true });
  const value = compiled.fn(opts.x ?? 0, opts.scope);
  let derivative: string | null = null;
  try {
    derivative = derivativeExpr(expr);
  } catch {
    derivative = null;
  }
  let analysis: FnAnalysis | null = null;
  try {
    analysis = analyze(compiled.fn, opts.scope, -10, 10, 600);
  } catch {
    analysis = null;
  }
  return { value, derivative, analysis };
}

export function fmt(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 1e6 || (Math.abs(n) < 1e-4 && n !== 0)) return n.toExponential(1);
  return parseFloat(n.toFixed(digits)).toString();
}

/** Переводить довжину зі світових координат у вибрану метричну одиницю */
export function toMetricLength(
  worldLen: number,
  metric: MetricConfig = DEFAULT_METRIC
): number {
  const pxValue = worldLen * metric.pixelsPerUnit;
  return pxValue * UNIT_FACTORS_FROM_PX[metric.unit];
}

/** Переводить площу зі світових координат у квадратні одиниці вибраної метрики */
export function toMetricArea(
  worldArea: number,
  metric: MetricConfig = DEFAULT_METRIC
): number {
  const k = metric.pixelsPerUnit * UNIT_FACTORS_FROM_PX[metric.unit];
  return worldArea * k * k;
}

export function jitter(n: number, amp: number): number {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return (s - Math.floor(s) - 0.5) * amp;
}