import type { MetricConfig, Pt, SceneObject } from "../types";
import { DEFAULT_METRIC, UNIT_LABELS } from "../types";
import { compile, type FnAnalysis } from "./algebra";
import { fmt, toMetricArea, toMetricLength } from "./plot";

export const EPS = 1e-9;
const ANG_TOL = (0.1 * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/* ───────────── вектори ───────────── */

export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
export const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
export const len = (a: Pt) => Math.hypot(a.x, a.y);
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const midpoint = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function unit(a: Pt): Pt | null {
  const l = len(a);
  return l < EPS ? null : { x: a.x / l, y: a.y / l };
}

/** Вектор, повернутий на 90° проти годинникової стрілки */
export const perp = (a: Pt): Pt => ({ x: -a.y, y: a.x });

/* ───────────── метрика ───────────── */

export function formatLength(
  worldLen: number,
  metric: MetricConfig = DEFAULT_METRIC,
  digits = 2
): string {
  return `${fmt(toMetricLength(worldLen, metric), digits)} ${UNIT_LABELS[metric.unit]}`;
}

export function formatArea(
  worldArea: number,
  metric: MetricConfig = DEFAULT_METRIC,
  digits = 2
): string {
  return `${fmt(toMetricArea(worldArea, metric), digits)} ${UNIT_LABELS[metric.unit]}²`;
}

/* ───────────── кольори ───────────── */

const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

const fromLinear = (v: number) => {
  const s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, s)) * 255);
};

function parseHex(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})/i.exec(hex.trim());
  if (!m) return [122, 111, 90];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function mixColors(colors: string[]): string {
  if (colors.length === 0) return "#7a6f5a";
  const sum = [0, 0, 0];
  for (const c of colors) {
    const rgb = parseHex(c);
    for (let i = 0; i < 3; i++) sum[i] += toLinear(rgb[i]);
  }
  return "#" + sum.map((v) => fromLinear(v / colors.length).toString(16).padStart(2, "0")).join("");
}

/* ───────────── сцена: фігури посилаються на точки ───────────── */

export function resolveScene(objects: SceneObject[]): SceneObject[] {
  const points = new Map<number, SceneObject>();
  for (const o of objects) if (o.kind === "point") points.set(o.id, o);

  return objects.map((o) => {
    if (!o.refs) return o;
    const parents: SceneObject[] = [];
    for (const id of o.refs) {
      const p = points.get(id);
      if (!p) return o;
      parents.push(p);
    }
    const vcolors = parents.map((p) => p.color);
    return {
      ...o,
      points: parents.map((p) => p.points[0]),
      color: mixColors(vcolors),
      vcolors,
      vlabels: parents.map((p) => p.label ?? ""),
    };
  });
}

/* ───────────── метрики многокутника ───────────── */

export const signedArea2 = (pts: Pt[]) =>
  pts.reduce((s, p, i) => {
    const q = pts[(i + 1) % pts.length];
    return s + (p.x * q.y - q.x * p.y);
  }, 0);

export const polygonArea = (pts: Pt[]) => Math.abs(signedArea2(pts)) / 2;

export const sideLengths = (pts: Pt[]) => pts.map((p, i) => dist(p, pts[(i + 1) % pts.length]));

export const perimeter = (pts: Pt[]) => sideLengths(pts).reduce((a, b) => a + b, 0);

function interiorAngle(prev: Pt, v: Pt, next: Pt, sgn: number): number {
  const a = sub(v, prev);
  const b = sub(next, v);
  const turn = Math.atan2(cross(a, b), dot(a, b)) * sgn;
  return Math.PI - turn;
}

export function interiorAngles(pts: Pt[], sgn: number): number[] {
  const n = pts.length;
  return pts.map((p, i) => interiorAngle(pts[(i - 1 + n) % n], p, pts[(i + 1) % n], sgn));
}

const eqLen = (a: number, b: number) => Math.abs(a - b) <= Math.max(EPS, 2e-3 * Math.max(a, b));
const eqAng = (a: number, b: number) => Math.abs(a - b) <= ANG_TOL;

