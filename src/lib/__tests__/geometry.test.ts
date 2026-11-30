import { describe, expect, it } from "vitest";
import {
  annotatePolygon,
  classifyPolygon,
  computeAnnotations,
  describeObject,
  mixColors,
  resolveScene,
} from "../geometry";
import type { SceneObject } from "../../types";

const P = (x: number, y: number) => ({ x, y });
const pt = (id: number, x: number, y: number, label: string, color: string): SceneObject => ({
  id, kind: "point", points: [P(x, y)], color, label, born: 0,
});

describe("класифікація", () => {
  const cases: [string, ReturnType<typeof P>[], string][] = [
    ["3-4-5", [P(0, 0), P(4, 0), P(0, 3)], "Прямокутний трикутник"],
    ["різносторонній гострокутний", [P(0, 0), P(5, 0), P(2, 3)], "Різносторонній гострокутний трикутник"],
    ["тупокутний", [P(0, 0), P(6, 0), P(7, 1)], "Різносторонній тупокутний трикутник"],
    ["квадрат", [P(0, 0), P(2, 0), P(2, 2), P(0, 2)], "Квадрат"],
    ["прямокутник", [P(0, 0), P(4, 0), P(4, 2), P(0, 2)], "Прямокутник"],
    ["дельтоїд", [P(0, 0), P(2, 1), P(0, 4), P(-2, 1)], "Дельтоїд"],
    ["самоперетин", [P(0, 0), P(2, 2), P(2, 0), P(0, 2)], "Самоперетинний многокутник"],
    ["неопуклий п'ятикутник", [P(0, 0), P(4, 0), P(4, 4), P(2, 1), P(0, 4)], "Неопуклий п'ятикутник"],
  ];
  for (const [name, pts, title] of cases) {
    it(name, () => expect(classifyPolygon(pts).title).toBe(title));
  }
  it("орієнтація (за чи проти годинникової) не впливає на результат", () => {
    const ccw = [P(0, 0), P(4, 0), P(0, 3)];
    expect(classifyPolygon([...ccw].reverse()).title).toBe(classifyPolygon(ccw).title);
  });
});

describe("кольори", () => {
  it("суміш однакових кольорів дає той самий колір", () => {
    expect(mixColors(["#2f5d9e", "#2f5d9e"])).toBe("#2f5d9e");
  });
  it("суміш чорного й білого лежить посередині у світлі, а не в гамі", () => {
    expect(mixColors(["#000000", "#ffffff"])).toBe("#bcbcbc");
  });
});

describe("сцена з посиланнями на точки", () => {
  const objs: SceneObject[] = [
    pt(1, 0, 0, "A", "#2f5d9e"), pt(2, 4, 0, "B", "#c25f2e"), pt(3, 0, 3, "C", "#3f7d4e"),
    { id: 4, kind: "segment", points: [], refs: [1, 2], color: "", born: 0 },
    { id: 5, kind: "segment", points: [], refs: [1, 3], color: "", born: 0 },
    { id: 6, kind: "polygon", points: [], refs: [1, 2, 3], color: "", born: 0 },
  ];
  const scene = resolveScene(objs);

  it("відрізок бере координати й суміш кольорів кінців", () => {
    expect(scene[3].points).toEqual([P(0, 0), P(4, 0)]);
    expect(scene[3].color).toBe(mixColors(["#2f5d9e", "#c25f2e"]));
  });
  it("переміщення точки рухає фігури на ній", () => {
    const moved = resolveScene(objs.map((o) => (o.id === 2 ? { ...o, points: [P(10, 0)] } : o)));
    expect(moved[3].points[1]).toEqual(P(10, 0));
  });
  it("кут, який уже позначає многокутник, не дублюється на відрізках", () => {
    const an = computeAnnotations(scene);
    expect(an.get(6)?.angles).toHaveLength(3);
    expect(an.get(5)).toBeUndefined();
  });
  it("опис трикутника: тип, сторони, площа, радіуси кіл", () => {
    const d = describeObject(scene[5]);
    expect(d.title).toBe("Прямокутний трикутник");
    const rows = Object.fromEntries(d.rows.map((r) => [r.k, r.v]));
    expect(rows["Площа"]).toBe("6 см²");
    expect(rows["Периметр"]).toBe("12 см");
    expect(rows["Вписане коло r"]).toBe("1 см");
    expect(rows["Описане коло R"]).toBe("2.5 см");
  });
});

describe("позначки", () => {
  it("гексагон: усі сторони з однаковою кількістю рисок, усі кути рівні", () => {
    const pts = Array.from({ length: 6 }, (_, k) => P(2 * Math.cos((Math.PI * k) / 3), 2 * Math.sin((Math.PI * k) / 3)));
    const an = annotatePolygon(pts);
    expect(new Set(an.ticks.map((t) => t.n)).size).toBe(1);
    expect(new Set(an.angles.map((a) => a.arcs)).size).toBe(1);
  });
  it("прямі кути отримують квадратик, а не дуги", () => {
    const an = annotatePolygon([P(0, 0), P(4, 0), P(4, 2), P(0, 2)]);
    expect(an.angles.every((a) => a.right)).toBe(true);
  });
});
