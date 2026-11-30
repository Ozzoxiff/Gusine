/**
 * Ядро алгебри: розбір виразів, швидке обчислення, параметри, похідна, аналіз функції.
 *
 * Підтримується шкільний запис: 2x, 2(x+1), (x+1)(x-1), x², √x, π, tg, ctg, ln, lg,
 * sh, ch, th, ** та ^, ax^2 + bx + c (a, b, c стають параметрами з повзунками).
 * Жодного eval: вираз розбирається в дерево й компілюється в замикання.
 */

export type Scope = Record<string, number>;
export type Fn = (x: number, scope?: Scope) => number;

export type Node =
  | { t: "num"; v: number }
  | { t: "var"; name: string }
  | { t: "neg"; a: Node }
  | { t: "bin"; op: "+" | "-" | "*" | "/" | "^"; a: Node; b: Node }
  | { t: "call"; f: string; a: Node };

export interface Compiled {
  fn: Fn;
  /** вільні параметри (усе, крім x), у порядку появи */
  params: string[];
  ast: Node;
}

export interface CompileOptions {
  /** тригонометрія в градусах */
  deg?: boolean;
  /** дозволити параметри (a, b, k…); інакше невідома змінна — помилка */
  allowParams?: boolean;
  /** імена змінних із кількох символів (x1, R2, d1): без цього «x1» розібралось би як x·1 */
  vars?: string[];
}

/* ───────────── лексер ───────────── */

type Tok =
  | { k: "num"; v: number }
  | { k: "id"; v: string }
  | { k: "fn"; v: string }
  | { k: "op"; v: string };

const FUNCS = [
  "arcsin",
  "arccos",
  "arctan",
  "arctg",
  "deg2rad",
  "rad2deg",
  "asinh",
  "acosh",
  "atanh",
  "sinh",
  "cosh",
  "tanh",
  "asin",
  "acos",
  "atan",
  "sqrt",
  "cbrt",
  "sign",
  "log10",
  "log2",
  "floor",
  "ceil",
  "round",
  "fact",
  "abs",
  "exp",
  "sec",
  "csc",
  "lg",
  "ln",
  "log",
  "sin",
  "cos",
  "tan",
  "tg",
  "cot",
  "ctg",
  "sh",
  "ch",
  "th",
].sort((a, b) => b.length - a.length);

const SUPERSCRIPT: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
};

const isDigit = (c: string) => c >= "0" && c <= "9";
const isLetter = (c: string) => /[A-Za-z_\u0370-\u03ff\u0400-\u04ff]/.test(c);

function tokenize(src: string, vars: string[]): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const named = vars.find((v) => src.startsWith(v, i));
    if (named) {
      out.push({ k: "id", v: named });
      i += named.length;
    } else if (c === " " || c === "\t" || c === "\n") {
      i++;
    } else if (isDigit(c) || (c === "." && isDigit(src[i + 1] ?? ""))) {
      let j = i;
      while (j < src.length && isDigit(src[j])) j++;
      if ((src[j] === "." || src[j] === ",") && isDigit(src[j + 1] ?? "")) {
        j++;
        while (j < src.length && isDigit(src[j])) j++;
      }
      out.push({ k: "num", v: parseFloat(src.slice(i, j).replace(",", ".")) });
      i = j;
    } else if (SUPERSCRIPT[c]) {
      let j = i;
      let digits = "";
      while (j < src.length && SUPERSCRIPT[src[j]]) digits += SUPERSCRIPT[src[j++]];
      out.push({ k: "op", v: "^" }, { k: "num", v: parseInt(digits, 10) });
      i = j;
    } else if (c === "*" && src[i + 1] === "*") {
      out.push({ k: "op", v: "^" });
      i += 2;
    } else if ("+-*/^()".includes(c)) {
      out.push({ k: "op", v: c });
      i++;
    } else if (c === "×" || c === "·" || c === "∙") {
      out.push({ k: "op", v: "*" });
      i++;
    } else if (c === "÷") {
      out.push({ k: "op", v: "/" });
      i++;
    } else if (c === "−" || c === "–" || c === "—") {
      out.push({ k: "op", v: "-" });
      i++;
    } else if (c === "√") {
      out.push({ k: "fn", v: "sqrt" });
      i++;
    } else if (c === "π") {
      out.push({ k: "id", v: "pi" });
      i++;
    } else if (isLetter(c)) {
      let j = i;
      while (j < src.length && isLetter(src[j])) j++;
      splitIdent(src.slice(i, j), out);
      i = j;
    } else {
      throw new Error(`Невідомий символ «${c}»`);
    }
  }
  return out;
}

