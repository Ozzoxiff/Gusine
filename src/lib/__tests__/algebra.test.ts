import { describe, expect, it } from "vitest";
import { analyze, compile, derivativeExpr } from "../algebra";

const val = (e: string, x = 0, scope?: Record<string, number>, o?: Parameters<typeof compile>[1]) => compile(e, o).fn(x, scope);

describe("вирази: шкільний запис", () => {
  const cases: [string, number, number][] = [
    ["2x+1", 3, 7],
    ["x²", 4, 16],
    ["2(x+1)", 2, 6],
    ["(x+1)(x-1)", 3, 8],
    ["-x^2", 3, -9],
    ["2^3x", 2, 16],
    ["√x", 9, 3],
    ["√(x+7)", 9, 4],
    ["2sinx", 0, 0],
    ["x**2", 5, 25],
    ["lg(1000)", 0, 3],
    ["ln(e)", 0, 1],
    ["tg(pi/4)", 0, 1],
    ["abs(-3)", 0, 3],
    ["3x²-2x+1", 2, 9],
    ["2^-1", 0, 0.5],
    ["x^2^3", 2, 256],
    ["fact(5)", 0, 120],
    ["5×2÷4", 0, 2.5],
    ["1,5+1", 0, 2.5],
  ];
  for (const [expr, x, expected] of cases) {
    it(`${expr} при x=${x} дає ${expected}`, () => {
      expect(val(expr, x)).toBeCloseTo(expected, 9);
    });
  }
});

describe("параметри", () => {
  it("знаходить вільні параметри, але не x, π і e", () => {
    expect(compile("ax^2+bx+c").params).toEqual(["a", "b", "c"]);
    expect(compile("e^x + pi*x").params).toEqual([]);
  });
  it("підставляє значення зі scope", () => {
    expect(val("ax^2+bx+c", 2, { a: 1, b: -3, c: 2 })).toBeCloseTo(0, 9);
  });
  it("багатосимвольні імена працюють лише коли їх оголошено", () => {
    expect(val("x1*x2+y1", 0, { x1: 2, x2: 3, y1: 1 }, { vars: ["x1", "x2", "y1"] })).toBe(7);
  });
  it("без allowParams невідома змінна — помилка", () => {
    expect(() => compile("abc", { allowParams: false })).toThrow();
  });
});

describe("градуси", () => {
  it("sin(30) у градусах = 0.5, дужки збалансовані", () => {
    expect(val("sin(30)", 0, undefined, { deg: true })).toBeCloseTo(0.5, 9);
    expect(val("cos(60)+1", 0, undefined, { deg: true })).toBeCloseTo(1.5, 9);
    expect(val("asin(0.5)", 0, undefined, { deg: true })).toBeCloseTo(30, 9);
  });
});

describe("помилки", () => {
  for (const bad of ["", "2+", "(1+2", "1+2)", "3 $ 4", "sin("]) {
    it(`«${bad}» кидає зрозумілу помилку`, () => {
      expect(() => compile(bad)).toThrow();
    });
  }
});

describe("похідна", () => {
  const cases: [string, string][] = [
    ["x^2", "2x"],
    ["2x^2+3x", "4x + 3"],
    ["e^x", "e^x"],
    ["ax^2+bx+c", "2·a·x + b"],
    ["5", "0"],
  ];
  for (const [expr, expected] of cases) {
    it(`(${expr})′ = ${expected}`, () => {
      expect(derivativeExpr(expr)).toBe(expected);
    });
  }
  it("похідна збігається з числовою різницею", () => {
    for (const e of ["sin(x)*x", "x^3-5x+2", "1/x", "sqrt(x)", "ln(x)", "tg(x)", "(x+1)^3", "x^x"]) {
      const f = compile(e).fn;
      const df = compile(derivativeExpr(e)).fn;
      const x = 1.3;
      const h = 1e-6;
      expect(df(x)).toBeCloseTo((f(x + h) - f(x - h)) / (2 * h), 4);
    }
  });
});

describe("аналіз функції", () => {
  it("x²−4: нулі ±2, мінімум (0; −4)", () => {
    const a = analyze(compile("x^2-4").fn, undefined, -10, 10);
    expect(a.roots).toEqual([-2, 2]);
    expect(a.extrema).toEqual([{ x: 0, y: -4, kind: "min" }]);
    expect(a.y0).toBe(-4);
  });
  it("x³−3x: два екстремуми і три нулі", () => {
    const a = analyze(compile("x^3-3x").fn, undefined, -5, 5);
    expect(a.roots).toHaveLength(3);
    expect(a.extrema.map((e) => e.kind)).toEqual(["max", "min"]);
  });
  it("tg(x) і 1/x не дають хибних екстремумів на розривах", () => {
    expect(analyze(compile("tg(x)").fn, undefined, -4, 4).extrema).toEqual([]);
    expect(analyze(compile("1/x").fn, undefined, -5, 5).roots).toEqual([]);
  });
  it("зсув параметра зсуває нулі", () => {
    const f = compile("x-a").fn;
    expect(analyze(f, { a: 3 }, -10, 10).roots).toEqual([3]);
  });
});
