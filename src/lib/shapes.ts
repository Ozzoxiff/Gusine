import type { ObjKind, Pt } from "../types";
import {
  EPS,
  add,
  cross,
  dist,
  dot,
  midpoint,
  mul,
  perp,
  sub,
  unit,
} from "./geometry";

export type ShapeCategory = "basic" | "triangle" | "quad" | "polygon";

export interface BuiltShape {
  kind: Extract<
    ObjKind,
    "point" | "segment" | "line" | "ray" | "polygon" | "circle" | "ellipse"
  >;
  points: Pt[];
}

export interface ShapeDef {
  id: string;
  label: string;
  category: ShapeCategory;
  clicks: number | "variable";
  steps: string[];
  build: (points: Pt[]) => BuiltShape | null;
}

export const CATEGORIES: { id: ShapeCategory; label: string }[] = [
  { id: "basic", label: "Базові" },
  { id: "triangle", label: "Трикутники" },
  { id: "quad", label: "Чотирикутники" },
  { id: "polygon", label: "Многокутники" },
];

const polygon = (points: Pt[]): BuiltShape => ({ kind: "polygon", points });
const point = (p: Pt): BuiltShape => ({ kind: "point", points: [p] });

const lengthSquared = (v: Pt) => v.x * v.x + v.y * v.y;
const hasLength = (v: Pt) => lengthSquared(v) >= EPS * EPS;
const hasArea = (a: Pt, b: Pt, c: Pt) =>
  Math.abs(cross(sub(b, a), sub(c, a))) >= EPS;

function regularPolygon(sides: number) {
  return ([center, vertex]: Pt[]): BuiltShape | null => {
    const radius = dist(center, vertex);
    if (radius < EPS) return null;

    const startAngle = Math.atan2(
      vertex.y - center.y,
      vertex.x - center.x
    );

    const points = Array.from({ length: sides }, (_, index) => {
      const angle = startAngle + (2 * Math.PI * index) / sides;
      return {
        x: center.x + radius * Math.cos(angle),
        y: center.y + radius * Math.sin(angle),
      };
    });

    return polygon(points);
  };
}

function starPolygon(spikes: number) {
  return ([center, vertex]: Pt[]): BuiltShape | null => {
    const outerRadius = dist(center, vertex);
    if (outerRadius < EPS) return null;

    const innerRadius = outerRadius * 0.42;
    const startAngle = Math.atan2(
      vertex.y - center.y,
      vertex.x - center.x
    );

    const vertexCount = spikes * 2;
    const points = Array.from({ length: vertexCount }, (_, index) => {
      const radius = index % 2 === 0 ? outerRadius : innerRadius;
      const angle = startAngle + (Math.PI * index) / spikes;

      return {
        x: center.x + radius * Math.cos(angle),
        y: center.y + radius * Math.sin(angle),
      };
    });

    return polygon(points);
  };
}