function equalGroups(values: number[], eq: (a: number, b: number) => boolean): number[] {
  const groups: number[][] = [];
  values.forEach((v, i) => {
    const g = groups.find((gr) => eq(values[gr[0]], v));
    if (g) g.push(i);
    else groups.push([i]);
  });
  const ids = new Array<number>(values.length).fill(-1);
  let rank = 0;
  for (const g of groups) {
    if (g.length < 2) continue;
    for (const i of g) ids[i] = rank;
    rank++;
  }
  return ids;
}

function orient(a: Pt, b: Pt, c: Pt) {
  return Math.sign(cross(sub(b, a), sub(c, a)));
}

function segmentsCross(p1: Pt, p2: Pt, p3: Pt, p4: Pt) {
  return (
    orient(p1, p2, p3) * orient(p1, p2, p4) < 0 &&
    orient(p3, p4, p1) * orient(p3, p4, p2) < 0
  );
}

export function isSimple(pts: Pt[]): boolean {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return false;
    }
  }
  return true;
}

/* ───────────── позначки на полотні: кути й рівні сторони ───────────── */

export interface AngleMark {
  v: Pt;
  a: Pt;
  b: Pt;
  rad: number;
  right: boolean;
  arcs: number;
}

export interface TickMark {
  a: Pt;
  b: Pt;
  n: number;
}

export interface Annotations {
  angles: AngleMark[];
  ticks: TickMark[];
}

export function annotatePolygon(pts: Pt[]): Annotations {
  const n = pts.length;
  const empty: Annotations = { angles: [], ticks: [] };
  if (n < 3) return empty;
  const a2 = signedArea2(pts);
  if (Math.abs(a2) < EPS) return empty;
  const sgn = a2 > 0 ? 1 : -1;

  const lens = sideLengths(pts);
  const sideGroup = equalGroups(lens, eqLen);
  const ticks: TickMark[] = [];
  pts.forEach((p, i) => {
    if (sideGroup[i] >= 0) {
      ticks.push({ a: p, b: pts[(i + 1) % n], n: Math.min(3, sideGroup[i] + 1) });
    }
  });

  const rads = interiorAngles(pts, sgn);
  const isRight = rads.map((r) => eqAng(r, Math.PI / 2));
  const angGroup = equalGroups(
    rads.map((r, i) => (isRight[i] ? NaN : r)),
    eqAng
  );
  const angles: AngleMark[] = pts.map((p, i) => ({
    v: p,
    a: pts[(i - 1 + n) % n],
    b: pts[(i + 1) % n],
    rad: rads[i],
    right: isRight[i],
    arcs: angGroup[i] >= 0 ? Math.min(4, angGroup[i] + 2) : 1,
  }));

  return { angles, ticks };
}

function angleBetween(v: Pt, a: Pt, b: Pt): AngleMark | null {
  const u = unit(sub(a, v));
  const w = unit(sub(b, v));
  if (!u || !w) return null;
  const rad = Math.acos(Math.min(1, Math.max(-1, dot(u, w))));
  if (rad < 1e-3 || Math.PI - rad < 1e-3) return null;
  return { v, a, b, rad, right: eqAng(rad, Math.PI / 2), arcs: 1 };
}

