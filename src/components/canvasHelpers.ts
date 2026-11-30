
import type { Pt, SceneObject } from "../types";
import { dist, midpoint, type Annotations } from "../lib/geometry";
import { niceStep, toCanvas, toWorld, type Viewport } from "../lib/plot";
import type { CanvasDisplayOptions } from "./Canvas";

export interface HitResult {
  id: number;
  pointIndex?: number;
}

export type SnapKind =
  | "vertex"
  | "midpoint"
  | "center"
  | "intersection"
  | "projection"
  | "grid"
  | "free";

export interface Snap {
  world: Pt;
  kind: SnapKind;
}

export interface AlignmentGuide {
  axis: "x" | "y";
  screenPos: number;
}

export interface SnapEdge {
  a: Pt;
  b: Pt;
}

export interface SnapCircle {
  c: Pt;
  r: number;
}

export interface SnapGeometry {
  candidates: { pt: Pt; kind: SnapKind }[];
  edges: SnapEdge[];
  circles: SnapCircle[];
}

const TAU = Math.PI * 2;
const PAPER = "#f7f5ef";
const SNAP_RADIUS_PX = 12;

function segmentIntersection(
  p1: Pt,
  p2: Pt,
  p3: Pt,
  p4: Pt
): Pt | null {
  const x1 = p1.x;
  const y1 = p1.y;
  const x2 = p2.x;
  const y2 = p2.y;
  const x3 = p3.x;
  const y3 = p3.y;
  const x4 = p4.x;
  const y4 = p4.y;

  const denom =
    (x1 - x2) * (y3 - y4) -
    (y1 - y2) * (x3 - x4);

  if (Math.abs(denom) < 1e-12) return null;

  const t =
    ((x1 - x3) * (y3 - y4) -
      (y1 - y3) * (x3 - x4)) /
    denom;

  const u =
    -((x1 - x2) * (y1 - y3) -
      (y1 - y2) * (x1 - x3)) /
    denom;

  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return {
      x: x1 + t * (x2 - x1),
      y: y1 + t * (y2 - y1),
    };
  }

  return null;
}

function projectPointToSegment(
  p: Pt,
  a: Pt,
  b: Pt
): Pt {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;

  if (l2 < 1e-12) return { ...a };

  const t = Math.max(
    0,
    Math.min(
      1,
      ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2
    )
  );

  return {
    x: a.x + t * abx,
    y: a.y + t * aby,
  };
}

function projectPointToCircle(
  p: Pt,
  c: Pt,
  r: number
): Pt | null {
  if (r <= 1e-9) return null;

  const dx = p.x - c.x;
  const dy = p.y - c.y;
  const d = Math.hypot(dx, dy);

  if (d <= 1e-9) {
    return { x: c.x + r, y: c.y };
  }

  return {
    x: c.x + (dx / d) * r,
    y: c.y + (dy / d) * r,
  };
}

function normalizeAngle(angle: number): number {
  while (angle <= -Math.PI) angle += TAU;
  while (angle > Math.PI) angle -= TAU;
  return angle;
}