export const SHAPES: ShapeDef[] = [
  // Базові фігури
  {
    id: "point",
    label: "Точка",
    category: "basic",
    clicks: 1,
    steps: ["положення точки"],
    build: ([p]) => (p ? point(p) : null),
  },
  {
    id: "segment",
    label: "Відрізок",
    category: "basic",
    clicks: 2,
    steps: ["початок відрізка", "кінець відрізка"],
    build: ([a, b]) =>
      a && b && dist(a, b) >= EPS
        ? { kind: "segment", points: [a, b] }
        : null,
  },
  {
    id: "ray",
    label: "Промінь",
    category: "basic",
    clicks: 2,
    steps: ["початок променя", "точка на промені"],
    build: ([a, b]) =>
      a && b && dist(a, b) >= EPS
        ? { kind: "ray", points: [a, b] }
        : null,
  },
  {
    id: "line",
    label: "Пряма",
    category: "basic",
    clicks: 2,
    steps: ["перша точка прямої", "друга точка прямої"],
    build: ([a, b]) =>
      a && b && dist(a, b) >= EPS
        ? { kind: "line", points: [a, b] }
        : null,
  },
  {
    id: "circle",
    label: "Коло",
    category: "basic",
    clicks: 2,
    steps: ["центр кола", "точка на колі"],
    build: ([center, edge]) =>
      center && edge && dist(center, edge) >= EPS
        ? { kind: "circle", points: [center, edge] }
        : null,
  },
  {
    id: "ellipse",
    label: "Еліпс",
    category: "basic",
    clicks: 3,
    steps: [
      "центр еліпса",
      "кінець великої піввісі",
      "кінець малої піввісі",
    ],
    build: ([center, major, minor]) => {
      if (!center || !major || !minor) return null;
      if (dist(center, major) < EPS || dist(center, minor) < EPS) return null;
      return { kind: "ellipse", points: [center, major, minor] };
    },
  },

  // Трикутники
  {
    id: "triangle",
    label: "Довільний",
    category: "triangle",
    clicks: 3,
    steps: ["перша вершина", "друга вершина", "третя вершина"],
    build: ([a, b, c]) =>
      a && b && c && hasArea(a, b, c) ? polygon([a, b, c]) : null,
  },
  {
    id: "equilateral",
    label: "Рівносторонній",
    category: "triangle",
    clicks: 2,
    steps: ["перша вершина сторони", "друга вершина сторони"],
    build: ([a, b]) => {
      if (!a || !b) return null;

      const side = sub(b, a);
      if (!hasLength(side)) return null;

      const third = add(
        midpoint(a, b),
        mul(perp(side), Math.sqrt(3) / 2)
      );

      return polygon([a, b, third]);
    },
  },
  {
    id: "isosceles",
    label: "Рівнобедрений",
    category: "triangle",
    clicks: 3,
    steps: ["початок основи", "кінець основи", "вершина (задає висоту)"],
    build: ([a, b, cursor]) => {
      if (!a || !b || !cursor) return null;

      const base = sub(b, a);
      const direction = unit(base);
      if (!direction) return null;

      // Вершина лежить на перпендикулярі через середину основи.
      // Третя точка задає лише висоту та її напрямок.
      const baseCenter = midpoint(a, b);
      const normal = perp(direction);
      const height = dot(sub(cursor, baseCenter), normal);

      if (Math.abs(height) < EPS) return null;

      const apex = add(baseCenter, mul(normal, height));
      return polygon([a, b, apex]);
    },
  },
  {
    id: "right",
    label: "Прямокутний",
    category: "triangle",
    clicks: 3,
    steps: [
      "кінець першого катета",
      "вершина прямого кута",
      "кінець другого катета",
    ],
    build: ([a, corner, cursor]) => {
      if (!a || !corner || !cursor) return null;

      const firstLeg = unit(sub(a, corner));
      if (!firstLeg) return null;

      const normal = perp(firstLeg);
      const height = dot(sub(cursor, corner), normal);
      if (Math.abs(height) < EPS) return null;

      const third = add(corner, mul(normal, height));
      return polygon([a, corner, third]);
    },
  },

  // Чотирикутники
  {
    id: "rectangle",
    label: "Прямокутник",
    category: "quad",
    clicks: 3,
    steps: ["перша вершина сторони", "друга вершина сторони", "ширина"],
    build: ([a, b, cursor]) => {
      if (!a || !b || !cursor) return null;

      const direction = unit(sub(b, a));
      if (!direction) return null;

      const normal = perp(direction);
      const height = dot(sub(cursor, a), normal);
      if (Math.abs(height) < EPS) return null;

      const offset = mul(normal, height);
      return polygon([a, b, add(b, offset), add(a, offset)]);
    },
  },
  {
    id: "rectangleAxis",
    label: "Осьовий",
    category: "quad",
    clicks: 2,
    steps: ["перший кут", "протилежний кут"],
    build: ([a, b]) => {
      if (!a || !b || Math.abs(a.x - b.x) < EPS || Math.abs(a.y - b.y) < EPS) {
        return null;
      }

      return polygon([
        a,
        { x: b.x, y: a.y },
        b,
        { x: a.x, y: b.y },
      ]);
    },
  },
  {
    id: "square",
    label: "Квадрат",
    category: "quad",
    clicks: 2,
    steps: ["перша вершина сторони", "друга вершина сторони"],
    build: ([a, b]) => {
      if (!a || !b) return null;

      const side = sub(b, a);
      if (!hasLength(side)) return null;

      const offset = perp(side);
      return polygon([a, b, add(b, offset), add(a, offset)]);
    },
  },
  {
    id: "parallelogram",
    label: "Паралелограм",
    category: "quad",
    clicks: 3,
    steps: ["перша вершина", "друга вершина", "третя вершина"],
    build: ([a, b, c]) =>
      a && b && c && hasArea(a, b, c)
        ? polygon([a, b, c, add(a, sub(c, b))])
        : null,
  },
  {
    id: "rhombus",
    label: "Ромб",
    category: "quad",
    clicks: 3,
    steps: ["перша вершина", "друга вершина", "напрям другої сторони"],
    build: ([a, b, cursor]) => {
      if (!a || !b || !cursor) return null;

      const firstSide = sub(b, a);
      const sideLength = Math.hypot(firstSide.x, firstSide.y);
      const secondDirection = unit(sub(cursor, a));

      if (sideLength < EPS || !secondDirection) return null;

      const firstDirection = mul(firstSide, 1 / sideLength);
      if (Math.abs(cross(firstDirection, secondDirection)) < 1e-6) {
        return null;
      }

      const secondSide = mul(secondDirection, sideLength);
      return polygon([
        a,
        b,
        add(b, secondSide),
        add(a, secondSide),
      ]);
    },
  },
  {
    id: "trapezoid",
    label: "Трапеція",
    category: "quad",
    clicks: 3,
    steps: ["початок нижньої основи", "кінець нижньої основи", "верхній кут"],
    build: ([a, b, cursor]) => {
      if (!a || !b || !cursor) return null;

      const direction = unit(sub(b, a));
      if (!direction) return null;

      const center = midpoint(a, b);
      const normal = perp(direction);
      const relative = sub(cursor, center);
      const height = dot(relative, normal);
      const halfTopWidth = Math.abs(dot(relative, direction));

      if (Math.abs(height) < EPS || halfTopWidth < EPS) return null;

      const topCenter = add(center, mul(normal, height));
      return polygon([
        a,
        b,
        add(topCenter, mul(direction, halfTopWidth)),
        add(topCenter, mul(direction, -halfTopWidth)),
      ]);
    },
  },
  {
    id: "deltoid",
    label: "Дельтоїд",
    category: "quad",
    clicks: 3,
    steps: [
      "верхня вершина",
      "нижня вершина (вісь симетрії)",
      "бічна вершина",
    ],
    build: ([top, bottom, sidePoint]) => {
      if (!top || !bottom || !sidePoint) return null;

      const axis = sub(bottom, top);
      const axisLength = Math.hypot(axis.x, axis.y);
      if (axisLength < EPS) return null;

      const direction = mul(axis, 1 / axisLength);
      const normal = perp(direction);
      const relative = sub(sidePoint, top);
      const alongAxis = dot(relative, direction);
      const sideOffset = dot(relative, normal);

      if (
        Math.abs(sideOffset) < EPS ||
        alongAxis < EPS ||
        alongAxis > axisLength - EPS
      ) {
        return null;
      }

      const axisPoint = add(top, mul(direction, alongAxis));
      const left = add(axisPoint, mul(normal, sideOffset));
      const right = add(axisPoint, mul(normal, -sideOffset));

      return polygon([top, left, bottom, right]);
    },
  },

  // Многокутники
  {
    id: "polygon",
    label: "Довільний",
    category: "polygon",
    clicks: "variable",
    steps: [],
    build: (points) => (points.length >= 3 ? polygon(points) : null),
  },
  {
    id: "pentagon",
    label: "П'ятикутник",
    category: "polygon",
    clicks: 2,
    steps: ["центр", "вершина"],
    build: regularPolygon(5),
  },
  {
    id: "hexagon",
    label: "Шестикутник",
    category: "polygon",
    clicks: 2,
    steps: ["центр", "вершина"],
    build: regularPolygon(6),
  },
  {
    id: "octagon",
    label: "Восьмикутник",
    category: "polygon",
    clicks: 2,
    steps: ["центр", "вершина"],
    build: regularPolygon(8),
  },
  {
    id: "dodecagon",
    label: "Дванадцятикутник",
    category: "polygon",
    clicks: 2,
    steps: ["центр", "вершина"],
    build: regularPolygon(12),
  },
  {
    id: "star5",
    label: "Зірка (5)",
    category: "polygon",
    clicks: 2,
    steps: ["центр", "вершина променя"],
    build: starPolygon(5),
  },
];

export const SHAPES_BY_ID: Record<string, ShapeDef> = Object.fromEntries(
  SHAPES.map((shape) => [shape.id, shape])
);
