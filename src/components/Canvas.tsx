import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  DEFAULT_METRIC,
  UNIT_LABELS,
  type MetricConfig,
  type Pt,
  type SceneObject,
} from "../types";
import { unitsPerCell } from "../lib/metric";
import { computeAnnotations, dist, formatLength, signedArea2 } from "../lib/geometry";
import { evalExpr, fmt, niceStep, toCanvas, toWorld, type Viewport } from "../lib/plot";
import { SHAPES_BY_ID } from "../lib/shapes";
import {
  buildSnapGeometry,
  computeAlignment,
  computeSnap,
  drawAlignmentGuides,
  drawAnnotations,
  type AlignmentGuide,
  type HitResult,
  type Snap,
  type SnapKind,
} from "./canvasHelpers";

export interface FnMark {
  x: number;
  y: number;
  kind: "root" | "min" | "max" | "y0";
}

export type ConstructKind = string;

export interface CanvasDisplayOptions {
  labels: boolean;
  lengths: boolean;
  angles: boolean;
  ticks?: boolean;
}

interface CanvasProps {
  objects: SceneObject[];
  draft: Pt[];
  mode: string;
  constructKind: string;
  selectedId: number | null;
  view: Viewport;
  metric?: MetricConfig;
  onViewChange: (v: Viewport) => void;
  onSelectObject: (id: number | null) => void;
  onAddDraftPoint: (p: Pt) => void;
  onFinishPolygon: () => void;
  onMoveObject: (id: number, dx: number, dy: number, pointIndex?: number) => void;
  display: CanvasDisplayOptions;
  fnMarks: FnMark[];
  /** у режимі завдання креслення можна оглядати, але не змінювати */
  readOnly?: boolean;
  /** дозвіл перетягувати об'єкти (спільний урок) */
  allowMove?: boolean;
  /** дозвіл додавати нові об'єкти (спільний урок) */
  allowCreate?: boolean;
}

const TAU = Math.PI * 2;
const PAPER = "#f7f5ef";
const INK = "#25211a";
const GHOST = "#2c6693";
const NORMAL = { alpha: 1, width: 2, scale: 1, underlay: false };

const T_CAMERA = 115;
const T_GRID = 180;
const T_IN = 220;
const T_FUNC = 340;
const T_OUT = 150;
const T_DRAFT = 140;
const T_SNAP = 130;

const HL_FLASH = 0.85;
const HL_SELECT = 0.42;
const HL_HOVER = 0.22;
const HL_TAU = 150;

const SNAP_VERTEX_PX = 12;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

function drawObject(
  ctx: CanvasRenderingContext2D,
  o: SceneObject,
  view: Viewport,
  w: number,
  h: number,
  progress: number,
  style: { alpha: number; width: number; scale: number; underlay: boolean },
  showLabel = false
) {
    if (o.hidden || style.alpha <= 0.01) return;

  if (o.kind === "function") {
    if (!o.expr) return;

    ctx.save();
    ctx.globalAlpha = style.alpha;
    ctx.strokeStyle = o.color;
    ctx.lineWidth = style.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const visibleWidth = w * clamp01(progress);
    const step = 2;
    let started = false;
    let lastY = 0;

    ctx.beginPath();

    for (let px = 0; px <= visibleWidth; px += step) {
      const worldX = toWorld({ x: px, y: h / 2 }, view, w, h).x;

      let worldY: number;

      try {
        worldY = evalExpr(o.expr, worldX, {
          allowParams: true,
          scope: o.scope,
        });
      } catch {
        started = false;
        continue;
      }

      if (!Number.isFinite(worldY)) {
        started = false;
        continue;
      }

      const screen = toCanvas({ x: worldX, y: worldY }, view, w, h);

      if (
        !Number.isFinite(screen.y) ||
        Math.abs(screen.y) > h * 5 ||
        (started && Math.abs(screen.y - lastY) > h * 1.5)
      ) {
        started = false;
        continue;
      }

      if (!started) {
        ctx.moveTo(screen.x, screen.y);
        started = true;
      } else {
        ctx.lineTo(screen.x, screen.y);
      }

      lastY = screen.y;
    }

    ctx.stroke();
    ctx.restore();
    return;
  }

  const pts = o.points;
  if (!pts.length) return;

  ctx.save();
  ctx.globalAlpha = style.alpha;
  ctx.strokeStyle = o.color;
  ctx.fillStyle = o.color;
  ctx.lineWidth = style.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const sp = pts.map((p) => toCanvas(p, view, w, h));

  if (o.kind === "point") {
    const p = sp[0];
    const r =
      (style.underlay ? style.width * 0.5 : 4.5) *
      style.scale *
      easeOutBack(clamp01(progress));
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1, r), 0, TAU);
    ctx.fill();
    if (showLabel && o.label && !style.underlay) {
      // Keep labels as clean typography with a subtle paper-colored outline.
      // No background badge: it keeps the original light geometry style.
      ctx.font = "600 13px 'STIX Two Text', Georgia, serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.lineWidth = 3;
      ctx.strokeStyle = PAPER;
      ctx.strokeText(o.label, p.x + 8, p.y - 6);
      ctx.fillStyle = INK;
      ctx.fillText(o.label, p.x + 8, p.y - 6);
    }
    ctx.restore();
    return;
  }

  if (o.kind === "segment" && sp.length >= 2) {
    const [a, b] = sp;
    const t = clamp01(progress);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    ctx.stroke();
  } else if (o.kind === "ray" && sp.length >= 2) {
    const [a, b] = sp;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    if (l > 0.5) {
      const far = Math.max(w, h) * 2.5;
      const t = clamp01(progress);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + (dx / l) * far * t, a.y + (dy / l) * far * t);
      ctx.stroke();
    }
  } else if (o.kind === "line" && sp.length >= 2) {
    const [a, b] = sp;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    if (l > 0.5) {
      const far = Math.max(w, h) * 2.5;
      ctx.beginPath();
      ctx.moveTo(a.x - (dx / l) * far, a.y - (dy / l) * far);
      ctx.lineTo(a.x + (dx / l) * far, a.y + (dy / l) * far);
      ctx.stroke();
    }
  } else if (o.kind === "circle" && pts.length >= 2) {
    const c = sp[0];
    const rPx = dist(pts[0], pts[1]) / view.scale;
    ctx.beginPath();
    ctx.arc(c.x, c.y, Math.max(1, rPx), 0, TAU * clamp01(progress));
    ctx.stroke();
  } else if (o.kind === "ellipse" && pts.length >= 3) {
    const c = sp[0];
    const rx = Math.max(1, dist(pts[0], pts[1]) / view.scale);
    const ry = Math.max(1, dist(pts[0], pts[2]) / view.scale);
    const rot = Math.atan2(sp[1].y - c.y, sp[1].x - c.x);
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, rx, ry, rot, 0, TAU * clamp01(progress));
    ctx.stroke();
  } else if (o.kind === "polygon" && sp.length >= 3) {
    ctx.beginPath();
    ctx.moveTo(sp[0].x, sp[0].y);
    for (let i = 1; i < sp.length; i++) ctx.lineTo(sp[i].x, sp[i].y);
    ctx.closePath();
    if (!style.underlay) {
      ctx.save();
      ctx.globalAlpha = style.alpha * 0.08;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
  }

  ctx.restore();
}