/** «sinx» → sin x, «ax» → a·x, «xpi» → x·π: ідентифікатор розкладається на функції й однобуквені змінні */
function splitIdent(word: string, out: Tok[]) {
  let rest = word;
  while (rest.length > 0) {
    const fname = FUNCS.find((f) => rest.startsWith(f));
    if (fname) {
      out.push({ k: "fn", v: fname });
      rest = rest.slice(fname.length);
    } else if (rest.startsWith("pi")) {
      out.push({ k: "id", v: "pi" });
      rest = rest.slice(2);
    } else {
      const ch = rest[0] === "X" ? "x" : rest[0];
      out.push({ k: "id", v: ch });
      rest = rest.slice(1);
    }
  }
}

/* ───────────── парсер ───────────── */

class Parser {
  private i = 0;
  readonly params: string[] = [];

  constructor(
    private toks: Tok[],
    private allowParams: boolean
  ) {}

  parse(): Node {
    if (this.toks.length === 0) throw new Error("Введіть вираз");
    const n = this.expr();
    if (this.i < this.toks.length) {
      throw new Error(`Зайвий символ «${this.show(this.toks[this.i])}»`);
    }
    return n;
  }

  private show(t: Tok) {
    return t.k === "num" ? String(t.v) : t.v;
  }

  private peek(): Tok | undefined {
    return this.toks[this.i];
  }

  private isOp(v: string) {
    const t = this.peek();
    return t !== undefined && t.k === "op" && t.v === v;
  }

  private expr(): Node {
    let left = this.term();
    for (;;) {
      if (this.isOp("+")) {
        this.i++;
        left = { t: "bin", op: "+", a: left, b: this.term() };
      } else if (this.isOp("-")) {
        this.i++;
        left = { t: "bin", op: "-", a: left, b: this.term() };
      } else return left;
    }
  }

  private startsPrimary(t: Tok | undefined) {
    return (
      t !== undefined &&
      (t.k === "num" || t.k === "id" || t.k === "fn" || (t.k === "op" && t.v === "("))
    );
  }

  private term(): Node {
    let left = this.unary();
    for (;;) {
      if (this.isOp("*")) {
        this.i++;
        left = { t: "bin", op: "*", a: left, b: this.unary() };
      } else if (this.isOp("/")) {
        this.i++;
        left = { t: "bin", op: "/", a: left, b: this.unary() };
      } else if (this.startsPrimary(this.peek())) {
        left = { t: "bin", op: "*", a: left, b: this.unary() };
      } else return left;
    }
  }

  private unary(): Node {
    if (this.isOp("-")) {
      this.i++;
      return { t: "neg", a: this.unary() };
    }
    if (this.isOp("+")) {
      this.i++;
      return this.unary();
    }
    return this.power();
  }

  private power(): Node {
    const base = this.primary();
    if (this.isOp("^")) {
      this.i++;
      return { t: "bin", op: "^", a: base, b: this.unary() };
    }
    return base;
  }

  private primary(): Node {
    const t = this.peek();
    if (!t) throw new Error("Вираз обірвано: очікується число, змінна або дужка");
    this.i++;

    if (t.k === "num") return { t: "num", v: t.v };

    if (t.k === "id") {
      if (t.v === "pi" || t.v === "e") return { t: "var", name: t.v };
      if (t.v !== "x") {
        if (!this.allowParams) throw new Error(`Невідома змінна «${t.v}»`);
        if (!this.params.includes(t.v)) this.params.push(t.v);
      }
      return { t: "var", name: t.v };
    }

    if (t.k === "fn") {
      if (this.isOp("(")) {
        this.i++;
        const a = this.expr();
        this.expectClose();
        return { t: "call", f: t.v, a };
      }
      return { t: "call", f: t.v, a: this.power() };
    }

    if (t.v === "(") {
      const a = this.expr();
      this.expectClose();
      return a;
    }

    throw new Error(`Несподіваний символ «${t.v}»`);
  }