export function computeAnnotations(scene: SceneObject[]): Map<number, Annotations> {
  const out = new Map<number, Annotations>();

  for (const o of scene) {
    if (o.kind === "polygon" && o.points.length >= 3) out.set(o.id, annotatePolygon(o.points));
  }

  const covered = new Set<string>();
  const angleKey = (v: number, a: number, b: number) =>
    `${v}|${Math.min(a, b)}|${Math.max(a, b)}`;
  for (const o of scene) {
    if (o.kind !== "polygon" || !o.refs) continue;
    const n = o.refs.length;
    o.refs.forEach((v, i) =>
      covered.add(angleKey(v, o.refs![(i - 1 + n) % n], o.refs![(i + 1) % n]))
    );
  }

  const byPoint = new Map<number, SceneObject[]>();
  for (const o of scene) {
    if (o.kind !== "segment" || !o.refs || o.refs.length !== 2) continue;
    for (const r of o.refs) {
      const list = byPoint.get(r) ?? [];
      list.push(o);
      byPoint.set(r, list);
    }
  }
  for (const [pid, segs] of byPoint) {
    if (segs.length !== 2) continue;
    const [s1, s2] = segs;
    const i1 = s1.refs!.indexOf(pid);
    const i2 = s2.refs!.indexOf(pid);
    if (covered.has(angleKey(pid, s1.refs![1 - i1], s2.refs![1 - i2]))) continue;
    const mark = angleBetween(s1.points[i1], s1.points[1 - i1], s2.points[1 - i2]);
    if (!mark) continue;
    const owner = s1.id > s2.id ? s1 : s2;
    const cur = out.get(owner.id) ?? { angles: [], ticks: [] };
    cur.angles.push(mark);
    out.set(owner.id, cur);
  }

  return out;
}

/* ───────────── класифікація й опис ───────────── */

const N_NAMES: Record<number, string> = {
  5: "п'ятикутник",
  6: "шестикутник",
  7: "семикутник",
  8: "восьмикутник",
  9: "дев'ятикутник",
  10: "десятикутник",
  11: "одинадцятикутник",
  12: "дванадцятикутник",
};
const nName = (n: number) => N_NAMES[n] ?? `${n}-кутник`;

export interface Classification {
  title: string;
  noun: string;
  tags: string[];
}

export function classifyPolygon(pts: Pt[]): Classification {
  const n = pts.length;
  const res = (title: string, noun: string, tags: string[] = []): Classification => ({
    title,
    noun,
    tags: ["polygon", ...tags],
  });
  if (n < 3) return res("Ламана", "ламана");
  if (!isSimple(pts)) return res("Самоперетинний многокутник", "многокутник", ["self-intersecting"]);
  const a2 = signedArea2(pts);
  if (Math.abs(a2) < EPS) return res("Вироджений многокутник", "многокутник", ["degenerate"]);

  const sgn = a2 > 0 ? 1 : -1;
  const lens = sideLengths(pts);
  const rads = interiorAngles(pts, sgn);
  const convex = rads.every((r) => r <= Math.PI + ANG_TOL);
  const equalSides = lens.every((l) => eqLen(l, lens[0]));
  const equalAngles = rads.every((r) => eqAng(r, rads[0]));
  const hasRight = rads.some((r) => eqAng(r, Math.PI / 2));

  if (n === 3) {
    const [a, b, c] = lens;
    const pairs =
      (eqLen(a, b) ? 1 : 0) + (eqLen(b, c) ? 1 : 0) + (eqLen(a, c) ? 1 : 0);
    const obtuse = rads.some((r) => r > Math.PI / 2 + ANG_TOL);
    const tags = ["triangle"];
    if (hasRight) tags.push("right-triangle");
    if (pairs >= 1) tags.push("isosceles");
    if (pairs === 3) return res("Рівносторонній трикутник", "трикутник", [...tags, "equilateral"]);
    const byAngle = hasRight ? "прямокутний" : obtuse ? "тупокутний" : "гострокутний";
    if (pairs >= 1) return res(`Рівнобедрений ${byAngle} трикутник`, "трикутник", tags);
    if (hasRight) return res("Прямокутний трикутник", "трикутник", tags);
    return res(`Різносторонній ${byAngle} трикутник`, "трикутник", tags);
  }

  if (n === 4) {
    if (!convex) return res("Неопуклий чотирикутник", "чотирикутник", ["quad", "concave"]);
    const side = (i: number) => sub(pts[(i + 1) % 4], pts[i]);
    const parallel = (i: number, j: number) =>
      Math.abs(cross(side(i), side(j))) <= 2e-3 * len(side(i)) * len(side(j));
    const p02 = parallel(0, 2);
    const p13 = parallel(1, 3);
    const allRight = rads.every((r) => eqAng(r, Math.PI / 2));

    if (allRight && equalSides) {
      return res("Квадрат", "квадрат", ["quad", "parallelogram", "rhombus", "rectangle", "square"]);
    }
    if (allRight) {
      return res("Прямокутник", "прямокутник", ["quad", "parallelogram", "rectangle"]);
    }
    if (equalSides) {
      return res("Ромб", "ромб", ["quad", "parallelogram", "rhombus"]);
    }
    if (p02 && p13) {
      return res("Паралелограм", "паралелограм", ["quad", "parallelogram"]);
    }
    if (p02 || p13) {
      const legs = p02 ? [1, 3] : [0, 2];
      if (hasRight) {
        return res("Прямокутна трапеція", "трапеція", ["quad", "trapezoid", "right-trapezoid"]);
      }
      if (eqLen(lens[legs[0]], lens[legs[1]])) {
        return res("Рівнобічна трапеція", "трапеція", ["quad", "trapezoid", "isosceles-trapezoid"]);
      }
      return res("Трапеція", "трапеція", ["quad", "trapezoid"]);
    }
    const kite =
      (eqLen(lens[0], lens[1]) && eqLen(lens[2], lens[3])) ||
      (eqLen(lens[1], lens[2]) && eqLen(lens[3], lens[0]));
    if (kite) return res("Дельтоїд", "дельтоїд", ["quad", "kite"]);
    return res("Опуклий чотирикутник", "чотирикутник", ["quad"]);
  }

  if (convex && equalSides && equalAngles) {
    return res(`Правильний ${nName(n)}`, nName(n), ["regular"]);
  }
  return res(`${convex ? "Опуклий" : "Неопуклий"} ${nName(n)}`, nName(n), [
    convex ? "convex" : "concave",
  ]);
}