function drawPreview(
  ctx: CanvasRenderingContext2D,
  constructKind: string,
  draft: Pt[],
  cursorWorld: Pt,
  view: Viewport,
  w: number,
  h: number
) {
  const def = SHAPES_BY_ID[constructKind];
  if (!def || draft.length === 0) return;

  const previewPts = [...draft, cursorWorld];
  const built = def.build(previewPts);
  if (built) {
    drawObject(
      ctx,
      {
        id: -1,
        kind: built.kind,
        points: built.points,
        color: GHOST,
        born: 0,
      },
      view,
      w,
      h,
      1,
      { ...NORMAL, alpha: 0.65, width: 2, underlay: false }
    );
  }

  const sp = draft.map((p) => toCanvas(p, view, w, h));
  const curScreen = toCanvas(cursorWorld, view, w, h);

  ctx.save();
  ctx.strokeStyle = GHOST;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1.8;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.moveTo(sp[0].x, sp[0].y);
  for (let i = 1; i < sp.length; i++) ctx.lineTo(sp[i].x, sp[i].y);
  ctx.lineTo(curScreen.x, curScreen.y);
  ctx.stroke();
  ctx.restore();
}

function drawLengths(
  ctx: CanvasRenderingContext2D,
  o: SceneObject,
  view: Viewport,
  w: number,
  h: number,
  alpha: number,
  metric: MetricConfig
) {
  if ((o.kind !== "segment" && o.kind !== "polygon") || alpha <= 0.01) return;
  const pts = o.points;
  const n = pts.length;
  const screen = pts.map((p) => toCanvas(p, view, w, h));
  const closed = o.kind === "polygon" && n >= 3;
  const edges = closed ? n : n - 1;
  const sgn = closed && signedArea2(screen) > 0 ? 1 : -1;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = "12px 'STIX Two Text', Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < edges; i++) {
    const A = screen[i];
    const B = screen[(i + 1) % n];
    const l = Math.hypot(B.x - A.x, B.y - A.y);
    if (l < 36) continue;
    const tx = (B.x - A.x) / l;
    const ty = (B.y - A.y) / l;
    let nx: number;
    let ny: number;
    if (closed) {
      nx = sgn > 0 ? ty : -ty;
      ny = sgn > 0 ? -tx : tx;
    } else {
      nx = -ty;
      ny = tx;
      if (ny > 0) {
        nx = -nx;
        ny = -ny;
      }
    }
    const text = formatLength(dist(pts[i], pts[(i + 1) % n]), metric, 2);
    const x = (A.x + B.x) / 2 + nx * 12;
    const y = (A.y + B.y) / 2 + ny * 12;
    ctx.lineWidth = 3;
    ctx.strokeStyle = PAPER;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = INK;
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}

