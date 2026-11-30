import { describe, expect, it } from "vitest";
import { parseScene } from "../storage";
import { DEFAULT_METRIC } from "../../types";

const point = (id: number) => ({ id, kind: "point", points: [{ x: id, y: 0 }], color: "#2f5d9e", born: 0 });

describe("відновлення сцени", () => {
  it("порожнє й чуже відхиляється", () => {
    expect(parseScene(null)).toBeNull();
    expect(parseScene({ v: 2, objects: [] })).toBeNull();
    expect(parseScene({ v: 1 })).toBeNull();
  });
  it("фігури на неіснуючих точках відкидаються, лічильник id не відстає", () => {
    const s = parseScene({
      v: 1,
      objects: [point(1), point(2), { id: 7, kind: "segment", points: [], refs: [1, 99], color: "#000", born: 0 }],
      nextId: 1,
    });
    expect(s?.objects.map((o) => o.id)).toEqual([1, 2]);
    expect(s?.nextId).toBe(3);
  });
  it("зайве й похідне не зберігається, пошкоджені об'єкти пропускаються", () => {
    const s = parseScene({
      v: 1,
      objects: [{ ...point(1), vcolors: ["x"], vlabels: ["y"] }, { id: "bad" }, { id: 3, kind: "point", points: [{ x: "a" }] }],
    });
    expect(s?.objects).toHaveLength(1);
    expect(s?.objects[0].vcolors).toBeUndefined();
  });
  it("камера з поганим масштабом замінюється типовою", () => {
    expect(parseScene({ v: 1, objects: [], view: { cx: 0, cy: 0, scale: -1 } })?.view.scale).toBe(0.05);
  });
  it("прямі, промені й еліпси не губляться при відновленні", () => {
    const two = [{ x: 0, y: 0 }, { x: 1, y: 1 }];
    const s = parseScene({
      v: 1,
      objects: [
        { id: 1, kind: "line", points: two, color: "#000", born: 0 },
        { id: 2, kind: "ray", points: two, color: "#000", born: 0 },
        { id: 3, kind: "ellipse", points: [...two, { x: 0, y: 2 }], color: "#000", born: 0 },
      ],
    });
    expect(s?.objects.map((o) => o.kind)).toEqual(["line", "ray", "ellipse"]);
  });
  it("метрика зберігається, а погана замінюється типовою", () => {
    expect(parseScene({ v: 1, objects: [], metric: { unit: "m", pixelsPerUnit: 100 } })?.metric).toEqual({ unit: "m", pixelsPerUnit: 100 });
    expect(parseScene({ v: 1, objects: [], metric: { unit: "parsec", pixelsPerUnit: 1 } })?.metric).toEqual(DEFAULT_METRIC);
    expect(parseScene({ v: 1, objects: [] })?.metric).toEqual(DEFAULT_METRIC);
  });
});
