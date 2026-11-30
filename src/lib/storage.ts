import type { MetricConfig, ObjKind, SceneObject } from "../types";
import { parseMetric } from "./metric";
import type { Viewport } from "./plot";

/** Що показувати на полотні */
export interface Display {
  labels: boolean;
  angles: boolean;
  marks: boolean;
  lengths: boolean;
}

export const DEFAULT_DISPLAY: Display = { labels: true, angles: true, marks: true, lengths: false };

/** Усе, що потрібно, щоб відновити сцену. Похідне (кольори сторін, підписи вершин) не зберігаємо: його відновить resolveScene. */
export interface SavedScene {
  v: 1;
  objects: SceneObject[];
  nextId: number;
  labelCount: number;
  colorCount: number;
  fnCount: number;
  view: Viewport;
  constructKind: string;
  display: Display;
  /** одиниці й масштаб; у старих файлах немає, тоді береться типова метрика */
  metric?: MetricConfig;
}

const KEY = "gusine:scene:v1";
const KINDS: ObjKind[] = ["point", "segment", "line", "ray", "polygon", "circle", "ellipse", "function"];

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Перевіряє структуру й повертає чисту сцену або null, якщо дані пошкоджені */
export function parseScene(raw: unknown): SavedScene | null {
  if (!isObj(raw) || raw.v !== 1 || !Array.isArray(raw.objects)) return null;

  const objects: SceneObject[] = [];
  for (const item of raw.objects) {
    if (!isObj(item) || !isNum(item.id) || !KINDS.includes(item.kind as ObjKind)) continue;
    if (!Array.isArray(item.points)) continue;
    const points = item.points.filter((p): p is { x: number; y: number } => isObj(p) && isNum(p.x) && isNum(p.y));
    if (points.length !== item.points.length) continue;

    const obj: SceneObject = {
      id: item.id,
      kind: item.kind as ObjKind,
      points,
      color: typeof item.color === "string" ? item.color : "#7a6f5a",
      born: 0,
    };
    if (typeof item.label === "string") obj.label = item.label;
    if (typeof item.expr === "string") obj.expr = item.expr;
    if (item.hidden === true) obj.hidden = true;
    if (Array.isArray(item.refs) && item.refs.every(isNum)) obj.refs = item.refs as number[];
    if (isObj(item.scope)) {
      const scope: Record<string, number> = {};
      for (const [k, val] of Object.entries(item.scope)) if (isNum(val)) scope[k] = val;
      obj.scope = scope;
    }
    objects.push(obj);
  }

  // фігури, що посилаються на неіснуючі точки, відкидаємо
  const pointIds = new Set(objects.filter((o) => o.kind === "point").map((o) => o.id));
  const clean = objects.filter((o) => !o.refs || o.refs.every((r) => pointIds.has(r)));

  const maxId = clean.reduce((m, o) => Math.max(m, o.id), 0);
  const view = raw.view;
  const display = isObj(raw.display) ? raw.display : {};

  return {
    v: 1,
    objects: clean,
    nextId: Math.max(isNum(raw.nextId) ? raw.nextId : 1, maxId + 1),
    labelCount: isNum(raw.labelCount) ? raw.labelCount : 0,
    colorCount: isNum(raw.colorCount) ? raw.colorCount : 0,
    fnCount: isNum(raw.fnCount) ? raw.fnCount : 0,
    view:
      isObj(view) && isNum(view.cx) && isNum(view.cy) && isNum(view.scale) && view.scale > 0
        ? { cx: view.cx, cy: view.cy, scale: view.scale }
        : { cx: 0, cy: 0, scale: 0.05 },
    constructKind: typeof raw.constructKind === "string" ? raw.constructKind : "segment",
    display: {
      labels: display.labels !== false,
      angles: display.angles !== false,
      marks: display.marks !== false,
      lengths: display.lengths === true,
    },
    metric: parseMetric(raw.metric),
  };
}

export function loadScene(): SavedScene | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseScene(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveScene(s: SavedScene): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* сховище переповнене або заборонене: просто не зберігаємо */
  }
}

/** Завантажує сцену файлом .json */
export function exportScene(s: SavedScene): void {
  const blob = new Blob([JSON.stringify(s, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "gusine-drawing.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readSceneFile(file: File): Promise<SavedScene> {
  const parsed = parseScene(JSON.parse(await file.text()));
  if (!parsed) throw new Error("Файл не схожий на креслення Гусінуса");
  return parsed;
}

/** Зберігає поточне полотно картинкою на паперовому тлі (прозорі місця не лишаються чорними) */
export function exportPng(): void {
  const src = document.querySelector<HTMLCanvasElement>(".gusine-canvas");
  if (!src) return;
  const out = document.createElement("canvas");
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#efe6d3";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(src, 0, 0);
  out.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "gusine-drawing.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}