export function tagsOf(o: SceneObject): string[] {
  if (o.kind === "polygon") return classifyPolygon(o.points).tags;
  return [o.kind];
}

export function varsOf(o: SceneObject): Record<string, number> {
  const v: Record<string, number> = {};
  if (o.kind === "segment" || o.kind === "line" || o.kind === "ray") {
    const [p, q] = o.points;
    Object.assign(v, { x1: p.x, y1: p.y, x2: q.x, y2: q.y, d: dist(p, q) });
  } else if (o.kind === "circle") {
    v.r = dist(o.points[0], o.points[1]);
  } else if (o.kind === "ellipse") {
    const [c, aPt, bPt] = o.points;
    v.a = dist(c, aPt);
    v.b = dist(c, bPt);
    v.S = Math.PI * v.a * v.b;
  } else if (o.kind === "polygon" && isSimple(o.points) && Math.abs(signedArea2(o.points)) >= EPS) {
    const pts = o.points;
    const n = pts.length;
    const sgn = signedArea2(pts) > 0 ? 1 : -1;
    const lens = sideLengths(pts);
    const rads = interiorAngles(pts, sgn).map(deg);
    const S = polygonArea(pts);
    v.S = S;
    if (n === 3) {
      Object.assign(v, {
        a: lens[1],
        b: lens[2],
        c: lens[0],
        A: rads[0],
        B: rads[1],
        C: rads[2],
        p: (lens[0] + lens[1] + lens[2]) / 2,
      });
      if (rads.some((r) => Math.abs(r - 90) < 0.1)) {
        const k = rads.findIndex((r) => Math.abs(r - 90) < 0.1);
        const legs = [lens[k], lens[(k + 2) % 3]];
        Object.assign(v, { a: legs[0], b: legs[1], c: lens[(k + 1) % 3] });
      }
    } else if (n === 4) {
      const side = (i: number) => sub(pts[(i + 1) % 4], pts[i]);
      const par = (i: number, j: number) =>
        Math.abs(cross(side(i), side(j))) <= 2e-3 * len(side(i)) * len(side(j));
      Object.assign(v, {
        a: lens[0],
        b: lens[1],
        d1: dist(pts[0], pts[2]),
        d2: dist(pts[1], pts[3]),
      });
      if (par(0, 2) && !par(1, 3)) {
        Object.assign(v, { a: lens[0], b: lens[2], h: (2 * S) / (lens[0] + lens[2]) });
      } else if (par(1, 3) && !par(0, 2)) {
        Object.assign(v, { a: lens[1], b: lens[3], h: (2 * S) / (lens[1] + lens[3]) });
      } else {
        v.h = S / lens[0];
      }
    } else {
      Object.assign(v, { n, a: lens[0] });
    }
  }
  const out: Record<string, number> = {};
  for (const [k, val] of Object.entries(v)) if (Number.isFinite(val)) out[k] = Number(val.toFixed(4));
  return out;
}