  private expectClose() {
    if (!this.isOp(")")) throw new Error("Бракує закриваючої дужки «)»");
    this.i++;
  }
}

/* ───────────── компіляція ───────────── */

const D = Math.PI / 180;

function factorial(n: number): number {
  if (n < 0 || !Number.isInteger(n) || n > 170) return NaN;
  let r = 1;
  for (let k = 2; k <= n; k++) r *= k;
  return r;
}

export function callFn(name: string, deg: boolean): (v: number) => number {
  switch (name) {
    case "sin":
      return deg ? (v) => Math.sin(v * D) : Math.sin;
    case "cos":
      return deg ? (v) => Math.cos(v * D) : Math.cos;
    case "tan":
    case "tg":
      return deg ? (v) => Math.tan(v * D) : Math.tan;
    case "cot":
    case "ctg":
      return deg ? (v) => 1 / Math.tan(v * D) : (v) => 1 / Math.tan(v);
    case "sec":
      return deg ? (v) => 1 / Math.cos(v * D) : (v) => 1 / Math.cos(v);
    case "csc":
      return deg ? (v) => 1 / Math.sin(v * D) : (v) => 1 / Math.sin(v);
    case "asin":
    case "arcsin":
      return deg ? (v) => Math.asin(v) / D : Math.asin;
    case "acos":
    case "arccos":
      return deg ? (v) => Math.acos(v) / D : Math.acos;
    case "atan":
    case "arctan":
    case "arctg":
      return deg ? (v) => Math.atan(v) / D : Math.atan;
    case "sinh":
    case "sh":
      return Math.sinh;
    case "cosh":
    case "ch":
      return Math.cosh;
    case "tanh":
    case "th":
      return Math.tanh;
    case "asinh":
      return Math.asinh;
    case "acosh":
      return Math.acosh;
    case "atanh":
      return Math.atanh;
    case "sqrt":
      return Math.sqrt;
    case "cbrt":
      return Math.cbrt;
    case "abs":
      return Math.abs;
    case "exp":
      return Math.exp;
    case "ln":
    case "log":
      return Math.log;
    case "lg":
    case "log10":
      return Math.log10;
    case "log2":
      return Math.log2;
    case "floor":
      return Math.floor;
    case "ceil":
      return Math.ceil;
    case "round":
      return Math.round;
    case "sign":
      return Math.sign;
    case "fact":
      return factorial;
    case "deg2rad":
      return (v) => v * D;
    case "rad2deg":
      return (v) => v / D;
  }
  throw new Error(`Невідома функція «${name}»`);
}

function build(n: Node, deg: boolean): Fn {
  switch (n.t) {
    case "num": {
      const v = n.v;
      return () => v;
    }
    case "var": {
      if (n.name === "x") return (x) => x;
      if (n.name === "pi") return () => Math.PI;
      if (n.name === "e") return () => Math.E;
      const name = n.name;
      return (_x, s) => (s && name in s ? s[name] : 1);
    }
    case "neg": {
      const a = build(n.a, deg);
      return (x, s) => -a(x, s);
    }
    case "call": {
      const f = callFn(n.f, deg);
      const a = build(n.a, deg);
      return (x, s) => f(a(x, s));
    }
    case "bin": {
      const a = build(n.a, deg);
      const b = build(n.b, deg);
      switch (n.op) {
        case "+":
          return (x, s) => a(x, s) + b(x, s);
        case "-":
          return (x, s) => a(x, s) - b(x, s);
        case "*":
          return (x, s) => a(x, s) * b(x, s);
        case "/":
          return (x, s) => a(x, s) / b(x, s);
        case "^":
          return (x, s) => Math.pow(a(x, s), b(x, s));
      }
    }
  }
}

const cache = new Map<string, Compiled>();

