import { describe, expect, it } from "vitest";
import { RULES, RULES_BY_ID, rulesFor } from "../rules";
import { compile } from "../algebra";

function calc(id: string, values: Record<string, number>) {
  const r = RULES_BY_ID[id];
  const names = r.calc!.inputs.map((i) => i.name);
  return r.calc!.outputs.map((o) => compile(o.expr, { deg: r.calc!.deg, vars: names }).fn(0, values));
}

describe("збірник правил", () => {
  it("id унікальні, у кожного правила є формула", () => {
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
    for (const r of RULES) expect(r.formula.length).toBeGreaterThan(0);
  });

  it("усі вирази калькуляторів компілюються й використовують лише свої входи", () => {
    for (const r of RULES) {
      if (!r.calc) continue;
      const names = r.calc.inputs.map((i) => i.name);
      for (const o of r.calc.outputs) {
        const c = compile(o.expr, { deg: r.calc.deg, vars: names });
        expect(c.params.filter((p) => !names.includes(p))).toEqual([]);
      }
    }
  });

  it("відомі значення", () => {
    expect(calc("heron", { a: 3, b: 4, c: 5 })).toEqual([6, 6]);
    expect(calc("pythag", { a: 3, b: 4 })).toEqual([5]);
    expect(calc("quadratic", { a: 1, b: -3, c: 2 })).toEqual([1, 2, 1]);
    expect(calc("comb", { n: 5, k: 2 })).toEqual([120, 20, 10]);
    expect(calc("regular", { n: 6, a: 2 })[2]).toBeCloseTo(10.3923, 3);
    expect(calc("cos-law", { a: 3, b: 4, C: 90 })[0]).toBeCloseTo(5, 9);
    expect(calc("distance", { x1: 0, y1: 0, x2: 3, y2: 4 })[0]).toBe(5);
    expect(calc("resistors", { R1: 3, R2: 6 })).toEqual([9, 2]);
  });
});

describe("правила для фігури", () => {
  it("для прямокутного трикутника спершу найконкретніші правила", () => {
    const ids = rulesFor(["polygon", "triangle", "right-triangle"], 3).map((r) => r.id);
    expect(ids[0]).toBe("pythag");
    expect(ids).toContain("right-tri");
  });
  it("для квадрата першим іде правило про квадрат, а не паралелограм", () => {
    const tags = ["polygon", "quad", "parallelogram", "rhombus", "rectangle", "square"];
    expect(rulesFor(tags, 1)[0].id).toBe("square");
  });
  it("для функції є правила про похідні", () => {
    expect(rulesFor(["function"], 10).length).toBeGreaterThan(2);
  });
});