export interface Description {
  title: string;
  subtitle?: string;
  rows: { k: string; v: string }[];
}

const signed = (v: number) => `${v < 0 ? "−" : "+"} ${fmt(Math.abs(v), 2)}`;
const xy = (p: Pt) => `(${fmt(p.x, 2)}; ${fmt(p.y, 2)})`;

function lineEquation(p: Pt, q: Pt): string {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  if (Math.abs(dx) < EPS) return `x = ${fmt(p.x, 2)}`;
  const k = dy / dx;
  const b = p.y - k * p.x;
  if (Math.abs(k) < EPS) return `y = ${fmt(b, 2)}`;
  if (Math.abs(b) < EPS) return `y = ${fmt(k, 2)}x`;
  return `y = ${fmt(k, 2)}x ${signed(b)}`;
}

function squaredTerm(name: string, c: number): string {
  return Math.abs(c) < EPS
    ? `${name}²`
    : `(${name} ${c >= 0 ? "−" : "+"} ${fmt(Math.abs(c), 2)})²`;
}

function describePolygon(o: SceneObject, metric: MetricConfig): Description {
  const pts = o.points;
  const n = pts.length;
  const labels = o.vlabels ?? [];
  const nm = (i: number) => labels[i] || String(i + 1);
  const cls = classifyPolygon(pts);
  const subtitle = pts.map((_, i) => nm(i)).join("");

  const lens = sideLengths(pts);
  const rows: { k: string; v: string }[] = [
    {
      k: "Сторони",
      v: lens.map((l, i) => `${nm(i)}${nm((i + 1) % n)} = ${formatLength(l, metric, 2)}`).join("\n"),
    },
  ];

  if (isSimple(pts) && Math.abs(signedArea2(pts)) >= EPS) {
    const sgn = signedArea2(pts) > 0 ? 1 : -1;
    const rads = interiorAngles(pts, sgn);
    rows.push({
      k: "Кути",
      v: rads.map((r, i) => `∠${nm(i)} = ${fmt(deg(r), 1)}°`).join("\n"),
    });
    rows.push({ k: "Сума кутів", v: `${(n - 2) * 180}°` });

    const P = lens.reduce((a, b) => a + b, 0);
    const S = polygonArea(pts);
    rows.push({ k: "Периметр", v: formatLength(P, metric, 2) });
    rows.push({ k: "Площа", v: formatArea(S, metric, 2) });

    if (n === 3) {
      const [a, b, c] = lens;
      rows.push({ k: "Вписане коло r", v: formatLength(S / (P / 2), metric, 2) });
      rows.push({ k: "Описане коло R", v: formatLength((a * b * c) / (4 * S), metric, 2) });
    }
    if (n === 4) {
      rows.push({
        k: "Діагоналі",
        v: `${nm(0)}${nm(2)} = ${formatLength(dist(pts[0], pts[2]), metric, 2)}\n${nm(1)}${nm(3)} = ${formatLength(dist(pts[1], pts[3]), metric, 2)}`,
      });
    }
  } else {
    rows.push({ k: "Периметр", v: formatLength(lens.reduce((a, b) => a + b, 0), metric, 2) });
  }

  return { title: cls.title, subtitle, rows };
}