function formatDegrees(rad: number): string {
  const degrees = (rad * 180) / Math.PI;
  const rounded = Math.round(degrees * 10) / 10;

  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}°`;
}

function drawAngleLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  ink: string
) {
  ctx.save();

  ctx.font = "12px 'STIX Two Text', Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Контур для читабельності на будь-якому фоні.
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = PAPER;
  ctx.strokeText(text, x, y);

  ctx.fillStyle = ink;
  ctx.fillText(text, x, y);

  ctx.restore();
}

export function buildSnapGeometry(
  objects: SceneObject[]
): SnapGeometry {
  const candidates: { pt: Pt; kind: SnapKind }[] = [];
  const edges: SnapEdge[] = [];
  const circles: SnapCircle[] = [];

  for (const o of objects) {
    if (o.hidden || o.kind === "function") continue;

    if (o.kind === "point" && o.points.length >= 1) {
      candidates.push({
        pt: o.points[0],
        kind: "vertex",
      });
    } else if (o.kind === "segment" && o.points.length >= 2) {
      const [a, b] = o.points;

      candidates.push(
        { pt: a, kind: "vertex" },
        { pt: b, kind: "vertex" },
        { pt: midpoint(a, b), kind: "midpoint" }
      );

      edges.push({ a, b });
    } else if (o.kind === "circle" && o.points.length >= 2) {
      const [c, rim] = o.points;

      candidates.push({
        pt: c,
        kind: "center",
      });

      circles.push({
        c,
        r: dist(c, rim),
      });
    } else if (o.kind === "polygon" && o.points.length >= 3) {
      const pts = o.points;
      const n = pts.length;

      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % n];

        candidates.push(
          { pt: a, kind: "vertex" },
          { pt: midpoint(a, b), kind: "midpoint" }
        );

        edges.push({ a, b });
      }
    }
  }

  // Перетини відрізків.
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const inter = segmentIntersection(
        edges[i].a,
        edges[i].b,
        edges[j].a,
        edges[j].b
      );

      if (inter) {
        candidates.push({
          pt: inter,
          kind: "intersection",
        });
      }
    }
  }

  return { candidates, edges, circles };
}

export function computeSnap(
  mx: number,
  my: number,
  view: Viewport,
  w: number,
  h: number,
  candidates: { pt: Pt; kind: SnapKind }[],
  edges: SnapEdge[],
  circles: SnapCircle[] = []
): Snap {
  const priority: Record<SnapKind, number> = {
    vertex: 1,
    intersection: 2,
    midpoint: 3,
    center: 4,
    projection: 5,
    grid: 6,
    free: 7,
  };

  let best: {
    world: Pt;
    kind: SnapKind;
    dPx: number;
  } | null = null;

  // Пошук найближчих характерних точок.
  for (const c of candidates) {
    const sp = toCanvas(c.pt, view, w, h);
    const dPx = Math.hypot(sp.x - mx, sp.y - my);

    if (dPx <= SNAP_RADIUS_PX) {
      if (
        !best ||
        priority[c.kind] < priority[best.kind] ||
        (priority[c.kind] === priority[best.kind] &&
          dPx < best.dPx)
      ) {
        best = {
          world: c.pt,
          kind: c.kind,
          dPx,
        };
      }
    }
  }

  if (best) {
    return {
      world: best.world,
      kind: best.kind,
    };
  }

  const cursorWorld = toWorld(
    { x: mx, y: my },
    view,
    w,
    h
  );

  // Проєкція на відрізки.
  for (const e of edges) {
    const proj = projectPointToSegment(
      cursorWorld,
      e.a,
      e.b
    );

    const sp = toCanvas(proj, view, w, h);
    const dPx = Math.hypot(sp.x - mx, sp.y - my);

    if (dPx <= 8 && (!best || dPx < best.dPx)) {
      best = {
        world: proj,
        kind: "projection",
        dPx,
      };
    }
  }

  // Проєкція на кола.
  for (const circ of circles) {
    const proj = projectPointToCircle(
      cursorWorld,
      circ.c,
      circ.r
    );

    if (!proj) continue;

    const sp = toCanvas(proj, view, w, h);
    const dPx = Math.hypot(sp.x - mx, sp.y - my);

    if (dPx <= 8 && (!best || dPx < best.dPx)) {
      best = {
        world: proj,
        kind: "projection",
        dPx,
      };
    }
  }

  if (best) {
    return {
      world: best.world,
      kind: best.kind,
    };
  }

  // Прив'язка до сітки.
  const step = niceStep(view.scale);
  const gx = Math.round(cursorWorld.x / step) * step;
  const gy = Math.round(cursorWorld.y / step) * step;

  const gsp = toCanvas(
    { x: gx, y: gy },
    view,
    w,
    h
  );

  if (Math.hypot(gsp.x - mx, gsp.y - my) <= 9) {
    return {
      world: { x: gx, y: gy },
      kind: "grid",
    };
  }

  return {
    world: cursorWorld,
    kind: "free",
  };
}

export function computeAlignment(
  targetObj: SceneObject,
  pointIndex: number | undefined,
  objects: SceneObject[],
  dxPx: number,
  dyPx: number,
  view: Viewport,
  w: number,
  h: number
): {
  dxPx: number;
  dyPx: number;
  guides: AlignmentGuide[];
} {
  const guides: AlignmentGuide[] = [];

  const movingPts =
    pointIndex !== undefined && targetObj.points[pointIndex]
      ? [targetObj.points[pointIndex]]
      : targetObj.points;

  if (!movingPts.length) {
    return { dxPx, dyPx, guides };
  }

  const refPt = movingPts[0];
  const curScreen = toCanvas(refPt, view, w, h);

  const nextX = curScreen.x + dxPx;
  const nextY = curScreen.y + dyPx;

  let outDx = dxPx;
  let outDy = dyPx;

  let bestX = Number.POSITIVE_INFINITY;
  let bestY = Number.POSITIVE_INFINITY;

  let guideX: number | null = null;
  let guideY: number | null = null;

  const tolerancePx = 6;

  for (const object of objects) {
    if (
      object.hidden ||
      object.id === targetObj.id ||
      object.kind === "function"
    ) {
      continue;
    }

    for (const point of object.points) {
      const screenPoint = toCanvas(
        point,
        view,
        w,
        h
      );

      const distanceX = Math.abs(
        nextX - screenPoint.x
      );

      const distanceY = Math.abs(
        nextY - screenPoint.y
      );

      if (
        distanceX <= tolerancePx &&
        distanceX < bestX
      ) {
        bestX = distanceX;
        outDx = screenPoint.x - curScreen.x;
        guideX = screenPoint.x;
      }

      if (
        distanceY <= tolerancePx &&
        distanceY < bestY
      ) {
        bestY = distanceY;
        outDy = screenPoint.y - curScreen.y;
        guideY = screenPoint.y;
      }
    }
  }

  if (guideX !== null) {
    guides.push({
      axis: "x",
      screenPos: guideX,
    });
  }

  if (guideY !== null) {
    guides.push({
      axis: "y",
      screenPos: guideY,
    });
  }

  return {
    dxPx: outDx,
    dyPx: outDy,
    guides,
  };
}

export function drawAlignmentGuides(
  ctx: CanvasRenderingContext2D,
  guides: AlignmentGuide[],
  w: number,
  h: number
) {
  if (!guides.length) return;

  ctx.save();

  ctx.strokeStyle = "rgba(44, 102, 147, 0.65)";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);

  for (const g of guides) {
    ctx.beginPath();

    if (g.axis === "x") {
      ctx.moveTo(g.screenPos, 0);
      ctx.lineTo(g.screenPos, h);
    } else {
      ctx.moveTo(0, g.screenPos);
      ctx.lineTo(w, g.screenPos);
    }

    ctx.stroke();
  }

  ctx.restore();
}

export function drawAnnotations(
  ctx: CanvasRenderingContext2D,
  annos: Annotations,
  view: Viewport,
  w: number,
  h: number,
  ink: string,
  alpha: number,
  display: CanvasDisplayOptions
) {
  if (alpha <= 0.01) return;

  ctx.save();

  ctx.globalAlpha = alpha;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 1.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Позначки рівних сторін.
  if (display.ticks) {
    for (const t of annos.ticks) {
      const a = toCanvas(t.a, view, w, h);
      const b = toCanvas(t.b, view, w, h);

      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;

      const dx = b.x - a.x;
      const dy = b.y - a.y;

      const l = Math.hypot(dx, dy);

      if (l < 18) continue;

      const ux = dx / l;
      const uy = dy / l;

      const nx = -uy;
      const ny = ux;

      const count = Math.max(
        1,
        Math.min(3, t.n)
      );

      const spacing = 5;
      const tickHalf = 4.5;

      for (let k = 0; k < count; k++) {
        const offset =
          (k - (count - 1) / 2) * spacing;

        const cx = mx + ux * offset;
        const cy = my + uy * offset;

        ctx.beginPath();

        ctx.moveTo(
          cx - nx * tickHalf,
          cy - ny * tickHalf
        );

        ctx.lineTo(
          cx + nx * tickHalf,
          cy + ny * tickHalf
        );

        ctx.strokeStyle = PAPER;
        ctx.lineWidth = 4;
        ctx.stroke();

        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  // Позначки та градусні міри кутів.
  if (display.angles) {
    for (const ang of annos.angles) {
      const v = toCanvas(ang.v, view, w, h);
      const a = toCanvas(ang.a, view, w, h);
      const b = toCanvas(ang.b, view, w, h);

      const a1 = Math.atan2(
        a.y - v.y,
        a.x - v.x
      );

      const a2 = Math.atan2(
        b.y - v.y,
        b.x - v.x
      );

      const diff = normalizeAngle(a2 - a1);
      const midAngle = a1 + diff / 2;

      const degrees = formatDegrees(ang.rad);

      if (ang.right) {
        // Позначка прямого кута.
        const size = 10;

        const u1x = Math.cos(a1) * size;
        const u1y = Math.sin(a1) * size;

        const u2x = Math.cos(a2) * size;
        const u2y = Math.sin(a2) * size;

        ctx.beginPath();

        ctx.moveTo(
          v.x + u1x,
          v.y + u1y
        );

        ctx.lineTo(
          v.x + u1x + u2x,
          v.y + u1y + u2y
        );

        ctx.lineTo(
          v.x + u2x,
          v.y + u2y
        );

        ctx.strokeStyle = PAPER;
        ctx.lineWidth = 4;
        ctx.stroke();

        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Градусна міра прямого кута.
        const labelRadius = size + 17;

        drawAngleLabel(
          ctx,
          v.x + Math.cos(midAngle) * labelRadius,
          v.y + Math.sin(midAngle) * labelRadius,
          degrees,
          ink
        );
      } else {
        // Дуги для звичайних кутів.
        const arcs = Math.max(
          1,
          Math.min(4, ang.arcs)
        );

        const baseRadius = 15;

        for (let k = 0; k < arcs; k++) {
          const r = baseRadius + k * 4.5;

          ctx.beginPath();

          ctx.arc(
            v.x,
            v.y,
            r,
            a1,
            a1 + diff,
            diff < 0
          );

          ctx.strokeStyle = PAPER;
          ctx.lineWidth = 4;
          ctx.stroke();

          ctx.strokeStyle = ink;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        // Градусна міра кута.
        const labelRadius =
          baseRadius + (arcs - 1) * 4.5 + 14;

        drawAngleLabel(
          ctx,
          v.x + Math.cos(midAngle) * labelRadius,
          v.y + Math.sin(midAngle) * labelRadius,
          degrees,
          ink
        );
      }
    }
  }

  ctx.restore();
}

export { PAPER };