/** Розбирає й компілює вираз (з кешем). Кидає Error з українським повідомленням. */
export function compile(expr: string, opts: CompileOptions = {}): Compiled {
  const deg = !!opts.deg;
  const allowParams = opts.allowParams !== false;
  const vars = [...(opts.vars ?? [])]
    .filter((v) => v.length > 1)
    .sort((a, b) => b.length - a.length);
  const key = `${deg ? 1 : 0}${allowParams ? 1 : 0}${vars.join(",")}|${expr}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const parser = new Parser(tokenize(expr, vars), allowParams);
  const ast = parser.parse();
  const compiled: Compiled = { fn: build(ast, deg), params: parser.params, ast };
  if (cache.size > 300) cache.clear();
  cache.set(key, compiled);
  return compiled;
}

/* ───────────── символьна похідна ───────────── */

const num = (v: number): Node => ({ t: "num", v });
const bin = (op: "+" | "-" | "*" | "/" | "^", a: Node, b: Node): Node => ({ t: "bin", op, a, b });
const neg = (a: Node): Node => ({ t: "neg", a });
const call = (f: string, a: Node): Node => ({ t: "call", f, a });

function hasX(n: Node): boolean {
  switch (n.t) {
    case "num":
      return false;
    case "var":
      return n.name === "x";
    case "neg":
      return hasX(n.a);
    case "call":
      return hasX(n.a);
    case "bin":
      return hasX(n.a) || hasX(n.b);
  }
}

function d(n: Node): Node {
  switch (n.t) {
    case "num":
      return num(0);
    case "var":
      return num(n.name === "x" ? 1 : 0);
    case "neg":
      return neg(d(n.a));
    case "bin": {
      const { a, b } = n;
      switch (n.op) {
        case "+":
          return bin("+", d(a), d(b));
        case "-":
          return bin("-", d(a), d(b));
        case "*":
          return bin("+", bin("*", d(a), b), bin("*", a, d(b)));
        case "/":
          return bin("/", bin("-", bin("*", d(a), b), bin("*", a, d(b))), bin("^", b, num(2)));
        case "^":
          if (!hasX(b)) return bin("*", bin("*", b, bin("^", a, bin("-", b, num(1)))), d(a));
          if (!hasX(a)) return bin("*", bin("*", n, call("ln", a)), d(b));
          return bin(
            "*",
            n,
            bin("+", bin("*", d(b), call("ln", a)), bin("/", bin("*", b, d(a)), a))
          );
      }
      return num(0);
    }
    case "call": {
      const u = n.a;
      const du = d(u);
      let outer: Node;
      switch (n.f) {
        case "sin":
          outer = call("cos", u);
          break;
        case "cos":
          outer = neg(call("sin", u));
          break;
        case "tan":
        case "tg":
          outer = bin("/", num(1), bin("^", call("cos", u), num(2)));
          break;
        case "cot":
        case "ctg":
          outer = neg(bin("/", num(1), bin("^", call("sin", u), num(2))));
          break;
        case "sec":
          outer = bin("*", call("tan", u), call("sec", u));
          break;
        case "csc":
          outer = neg(bin("*", call("cot", u), call("csc", u)));
          break;
        case "asin":
        case "arcsin":
          outer = bin("/", num(1), call("sqrt", bin("-", num(1), bin("^", u, num(2)))));
          break;
        case "acos":
        case "arccos":
          outer = neg(bin("/", num(1), call("sqrt", bin("-", num(1), bin("^", u, num(2))))));
          break;
        case "atan":
        case "arctan":
        case "arctg":
          outer = bin("/", num(1), bin("+", num(1), bin("^", u, num(2))));
          break;
        case "sqrt":
          outer = bin("/", num(1), bin("*", num(2), call("sqrt", u)));
          break;
        case "cbrt":
          outer = bin("/", num(1), bin("*", num(3), bin("^", call("cbrt", u), num(2))));
          break;
        case "abs":
          outer = call("sign", u);
          break;
        case "exp":
          outer = call("exp", u);
          break;
        case "ln":
        case "log":
          outer = bin("/", num(1), u);
          break;
        case "lg":
        case "log10":
          outer = bin("/", num(1), bin("*", u, num(Math.LN10)));
          break;
        case "log2":
          outer = bin("/", num(1), bin("*", u, num(Math.LN2)));
          break;
        case "sinh":
        case "sh":
          outer = call("cosh", u);
          break;
        case "cosh":
        case "ch":
          outer = call("sinh", u);
          break;
        case "tanh":
        case "th":
          outer = bin("/", num(1), bin("^", call("cosh", u), num(2)));
          break;
        case "asinh":
          outer = bin("/", num(1), call("sqrt", bin("+", bin("^", u, num(2)), num(1))));
          break;
        case "acosh":
          outer = bin("/", num(1), call("sqrt", bin("-", bin("^", u, num(2)), num(1))));
          break;
        case "atanh":
          outer = bin("/", num(1), bin("-", num(1), bin("^", u, num(2))));
          break;
        case "deg2rad":
          outer = num(D);
          break;
        case "rad2deg":
          outer = num(1 / D);
          break;
        default:
          outer = num(0);
      }
      return bin("*", outer, du);
    }
  }
}

const isNum = (n: Node, v: number) => n.t === "num" && n.v === v;

function simp(n: Node): Node {
  switch (n.t) {
    case "num":
    case "var":
      return n;
    case "neg": {
      const a = simp(n.a);
      if (a.t === "num") return num(-a.v);
      if (a.t === "neg") return a.a;
      return neg(a);
    }
    case "call": {
      const a = simp(n.a);
      if ((n.f === "ln" || n.f === "log") && a.t === "var" && a.name === "e") return num(1);
      return call(n.f, a);
    }
    case "bin": {
      const a = simp(n.a);
      const b = simp(n.b);
      if (a.t === "num" && b.t === "num") {
        const v =
          n.op === "+"
            ? a.v + b.v
            : n.op === "-"
              ? a.v - b.v
              : n.op === "*"
                ? a.v * b.v
                : n.op === "/"
                  ? a.v / b.v
                  : Math.pow(a.v, b.v);
        if (Number.isFinite(v) && (Number.isInteger(v) || n.op !== "/")) return num(v);
        if (Number.isFinite(v) && n.op === "/") return bin("/", a, b);
      }
      switch (n.op) {
        case "+":
          if (isNum(a, 0)) return b;
          if (isNum(b, 0)) return a;
          if (b.t === "neg") return simp(bin("-", a, b.a));
          if (a.t === "neg") return simp(bin("-", b, a.a));
          break;
        case "-":
          if (isNum(b, 0)) return a;
          if (isNum(a, 0)) return simp(neg(b));
          if (b.t === "neg") return simp(bin("+", a, b.a));
          break;
        case "*":
          if (isNum(a, 0) || isNum(b, 0)) return num(0);
          if (isNum(a, 1)) return b;
          if (isNum(b, 1)) return a;
          if (isNum(a, -1)) return simp(neg(b));
          if (isNum(b, -1)) return simp(neg(a));
          if (a.t === "neg") return simp(neg(bin("*", a.a, b)));
          if (b.t === "neg") return simp(neg(bin("*", a, b.a)));
          if (b.t === "num" && a.t !== "num") return simp(bin("*", b, a));
          if (a.t === "num" && b.t === "bin" && b.op === "*" && b.a.t === "num") {
            return simp(bin("*", num(a.v * b.a.v), b.b));
          }
          if (a.t !== "num" && b.t === "bin" && b.op === "*" && b.a.t === "num") {
            return simp(bin("*", b.a, bin("*", a, b.b)));
          }
          break;
        case "/":
          if (isNum(a, 0)) return num(0);
          if (isNum(b, 1)) return a;
          if (JSON.stringify(a) === JSON.stringify(b)) return num(1);
          break;
        case "^":
          if (isNum(b, 0)) return num(1);
          if (isNum(b, 1)) return a;
          break;
      }
      return bin(n.op, a, b);
    }
  }
}

const fmtNum = (v: number) => {
  if (Number.isInteger(v)) return String(v);
  return String(Number(v.toPrecision(6)));
};

function prec(n: Node): number {
  switch (n.t) {
    case "num":
      return n.v < 0 ? 3 : 5;
    case "var":
      return 5;
    case "call":
      return 5;
    case "neg":
      return 3;
    case "bin":
      return n.op === "+" || n.op === "-" ? 1 : n.op === "*" || n.op === "/" ? 2 : 4;
  }
}

function pr(n: Node, min = 0): string {
  const s = print(n);
  return prec(n) < min ? `(${s})` : s;
}

function print(n: Node): string {
  switch (n.t) {
    case "num":
      return fmtNum(n.v);
    case "var":
      return n.name;
    case "call":
      return `${n.f}(${print(n.a)})`;
    case "neg":
      return `-${pr(n.a, 4)}`;
    case "bin": {
      const { a, b } = n;
      switch (n.op) {
        case "+":
          return `${pr(a, 1)} + ${pr(b, 2)}`;
        case "-":
          return `${pr(a, 1)} - ${pr(b, 2)}`;
        case "*": {
          const implicit =
            a.t === "num" &&
            a.v >= 0 &&
            (b.t === "var" || b.t === "call" || (b.t === "bin" && b.op === "^" && b.a.t === "var"));
          return implicit ? `${print(a)}${print(b)}` : `${pr(a, 2)}·${pr(b, 2)}`;
        }
        case "/":
          return `${pr(a, 2)}/${pr(b, 4)}`;
        case "^":
          return `${pr(a, 5)}^${pr(b, 5)}`;
      }
    }
  }
}

/** Похідна за x у вигляді рядка, наприклад "2x^2 + 3x" → "4x + 3" */
export function derivativeExpr(expr: string): string {
  const { ast } = compile(expr);
  let out = d(ast);
  for (let i = 0; i < 4; i++) out = simp(out);
  return print(out);
}

/* ───────────── аналіз функції ───────────── */

export interface FnAnalysis {
  roots: number[];
  extrema: { x: number; y: number; kind: "min" | "max" }[];
  y0: number | null;
}

const clean = (v: number) => {
  const r = Number(v.toFixed(6));
  return r === 0 ? 0 : r;
};

export function analyze(
  fn: Fn,
  scope: Scope | undefined,
  xmin: number,
  xmax: number,
  n = 900
): FnAnalysis {
  const step = (xmax - xmin) / n;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= n; i++) {
    const x = xmin + i * step;
    xs.push(x);
    ys.push(fn(x, scope));
  }

  let lo = Infinity;
  let hi = -Infinity;
  for (const y of ys) {
    if (Number.isFinite(y)) {
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
  }
  const range = Number.isFinite(hi - lo) ? hi - lo : 0;

  const roots: number[] = [];
  const addRoot = (x: number) => {
    if (!roots.some((r) => Math.abs(r - x) < Math.abs(step) * 0.5)) roots.push(x);
  };
  for (let i = 0; i < n; i++) {
    const y0 = ys[i];
    const y1 = ys[i + 1];
    if (!Number.isFinite(y0) || !Number.isFinite(y1)) continue;
    if (y0 === 0) {
      addRoot(xs[i]);
    } else if (y0 * y1 < 0) {
      let a = xs[i];
      let b = xs[i + 1];
      let fa = y0;
      for (let k = 0; k < 60; k++) {
        const m = (a + b) / 2;
        const fm = fn(m, scope);
        if (!Number.isFinite(fm)) break;
        if (fa * fm <= 0) b = m;
        else {
          a = m;
          fa = fm;
        }
      }
      const x = (a + b) / 2;
      if (Math.abs(fn(x, scope)) < 1e-4) addRoot(x);
    }
  }

  const extrema: FnAnalysis["extrema"] = [];
  for (let i = 1; i < n; i++) {
    const dl = ys[i] - ys[i - 1];
    const dr = ys[i + 1] - ys[i];
    if (!Number.isFinite(dl) || !Number.isFinite(dr)) continue;
    const isMax = dl > 1e-12 && dr < -1e-12;
    const isMin = dl < -1e-12 && dr > 1e-12;
    if (!isMax && !isMin) continue;

    let a = xs[i - 1];
    let b = xs[i + 1];
    const sgn = isMax ? 1 : -1;
    for (let k = 0; k < 60; k++) {
      const m1 = a + (b - a) / 3;
      const m2 = b - (b - a) / 3;
      if (sgn * fn(m1, scope) < sgn * fn(m2, scope)) a = m1;
      else b = m2;
    }
    const x = (a + b) / 2;
    const y = fn(x, scope);
    if (!Number.isFinite(y)) continue;
    const jump = Math.max(Math.abs(ys[i - 1] - y), Math.abs(ys[i + 1] - y));
    if (range > 0 && jump > 0.2 * range) continue;
    extrema.push({ x, y, kind: isMax ? "max" : "min" });
  }

  const y0 = fn(0, scope);
  return {
    roots: roots.slice(0, 8).map(clean),
    extrema: extrema.slice(0, 8).map((e) => ({ ...e, x: clean(e.x), y: clean(e.y) })),
    y0: Number.isFinite(y0) ? clean(y0) : null,
  };
}