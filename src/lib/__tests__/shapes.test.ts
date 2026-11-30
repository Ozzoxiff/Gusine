import { describe, expect, it } from "vitest";
import { SHAPES, SHAPES_BY_ID } from "../shapes";
import { classifyPolygon, dist, interiorAngles, signedArea2, sideLengths } from "../geometry";

const P = (x: number, y: number) => ({ x, y });
const build = (id: string, ...pts: { x: number; y: number }[]) => SHAPES_BY_ID[id].build(pts);
const polygon = (id: string, ...pts: { x: number; y: number }[]) => {
  const b = build(id, ...pts);
  if (!b || b.kind !== "polygon") throw new Error(id + ": очікувався многокутник");
  return b.points;
};

describe("реєстр фігур", () => {
  it("кожна фігура має унікальний id, підказки для кожного кліку й будується з кліків", () => {
    const ids = new Set(SHAPES.map((s) => s.id));
    expect(ids.size).toBe(SHAPES.length);
    for (const s of SHAPES) {
      if (s.clicks !== "variable") expect(s.steps).toHaveLength(s.clicks);
    }
  });
});

describe("побудова: вироджені випадки", () => {
  it("нульовий відрізок, нульове коло й колінеарний трикутник → null", () => {
    expect(build("segment", P(1, 1), P(1, 1))).toBeNull();
    expect(build("circle", P(0, 0), P(0, 0))).toBeNull();
    expect(build("triangle", P(0, 0), P(1, 1), P(2, 2))).toBeNull();
    expect(build("rectangleAxis", P(0, 0), P(5, 0))).toBeNull();
  });
});

describe("побудова: властивості фігур", () => {
  it("рівносторонній трикутник має рівні сторони й 60°", () => {
    const pts = polygon("equilateral", P(0, 0), P(4, 0));
    const [a, b, c] = sideLengths(pts);
    expect(a).toBeCloseTo(b, 9);
    expect(b).toBeCloseTo(c, 9);
    expect(classifyPolygon(pts).title).toBe("Рівносторонній трикутник");
  });
  it("прямокутник під кутом має чотири прямі кути, хоч сторона похила", () => {
    const pts = polygon("rectangle", P(0, 0), P(4, 3), P(1, 6));
    const sgn = signedArea2(pts) > 0 ? 1 : -1;
    for (const r of interiorAngles(pts, sgn)) expect(r).toBeCloseTo(Math.PI / 2, 9);
    expect(classifyPolygon(pts).title).toBe("Прямокутник");
  });
  it("квадрат за стороною", () => {
    const pts = polygon("square", P(0, 0), P(3, 4));
    expect(classifyPolygon(pts).title).toBe("Квадрат");
    expect(dist(pts[0], pts[1])).toBeCloseTo(5, 9);
  });
  it("прямокутний трикутник має прямий кут у другій вершині", () => {
    const pts = polygon("right", P(0, 3), P(0, 0), P(4, 1));
    expect(classifyPolygon(pts).tags).toContain("right-triangle");
    const sgn = signedArea2(pts) > 0 ? 1 : -1;
    expect(interiorAngles(pts, sgn)[1]).toBeCloseTo(Math.PI / 2, 9);
  });
  it("рівнобедрений трикутник", () => {
    expect(classifyPolygon(polygon("isosceles", P(0, 0), P(4, 0), P(1.5, 3))).tags).toContain("isosceles");
  });
  it("ромб і паралелограм класифікуються правильно", () => {
    expect(classifyPolygon(polygon("rhombus", P(0, 0), P(3, 0), P(1, 2))).title).toBe("Ромб");
    expect(classifyPolygon(polygon("parallelogram", P(0, 0), P(4, 0), P(5, 2))).title).toBe("Паралелограм");
  });
  it("трапеція рівнобічна, коли будується по симетричному верхньому куту", () => {
    expect(classifyPolygon(polygon("trapezoid", P(0, 0), P(6, 0), P(4, 3))).title).toBe("Рівнобічна трапеція");
  });
  it("правильні n-кутники: рівні сторони й кути", () => {
    for (const [id, n] of [["pentagon", 5], ["hexagon", 6], ["octagon", 8]] as const) {
      const pts = polygon(id, P(0, 0), P(2, 0));
      expect(pts).toHaveLength(n);
      expect(classifyPolygon(pts).tags).toContain("regular");
    }
  });
});