export function describeObject(
  o: SceneObject,
  analysis?: FnAnalysis | null,
  metric: MetricConfig = DEFAULT_METRIC
): Description {
  const labels = o.vlabels ?? [];
  switch (o.kind) {
    case "point": {
      const p = o.points[0];
      return {
        title: `Точка ${o.label ?? ""}`.trim(),
        rows: [
          { k: "Координати", v: xy(p) },
          { k: "Відстань до O", v: formatLength(len(p), metric, 2) },
        ],
      };
    }
    case "segment": {
      const [p, q] = o.points;
      const angle = ((deg(Math.atan2(q.y - p.y, q.x - p.x)) % 180) + 180) % 180;
      return {
        title: `Відрізок ${labels.join("")}`.trim(),
        rows: [
          { k: "Довжина", v: formatLength(dist(p, q), metric, 2) },
          { k: "Середина", v: xy(midpoint(p, q)) },
          { k: "Кут з віссю Ox", v: `${fmt(angle, 1)}°` },
          { k: "Рівняння прямої", v: lineEquation(p, q) },
        ],
      };
    }
    case "ray": {
      const [p, q] = o.points;
      const angle = ((deg(Math.atan2(q.y - p.y, q.x - p.x)) % 360) + 360) % 360;
      return {
        title: `Промінь ${labels.join("")}`.trim(),
        rows: [
          { k: "Початок", v: xy(p) },
          { k: "Напрям", v: `${fmt(angle, 1)}°` },
          { k: "Рівняння прямої", v: lineEquation(p, q) },
        ],
      };
    }
    case "line": {
      const [p, q] = o.points;
      const angle = ((deg(Math.atan2(q.y - p.y, q.x - p.x)) % 180) + 180) % 180;
      return {
        title: `Пряма ${labels.join("")}`.trim(),
        rows: [
          { k: "Кут з віссю Ox", v: `${fmt(angle, 1)}°` },
          { k: "Рівняння прямої", v: lineEquation(p, q) },
        ],
      };
    }
    case "circle": {
      const [c, rim] = o.points;
      const r = dist(c, rim);
      return {
        title: "Коло",
        subtitle: labels[0] ? `центр ${labels[0]}` : undefined,
        rows: [
          { k: "Центр", v: xy(c) },
          { k: "Радіус", v: formatLength(r, metric, 2) },
          { k: "Діаметр", v: formatLength(2 * r, metric, 2) },
          { k: "Довжина кола", v: formatLength(2 * Math.PI * r, metric, 2) },
          { k: "Площа", v: formatArea(Math.PI * r * r, metric, 2) },
          {
            k: "Рівняння",
            v: `${squaredTerm("x", c.x)} + ${squaredTerm("y", c.y)} = ${fmt(r * r, 2)}`,
          },
        ],
      };
    }
    case "ellipse": {
      const [c, aPt, bPt] = o.points;
      const a = dist(c, aPt);
      const b = dist(c, bPt);
      const h = Math.pow(a - b, 2) / Math.pow(a + b, 2);
      const approxPerim = Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
      return {
        title: "Еліпс",
        subtitle: labels[0] ? `центр ${labels[0]}` : undefined,
        rows: [
          { k: "Центр", v: xy(c) },
          { k: "Піввісь a", v: formatLength(a, metric, 2) },
          { k: "Піввісь b", v: formatLength(b, metric, 2) },
          { k: "Площа", v: formatArea(Math.PI * a * b, metric, 2) },
          { k: "Довжина (≈)", v: formatLength(approxPerim, metric, 2) },
        ],
      };
    }
    case "polygon":
      return describePolygon(o, metric);
    case "function": {
      const name = o.label ?? "f";
      const rows: { k: string; v: string }[] = [
        { k: "Вираз", v: `${name}(x) = ${o.expr ?? ""}` },
      ];
      const params = Object.entries(o.scope ?? {});
      if (params.length > 0) {
        rows.push({
          k: "Параметри",
          v: params.map(([k, val]) => `${k} = ${fmt(val, 2)}`).join("\n"),
        });
      }
      let y0: number | null = analysis?.y0 ?? null;
      if (y0 === null) {
        try {
          const v = compile(o.expr ?? "").fn(0, o.scope);
          if (Number.isFinite(v)) y0 = v;
        } catch {
          /* вираз не обчислюється в нулі */
        }
      }
      if (y0 !== null) rows.push({ k: `${name}(0)`, v: fmt(y0, 3) });
      if (analysis) {
        rows.push({
          k: "Нулі",
          v: analysis.roots.length
            ? analysis.roots.map((r) => `x = ${fmt(r, 3)}`).join("\n")
            : "немає в полі зору",
        });
        if (analysis.extrema.length) {
          rows.push({
            k: "Екстремуми",
            v: analysis.extrema
              .map((e) => `${e.kind === "max" ? "max" : "min"} (${fmt(e.x, 3)}; ${fmt(e.y, 3)})`)
              .join("\n"),
          });
        }
      }
      return { title: `Графік функції ${name}(x)`, rows };
    }
  }
}