const MARK_COLOR: Record<FnMark["kind"], string> = {
  root: "#3f7d4e",
  min: "#2f5d9e",
  max: "#a03b3b",
  y0: "#c2882a",
};

function drawFnMarks(
  ctx: CanvasRenderingContext2D,
  marks: FnMark[],
  view: Viewport,
  w: number,
  h: number
) {
  if (marks.length === 0) return;
  ctx.save();
  ctx.font = "12px 'STIX Two Text', Georgia, serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const m of marks) {
    const c = toCanvas({ x: m.x, y: m.y }, view, w, h);
    if (c.x < -20 || c.x > w + 20 || c.y < -20 || c.y > h + 20) continue;
    const color = MARK_COLOR[m.kind];
    ctx.beginPath();
    ctx.arc(c.x, c.y, 5, 0, TAU);
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
    const text = `(${fmt(m.x, 2)}; ${fmt(m.y, 2)})`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = PAPER;
    ctx.strokeText(text, c.x + 9, c.y - 10);
    ctx.fillStyle = color;
    ctx.fillText(text, c.x + 9, c.y - 10);
  }
  ctx.restore();
}

function drawSnapMark(
  ctx: CanvasRenderingContext2D,
  s: Snap,
  view: Viewport,
  w: number,
  h: number,
  k: number
) {
  const c = toCanvas(s.world, view, w, h);
  const grow = 1 - easeOutCubic(k);
  const colors: Record<SnapKind, string> = {
    vertex: "#c25f2e",
    midpoint: "#2f7d70",
    center: "#a05a9c",
    intersection: "#2874bd",
    projection: "#b07b27",
    grid: "rgba(74, 66, 52, 0.7)",
    free: "rgba(74, 66, 52, 0.45)",
  };
  ctx.save();
  ctx.strokeStyle = colors[s.kind];
  ctx.fillStyle = colors[s.kind];
  ctx.lineWidth = 2;
  if (s.kind === "vertex" || s.kind === "intersection") {
    ctx.globalAlpha = 0.55 + 0.45 * (1 - grow);
    const r = (s.kind === "intersection" ? 7 : 9) + 5 * grow;
    ctx.beginPath();
    if (s.kind === "intersection") {
      ctx.moveTo(c.x - r, c.y - r);
      ctx.lineTo(c.x + r, c.y + r);
      ctx.moveTo(c.x + r, c.y - r);
      ctx.lineTo(c.x - r, c.y + r);
    } else {
      ctx.arc(c.x, c.y, r, 0, TAU);
    }
    ctx.stroke();
  } else if (s.kind === "midpoint" || s.kind === "center") {
    const r = (s.kind === "center" ? 6 : 5) + 2 * grow;
    ctx.beginPath();
    if (s.kind === "center") {
      ctx.arc(c.x, c.y, r, 0, TAU);
      ctx.moveTo(c.x - r - 3, c.y);
      ctx.lineTo(c.x + r + 3, c.y);
      ctx.moveTo(c.x, c.y - r - 3);
      ctx.lineTo(c.x, c.y + r + 3);
    } else {
      ctx.moveTo(c.x - r, c.y - r);
      ctx.lineTo(c.x + r, c.y + r);
      ctx.moveTo(c.x + r, c.y - r);
      ctx.lineTo(c.x - r, c.y + r);
    }
    ctx.stroke();
  } else if (s.kind === "projection") {
    const r = 5 + 3 * grow;
    ctx.beginPath();
    ctx.rect(c.x - r, c.y - r, r * 2, r * 2);
    ctx.stroke();
  } else if (s.kind === "grid") {
    const r = 5 + 4 * grow;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(c.x - r, c.y);
    ctx.lineTo(c.x + r, c.y);
    ctx.moveTo(c.x, c.y - r);
    ctx.lineTo(c.x, c.y + r);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(c.x, c.y, 2.5, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

interface GridFade {
  step: number;
  prev: number | null;
  t: number;
}

function gridLines(
  ctx: CanvasRenderingContext2D,
  view: Viewport,
  w: number,
  h: number,
  step: number,
  alpha: number
) {
  const tl = toWorld({ x: 0, y: h }, view, w, h);
  const br = toWorld({ x: w, y: 0 }, view, w, h);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(96, 120, 96, 0.13)";
  for (let gx = Math.ceil(tl.x / step) * step; gx <= br.x; gx += step) {
    const px = toCanvas({ x: gx, y: 0 }, view, w, h).x;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
  }
  for (let gy = Math.ceil(tl.y / step) * step; gy <= br.y; gy += step) {
    const py = toCanvas({ x: 0, y: gy }, view, w, h).y;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(w, py);
    ctx.stroke();
  }
  ctx.restore();
}

function gridLabels(
  ctx: CanvasRenderingContext2D,
  view: Viewport,
  w: number,
  h: number,
  step: number,
  alpha: number
) {
  const tl = toWorld({ x: 0, y: h }, view, w, h);
  const br = toWorld({ x: w, y: 0 }, view, w, h);
  const origin = toCanvas({ x: 0, y: 0 }, view, w, h);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "rgba(74, 66, 52, 0.55)";
  ctx.font = "12px 'STIX Two Text', Georgia, serif";
  ctx.textAlign = "center";
  for (let gx = Math.ceil(tl.x / step) * step; gx <= br.x; gx += step) {
    if (Math.abs(gx) < step / 2) continue;
    const px = toCanvas({ x: gx, y: 0 }, view, w, h).x;
    ctx.fillText(fmt(gx, 2), px, Math.min(Math.max(origin.y + 16, 12), h - 4));
  }
  ctx.textAlign = "right";
  for (let gy = Math.ceil(tl.y / step) * step; gy <= br.y; gy += step) {
    if (Math.abs(gy) < step / 2) continue;
    const py = toCanvas({ x: 0, y: gy }, view, w, h).y;
    ctx.fillText(fmt(gy, 2), Math.min(Math.max(origin.x - 6, 30), w - 4), py + 4);
  }
  ctx.restore();
}

/** Масштабна лінійка й підпис «1 од. = …»: координати лишаються математичними, а довжини реальними */
function drawScale(
  ctx: CanvasRenderingContext2D,
  h: number,
  step: number,
  scale: number,
  metric: MetricConfig
) {
  const k = unitsPerCell(metric);
  const unit = UNIT_LABELS[metric.unit];
  const px = step / scale;
  const x0 = 14;
  const y = h - 34;
  ctx.save();
  ctx.strokeStyle = "rgba(74, 66, 52, 0.72)";
  ctx.fillStyle = "rgba(74, 66, 52, 0.78)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x0, y - 4);
  ctx.lineTo(x0, y + 4);
  ctx.moveTo(x0, y);
  ctx.lineTo(x0 + px, y);
  ctx.moveTo(x0 + px, y - 4);
  ctx.lineTo(x0 + px, y + 4);
  ctx.stroke();
  ctx.font = "12px 'STIX Two Text', Georgia, serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(`${fmt(step * k, 3)} ${unit}`, x0, y - 8);
  ctx.fillStyle = "rgba(74, 66, 52, 0.55)";
  ctx.fillText(`1 од. = ${fmt(k, 4)} ${unit}`, x0, h - 12);
  ctx.restore();
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  view: Viewport,
  w: number,
  h: number,
  fade: GridFade,
  metric: MetricConfig
) {
  const levels =
    fade.prev !== null
      ? [
          { step: fade.prev, a: 1 - fade.t },
          { step: fade.step, a: fade.t },
        ]
      : [{ step: fade.step, a: 1 }];

  for (const l of levels) gridLines(ctx, view, w, h, l.step, l.a);

  const origin = toCanvas({ x: 0, y: 0 }, view, w, h);
  ctx.strokeStyle = "rgba(74, 66, 52, 0.65)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, origin.y);
  ctx.lineTo(w, origin.y);
  ctx.moveTo(origin.x, 0);
  ctx.lineTo(origin.x, h);
  ctx.stroke();

  for (const l of levels) gridLabels(ctx, view, w, h, l.step, l.a);
  drawScale(ctx, h, fade.step, view.scale, metric);
}

function pointToSegmentDistPx(mx: number, my: number, a: Pt, b: Pt): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  if (l2 < 1e-6) return Math.hypot(mx - a.x, my - a.y);
  const t = Math.max(0, Math.min(1, ((mx - a.x) * abx + (my - a.y) * aby) / l2));
  return Math.hypot(mx - (a.x + t * abx), my - (a.y + t * aby));
}

function hitTest(
  mx: number,
  my: number,
  objects: SceneObject[],
  view: Viewport,
  w: number,
  h: number
): HitResult | null {
  for (let i = objects.length - 1; i >= 0; i--) {
    const o = objects[i];
    if (o.hidden || o.kind === "function") continue;

    for (let pi = 0; pi < o.points.length; pi++) {
      const sp = toCanvas(o.points[pi], view, w, h);
      if (Math.hypot(sp.x - mx, sp.y - my) <= 10) {
        return { id: o.id, pointIndex: pi };
      }
    }

    if (o.kind === "segment" && o.points.length >= 2) {
      const a = toCanvas(o.points[0], view, w, h);
      const b = toCanvas(o.points[1], view, w, h);
      if (pointToSegmentDistPx(mx, my, a, b) <= 8) return { id: o.id };
    } else if (o.kind === "ray" && o.points.length >= 2) {
      const a = toCanvas(o.points[0], view, w, h);
      const b = toCanvas(o.points[1], view, w, h);
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const l = Math.hypot(vx, vy);
      if (l > 0.5) {
        const farB = { x: a.x + (vx / l) * Math.max(w, h) * 3, y: a.y + (vy / l) * Math.max(w, h) * 3 };
        if (pointToSegmentDistPx(mx, my, a, farB) <= 8) return { id: o.id };
      }
    } else if (o.kind === "line" && o.points.length >= 2) {
      const a = toCanvas(o.points[0], view, w, h);
      const b = toCanvas(o.points[1], view, w, h);
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const l = Math.hypot(vx, vy);
      if (l > 0.5) {
        const far = Math.max(w, h) * 3;
        const p1 = { x: a.x - (vx / l) * far, y: a.y - (vy / l) * far };
        const p2 = { x: a.x + (vx / l) * far, y: a.y + (vy / l) * far };
        if (pointToSegmentDistPx(mx, my, p1, p2) <= 8) return { id: o.id };
      }
    } else if (o.kind === "circle" && o.points.length >= 2) {
      const c = toCanvas(o.points[0], view, w, h);
      const rPx = dist(o.points[0], o.points[1]) / view.scale;
      if (Math.abs(Math.hypot(mx - c.x, my - c.y) - rPx) <= 8) return { id: o.id };
    } else if (o.kind === "ellipse" && o.points.length >= 3) {
      const c = toCanvas(o.points[0], view, w, h);
      const p1 = toCanvas(o.points[1], view, w, h);
      const rx = Math.max(1, dist(o.points[0], o.points[1]) / view.scale);
      const ry = Math.max(1, dist(o.points[0], o.points[2]) / view.scale);
      const rot = Math.atan2(p1.y - c.y, p1.x - c.x);
      const cos = Math.cos(-rot);
      const sin = Math.sin(-rot);
      const dx = mx - c.x;
      const dy = my - c.y;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const norm = Math.sqrt((lx * lx) / (rx * rx) + (ly * ly) / (ry * ry));
      if (Math.abs(norm - 1) * Math.min(rx, ry) <= 8) return { id: o.id };
    } else if (o.kind === "polygon" && o.points.length >= 3) {
      const sp = o.points.map((p) => toCanvas(p, view, w, h));
      for (let k = 0; k < sp.length; k++) {
        if (pointToSegmentDistPx(mx, my, sp[k], sp[(k + 1) % sp.length]) <= 8) {
          return { id: o.id };
        }
      }
    }
  }
  return null;
}

interface DragState {
  sx: number;
  sy: number;
  lx: number;
  ly: number;
  lt: number;
  targetObj: HitResult | null;
}

export function Canvas({
  objects,
  draft,
  mode,
  constructKind,
  selectedId,
  view,
  metric = DEFAULT_METRIC,
  onViewChange,
  onSelectObject,
  onAddDraftPoint,
  onFinishPolygon,
  onMoveObject,
  display,
  fnMarks,
  readOnly = false,
  allowMove = true,
  allowCreate = true,
}: CanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const badgeRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 600 });

  const annos = useMemo(() => computeAnnotations(objects), [objects]);
  const snapGeometry = useMemo(() => buildSnapGeometry(objects), [objects]);

  const live = useRef({
    objects,
    draft,
    mode,
    constructKind,
    selectedId,
    size,
    annos,
    display,
    fnMarks,
    metric,
    snapGeometry,
    readOnly,
    allowMove,
    allowCreate,
  });
  live.current = {
    objects,
    draft,
    mode,
    constructKind,
    selectedId,
    size,
    annos,
    display,
    fnMarks,
    metric,
    snapGeometry,
    readOnly,
    allowMove,
    allowCreate,
  };

  const targetRef = useRef(view);
  targetRef.current = view;
  const dispRef = useRef(view);
  const cb = useRef({
    onViewChange,
    onSelectObject,
    onAddDraftPoint,
    onFinishPolygon,
    onMoveObject,
  });
  cb.current = {
    onViewChange,
    onSelectObject,
    onAddDraftPoint,
    onFinishPolygon,
    onMoveObject,
  };

  const raf = useRef(0);
  const frameRef = useRef<((t: number) => void) | null>(null);
  const mouse = useRef({ x: 0, y: 0, inside: false });
  const hoverHit = useRef<HitResult | null>(null);
  const born = useRef(new Map<number, number>());
  const leaving = useRef<{ obj: SceneObject; start: number }[]>([]);
  const prevObjs = useRef(new Map<number, SceneObject>());
  const drag = useRef<DragState | null>(null);
  const moved = useRef(false);
  const dragging = useRef(false);
  const inertia = useRef(false);
  const vel = useRef({ x: 0, y: 0 });
  const gridRef = useRef<{ step: number; prev: number | null; since: number }>({
    step: niceStep(view.scale),
    prev: null,
    since: 0,
  });
  const hl = useRef(new Map<number, number>());
  const lastSel = useRef<number | null>(null);
  const snapMark = useRef({ key: "", since: 0 });
  const alignmentGuides = useRef<AlignmentGuide[]>([]);
  const draftBorn = useRef<number[]>([]);

  const schedule = useCallback(() => {
    if (!raf.current && frameRef.current) raf.current = requestAnimationFrame(frameRef.current);
  }, []);

  const emit = useCallback(
    (v: Viewport) => {
      targetRef.current = v;
      cb.current.onViewChange(v);
      schedule();
    },
    [schedule]
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      if (r.width > 0 && r.height > 0) {
        setSize((prev) =>
          Math.abs(prev.w - r.width) < 0.5 && Math.abs(prev.h - r.height) < 0.5
            ? prev
            : { w: r.width, h: r.height }
        );
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      inertia.current = false;
      const r = el!.getBoundingClientRect();
      const t = targetRef.current;
      const { w, h } = live.current.size;
      const anchor = toWorld({ x: e.clientX - r.left, y: e.clientY - r.top }, t, w, h);
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const scale = Math.min(0.6, Math.max(0.0015, t.scale * Math.exp(dy * 0.0012)));
      const k = t.scale / scale;
      emit({
        ...t,
        scale,
        cx: anchor.x + (t.cx - anchor.x) / k,
        cy: anchor.y + (t.cy - anchor.y) / k,
      });
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [emit]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cv = canvas;
    const ctx = cv.getContext("2d")!;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lastT = 0;

    function frame(now: number) {
      raf.current = 0;
      const dt = lastT ? Math.min(50, now - lastT) : 16;
      lastT = now;
      const L = live.current;
      const { w, h } = L.size;
      let busy = false;

      if (inertia.current && !dragging.current) {
        const t = targetRef.current;
        const v = vel.current;
        emit({ ...t, cx: t.cx - v.x * dt * t.scale, cy: t.cy + v.y * dt * t.scale });
        const decay = Math.exp(-dt / 260);
        vel.current = { x: v.x * decay, y: v.y * decay };
        if (Math.hypot(vel.current.x, vel.current.y) < 0.02) inertia.current = false;
        else busy = true;
      }

      const tgt = targetRef.current;
      let d = dispRef.current;
      if (dragging.current || inertia.current || reduced) {
        d = { ...tgt };
      } else {
        const k = 1 - Math.exp(-dt / T_CAMERA);
        const scale = Math.exp(
          Math.log(d.scale) + (Math.log(tgt.scale) - Math.log(d.scale)) * k
        );
        d = {
          ...tgt,
          scale,
          cx: d.cx + (tgt.cx - d.cx) * k,
          cy: d.cy + (tgt.cy - d.cy) * k,
        };
        const done =
          Math.abs(Math.log(tgt.scale / scale)) < 5e-4 &&
          Math.abs(tgt.cx - d.cx) / tgt.scale < 0.05 &&
          Math.abs(tgt.cy - d.cy) / tgt.scale < 0.05;
        if (done) d = { ...tgt };
        else busy = true;
      }
      dispRef.current = d;

      const cur = new Map<number, SceneObject>();
      for (const o of L.objects) {
        cur.set(o.id, o);
        if (!born.current.has(o.id)) {
          born.current.set(o.id, now);
          if (!reduced) busy = true;
        }
      }
      for (const [id, o] of prevObjs.current) {
        if (!cur.has(id)) {
          leaving.current.push({ obj: o, start: now });
          born.current.delete(id);
          hl.current.delete(id);
          if (!reduced) busy = true;
        }
      }
      prevObjs.current = cur;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (cv.width !== pw || cv.height !== ph) {
        cv.width = pw;
        cv.height = ph;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      const stepNow = niceStep(d.scale);
      const g = gridRef.current;
      if (stepNow !== g.step) {
        g.prev = reduced ? null : g.step;
        g.step = stepNow;
        g.since = now;
      }
      let gridT = 1;
      if (g.prev !== null) {
        gridT = clamp01((now - g.since) / T_GRID);
        if (gridT >= 1) g.prev = null;
        else busy = true;
      }
      drawGrid(ctx, d, w, h, { step: g.step, prev: g.prev, t: easeOutCubic(gridT) }, L.metric);

      const creating = L.mode === "construct";
      const m = mouse.current;
      const hoverId = L.draft.length === 0 ? hoverHit.current?.id ?? null : null;

      if (L.selectedId !== lastSel.current) {
        lastSel.current = L.selectedId;
        if (L.selectedId !== null && !reduced) {
          hl.current.set(L.selectedId, HL_FLASH);
          busy = true;
        }
      }
      const kHl = 1 - Math.exp(-dt / HL_TAU);

      const ordered = [
        ...L.objects.filter((o) => o.kind !== "point"),
        ...L.objects.filter((o) => o.kind === "point"),
      ];
      for (const o of ordered) {
        const dur = reduced ? 1 : o.kind === "function" ? T_FUNC : T_IN;
        const p = clamp01((now - (born.current.get(o.id) ?? now)) / dur);
        if (p < 1) busy = true;

        const target =
          L.selectedId === o.id ? HL_SELECT : hoverId === o.id ? HL_HOVER : 0;
        let curHl = hl.current.get(o.id) ?? 0;
        if (Math.abs(target - curHl) > 0.004) {
          curHl = reduced ? target : curHl + (target - curHl) * kHl;
          busy = true;
        } else {
          curHl = target;
        }
        if (curHl > 0) hl.current.set(o.id, curHl);
        else hl.current.delete(o.id);
        if (curHl > 0.01) {
          drawObject(ctx, o, d, w, h, 1, {
            ...NORMAL,
            alpha: curHl,
            width: 6 + 16 * curHl,
            underlay: true,
          });
        }

        drawObject(ctx, o, d, w, h, p, NORMAL, L.display.labels);

        const an = L.annos.get(o.id);
        if (an && p > 0.55) {
          drawAnnotations(ctx, an, d, w, h, INK, clamp01((p - 0.55) / 0.45), L.display);
        }
        if (L.display.lengths && p > 0.55) {
          drawLengths(ctx, o, d, w, h, clamp01((p - 0.55) / 0.45), L.metric);
        }
      }

      leaving.current = leaving.current.filter((item) =>
        reduced ? false : now - item.start < T_OUT
      );
      for (const item of leaving.current) {
        const t = clamp01((now - item.start) / T_OUT);
        drawObject(ctx, item.obj, d, w, h, 1, {
          ...NORMAL,
          alpha: 1 - easeOutCubic(t),
          scale: 1 - 0.35 * t,
        });
        busy = true;
      }

      drawFnMarks(ctx, L.fnMarks, d, w, h);

      let snap: Snap | null = null;
      if (m.inside && creating) {
        snap = computeSnap(
          m.x,
          m.y,
          d,
          w,
          h,
          L.snapGeometry.candidates,
          L.snapGeometry.edges,
          L.snapGeometry.circles
        );
        drawPreview(ctx, L.constructKind, L.draft, snap.world, d, w, h);
      }

      const db = draftBorn.current;
      while (db.length < L.draft.length) {
        db.push(now);
        if (!reduced) busy = true;
      }
      if (db.length > L.draft.length) db.length = L.draft.length;

      if (L.draft.length > 0) {
        ctx.save();
        ctx.fillStyle = GHOST;
        L.draft.forEach((p, i) => {
          const k = reduced ? 1 : clamp01((now - db[i]) / T_DRAFT);
          if (k < 1) busy = true;
          const c = toCanvas(p, d, w, h);
          ctx.globalAlpha = 0.92;
          ctx.beginPath();
          ctx.arc(c.x, c.y, 4.5 * Math.max(0.2, easeOutBack(k)), 0, TAU);
          ctx.fill();
        });
        if (
          SHAPES_BY_ID[L.constructKind]?.clicks === "variable" &&
          L.draft.length >= 3 &&
          m.inside
        ) {
          const f = toCanvas(L.draft[0], d, w, h);
          if (Math.hypot(f.x - m.x, f.y - m.y) < SNAP_VERTEX_PX) {
            ctx.strokeStyle = GHOST;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(f.x, f.y, 9, 0, TAU);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      if (snap) {
        const key =
          snap.kind === "free"
            ? "free"
            : `${snap.kind}:${snap.world.x}:${snap.world.y}`;
        if (snapMark.current.key !== key) {
          snapMark.current = { key, since: now };
          if (!reduced && snap.kind !== "free") busy = true;
        }
        const k =
          reduced || snap.kind === "free"
            ? 1
            : clamp01((now - snapMark.current.since) / T_SNAP);
        if (k < 1) busy = true;
        drawSnapMark(ctx, snap, d, w, h, k);
      } else {
        snapMark.current.key = "";
      }

      if (dragging.current && alignmentGuides.current.length) {
        drawAlignmentGuides(ctx, alignmentGuides.current, w, h);
      }

      const curStyle = dragging.current
        ? "grabbing"
        : L.readOnly
          ? "grab"
          : L.mode === "move"
            ? hoverHit.current
              ? "pointer"
              : "grab"
            : creating
              ? "crosshair"
              : "default";
      if (cv.style.cursor !== curStyle) cv.style.cursor = curStyle;

      const badge = badgeRef.current;
      if (badge) {
        if (m.inside) {
          const wp = snap ? snap.world : toWorld({ x: m.x, y: m.y }, d, w, h);
          badge.textContent = `${fmt(wp.x, 2)} ; ${fmt(wp.y, 2)}`;
          badge.style.display = "block";
        } else {
          badge.style.display = "none";
        }
      }

      if (busy) schedule();
      else lastT = 0;
    }

    frameRef.current = frame;
    schedule();
    return () => {
      frameRef.current = null;
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, [emit, schedule]);

  useEffect(() => {
    schedule();
  }, [
    objects,
    draft,
    mode,
    constructKind,
    selectedId,
    view,
    size,
    display,
    fnMarks,
    metric,
    annos,
    snapGeometry,
    readOnly,
    schedule,
  ]);

  const localPoint = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function onPointerDown(e: ReactPointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const dv = dispRef.current;
    const t = targetRef.current;
    if (dv.cx !== t.cx || dv.cy !== t.cy || dv.scale !== t.scale) emit({ ...t, ...dv });
    inertia.current = false;
    vel.current = { x: 0, y: 0 };
    moved.current = false;

    const p = localPoint(e);
    const { w, h } = live.current.size;
    const hit =
      live.current.mode === "move" && !live.current.readOnly && live.current.allowMove
        ? hitTest(p.x, p.y, live.current.objects, dv, w, h)
        : null;

    drag.current = {
      sx: e.clientX,
      sy: e.clientY,
      lx: e.clientX,
      ly: e.clientY,
      lt: e.timeStamp,
      targetObj: hit,
    };
  }

  function onPointerMove(e: ReactPointerEvent) {
    const p = localPoint(e);
    mouse.current = { x: p.x, y: p.y, inside: true };
    const { w, h } = live.current.size;

    const d = drag.current;
    if (d) {
      if (!moved.current && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 3) {
        moved.current = true;
        dragging.current = true;
        d.lx = d.sx;
        d.ly = d.sy;
      }
      if (moved.current) {
        const dxPx = e.clientX - d.lx;
        const dyPx = e.clientY - d.ly;
        d.lx = e.clientX;
        d.ly = e.clientY;
        const dtm = Math.max(1, e.timeStamp - d.lt);
        d.lt = e.timeStamp;

        if (d.targetObj && live.current.mode === "move" && !live.current.readOnly && live.current.allowMove) {
          const current = live.current.objects.find(
            (object) => object.id === d.targetObj!.id
          );
          if (current) {
            const aligned = computeAlignment(
              current,
              d.targetObj.pointIndex,
              live.current.objects,
              dxPx,
              dyPx,
              dispRef.current,
              w,
              h
            );
            alignmentGuides.current = aligned.guides;
            const sc = targetRef.current.scale;
            cb.current.onMoveObject(
              current.id,
              aligned.dxPx * sc,
              -aligned.dyPx * sc,
              d.targetObj.pointIndex
            );
          }
        } else {
          alignmentGuides.current = [];
          vel.current = {
            x: 0.7 * vel.current.x + 0.3 * (dxPx / dtm),
            y: 0.7 * vel.current.y + 0.3 * (dyPx / dtm),
          };
          const t = targetRef.current;
          emit({ ...t, cx: t.cx - dxPx * t.scale, cy: t.cy + dyPx * t.scale });
        }
      }
    } else if (live.current.mode === "move" && !live.current.readOnly && live.current.allowMove) {
      hoverHit.current = hitTest(p.x, p.y, live.current.objects, dispRef.current, w, h);
    } else {
      hoverHit.current = null;
    }
    schedule();
  }

  function onPointerUp(e: ReactPointerEvent) {
    const d = drag.current;
    drag.current = null;
    const wasDragging = dragging.current;
    dragging.current = false;
    alignmentGuides.current = [];
    if (wasDragging && d && !d.targetObj) {
      const speed = Math.hypot(vel.current.x, vel.current.y);
      if (speed > 0.08 && e.timeStamp - d.lt < 70) inertia.current = true;
      else vel.current = { x: 0, y: 0 };
    }
    schedule();
  }

  function onPointerLeave() {
    mouse.current = { ...mouse.current, inside: false };
    hoverHit.current = null;
    if (!drag.current) alignmentGuides.current = [];
    schedule();
  }

  function onClick(e: ReactMouseEvent) {
    if (moved.current) return;
    const L = live.current;
    const { w, h } = L.size;
    const p = localPoint(e);
    const v = dispRef.current;

    if (L.mode === "move") {
      const hit = hitTest(p.x, p.y, L.objects, v, w, h);
      cb.current.onSelectObject(hit ? hit.id : null);
      return;
    }

    if (L.readOnly || !L.allowCreate || L.mode !== "construct") return;

    if (SHAPES_BY_ID[L.constructKind]?.clicks === "variable" && L.draft.length > 0) {
      if (L.draft.length >= 3) {
        const f = toCanvas(L.draft[0], v, w, h);
        if (Math.hypot(f.x - p.x, f.y - p.y) < SNAP_VERTEX_PX) {
          cb.current.onFinishPolygon();
          return;
        }
      }
      if (e.detail > 1) {
        const last = toCanvas(L.draft[L.draft.length - 1], v, w, h);
        if (Math.hypot(last.x - p.x, last.y - p.y) < 6) return;
      }
    }

    cb.current.onAddDraftPoint(
      computeSnap(
        p.x,
        p.y,
        v,
        w,
        h,
        L.snapGeometry.candidates,
        L.snapGeometry.edges,
        L.snapGeometry.circles
      ).world
    );
  }

  return (
    <div className="canvas-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className="gusine-canvas"
        style={{ width: size.w, height: size.h, touchAction: "none" }}
        onClick={onClick}
        onDoubleClick={() => {
          if (
            !live.current.readOnly &&
            live.current.mode === "construct" &&
            SHAPES_BY_ID[live.current.constructKind]?.clicks === "variable"
          ) {
            cb.current.onFinishPolygon();
          }
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerLeave}
      />
      <div className="coord-badge" ref={badgeRef} style={{ display: "none" }} />
    </div>
  );
}