/** Коротка назва для списку об'єктів */
export function shortName(o: SceneObject): string {
  const labels = (o.vlabels ?? []).join("");
  switch (o.kind) {
    case "point":
      return `${o.label ?? "P"}(${o.points[0].x.toFixed(1)}, ${o.points[0].y.toFixed(1)})`;
    case "segment":
      return labels ? `відрізок ${labels}` : "відрізок";
    case "ray":
      return labels ? `промінь ${labels}` : "промінь";
    case "line":
      return labels ? `пряма ${labels}` : "пряма";
    case "circle":
      return o.vlabels?.[0] ? `коло з центром ${o.vlabels[0]}` : "коло";
    case "ellipse":
      return o.vlabels?.[0] ? `еліпс (${o.vlabels[0]})` : "еліпс";
    case "polygon": {
      const noun = classifyPolygon(o.points).noun;
      return labels ? `${noun} ${labels}` : `${noun} · ${o.points.length} верш.`;
    }
    case "function":
      return `${o.label ?? "f"}(x) = ${o.expr}`;
  }
}

/** Числа виділеної фігури, з яких можна взяти значення завдання */
export function measuresOf(
  o: SceneObject,
  metric: MetricConfig = DEFAULT_METRIC
): { label: string; value: number }[] {
  const out: { label: string; value: number }[] = [];
  const labels = o.vlabels ?? [];
  const nm = (i: number) => labels[i] || String(i + 1);
  if (o.kind === "segment") {
    out.push({
      label: `Довжина ${labels.join("")}`.trim(),
      value: toMetricLength(dist(o.points[0], o.points[1]), metric),
    });
  } else if (o.kind === "circle") {
    const r = toMetricLength(dist(o.points[0], o.points[1]), metric);
    out.push(
      { label: "Радіус", value: r },
      { label: "Довжина кола", value: 2 * Math.PI * r },
      { label: "Площа", value: Math.PI * r * r }
    );
  } else if (o.kind === "ellipse") {
    const [c, aPt, bPt] = o.points;
    const a = toMetricLength(dist(c, aPt), metric);
    const b = toMetricLength(dist(c, bPt), metric);
    out.push({ label: "Піввісь a", value: a }, { label: "Піввісь b", value: b }, { label: "Площа", value: Math.PI * a * b });
  } else if (o.kind === "polygon" && isSimple(o.points) && Math.abs(signedArea2(o.points)) >= EPS) {
    const pts = o.points;
    const n = pts.length;
    out.push(
      { label: "Площа", value: toMetricArea(polygonArea(pts), metric) },
      { label: "Периметр", value: toMetricLength(perimeter(pts), metric) }
    );
    sideLengths(pts).forEach((l, i) =>
      out.push({ label: `${nm(i)}${nm((i + 1) % n)}`, value: toMetricLength(l, metric) })
    );
    const sgn = signedArea2(pts) > 0 ? 1 : -1;
    interiorAngles(pts, sgn).forEach((r, i) => out.push({ label: `∠${nm(i)}°`, value: deg(r) }));
  } else if (o.kind === "point") {
    out.push({ label: "x", value: o.points[0].x }, { label: "y", value: o.points[0].y });
  }
  return out.slice(0, 12).map((m) => ({ ...m, value: Number(m.value.toFixed(4)) }));
}