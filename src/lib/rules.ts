/**
 * Збірник правил і формул як ДАНІ. Один запис = одне правило:
 * формула, коментар, до яких фігур належить (applies) і маленький калькулятор (calc).
 * Додати правило означає дописати запис, жодного нового інтерфейсу не треба.
 */

export type RuleCategory = "algebra" | "geometry" | "trig" | "calculus" | "physics";

export interface RuleCalc {
  /** name — ім'я змінної у виразах (може бути x1, R2, α); label — як показати */
  inputs: { name: string; label: string }[];
  outputs: { label: string; expr: string }[];
  /** тригонометрія у виразах у градусах */
  deg?: boolean;
}

export interface Rule {
  id: string;
  category: RuleCategory;
  title: string;
  formula: string[];
  note?: string;
  /** теги фігур/об'єктів, до яких правило стосується (див. tagsOf у geometry.ts) */
  applies?: string[];
  calc?: RuleCalc;
}

export const RULE_CATEGORIES: { id: RuleCategory; label: string }[] = [
  { id: "algebra", label: "Алгебра" },
  { id: "geometry", label: "Геометрія" },
  { id: "trig", label: "Тригонометрія" },
  { id: "calculus", label: "Похідні й інтеграли" },
  { id: "physics", label: "Фізика" },
];

const inp = (...names: string[]) => names.map((n) => ({ name: n, label: n }));

/** Півпериметр і площа трикутника за Героном як текст виразу */
const P3 = "((a+b+c)/2)";
const S3 = `sqrt(${P3}*(${P3}-a)*(${P3}-b)*(${P3}-c))`;

export const RULES: Rule[] = [
  /* ───────────── алгебра ───────────── */
  {
    id: "sq-sum", category: "algebra", title: "Квадрат суми й різниці",
    formula: ["(a + b)² = a² + 2ab + b²", "(a − b)² = a² − 2ab + b²"],
    note: "Корисне наслідок: a² + b² = (a + b)² − 2ab.",
  },
  {
    id: "diff-sq", category: "algebra", title: "Різниця квадратів",
    formula: ["a² − b² = (a − b)(a + b)"],
  },
  {
    id: "cubes", category: "algebra", title: "Куби",
    formula: [
      "(a + b)³ = a³ + 3a²b + 3ab² + b³",
      "(a − b)³ = a³ − 3a²b + 3ab² − b³",
      "a³ + b³ = (a + b)(a² − ab + b²)",
      "a³ − b³ = (a − b)(a² + ab + b²)",
    ],
  },
  {
    id: "powers", category: "algebra", title: "Властивості степенів",
    formula: ["aᵐ · aⁿ = aᵐ⁺ⁿ", "aᵐ / aⁿ = aᵐ⁻ⁿ", "(aᵐ)ⁿ = aᵐⁿ", "(ab)ⁿ = aⁿ · bⁿ", "a⁻ⁿ = 1 / aⁿ", "a⁰ = 1, a ≠ 0"],
  },
  {
    id: "roots", category: "algebra", title: "Властивості коренів",
    formula: ["√(ab) = √a · √b, a, b ≥ 0", "√(a/b) = √a / √b, a ≥ 0, b > 0", "ⁿ√a = a^(1/n)", "√(a²) = |a|"],
  },
  {
    id: "quadratic", category: "algebra", title: "Квадратне рівняння",
    formula: ["ax² + bx + c = 0, a ≠ 0", "D = b² − 4ac", "x₁,₂ = (−b ± √D) / (2a)"],
    note: "D > 0: два корені. D = 0: один корінь. D < 0: дійсних коренів немає.",
    applies: ["function"],
    calc: {
      inputs: inp("a", "b", "c"),
      outputs: [
        { label: "D", expr: "b^2-4*a*c" },
        { label: "x₁", expr: "(-b+sqrt(b^2-4*a*c))/(2*a)" },
        { label: "x₂", expr: "(-b-sqrt(b^2-4*a*c))/(2*a)" },
      ],
    },
  },
  {
    id: "vieta", category: "algebra", title: "Теорема Вієта",
    formula: ["x₁ + x₂ = −b / a", "x₁ · x₂ = c / a"],
    calc: { inputs: inp("a", "b", "c"), outputs: [{ label: "x₁ + x₂", expr: "-b/a" }, { label: "x₁ · x₂", expr: "c/a" }] },
  },
  {
    id: "vertex", category: "algebra", title: "Вершина параболи",
    formula: ["y = ax² + bx + c", "x₀ = −b / (2a)", "y₀ = c − b² / (4a)"],
    applies: ["function"],
    calc: {
      inputs: inp("a", "b", "c"),
      outputs: [{ label: "x₀", expr: "-b/(2*a)" }, { label: "y₀", expr: "c-b^2/(4*a)" }],
    },
  },
  {
    id: "trinomial", category: "algebra", title: "Розклад квадратного тричлена",
    formula: ["ax² + bx + c = a(x − x₁)(x − x₂)"],
    note: "x₁ і x₂ — корені рівняння ax² + bx + c = 0.",
  },
  {
    id: "arith", category: "algebra", title: "Арифметична прогресія",
    formula: ["aₙ = a₁ + (n − 1)d", "Sₙ = (2a₁ + (n − 1)d) · n / 2"],
    calc: {
      inputs: inp("a1", "d", "n"),
      outputs: [{ label: "aₙ", expr: "a1+(n-1)*d" }, { label: "Sₙ", expr: "(2*a1+(n-1)*d)*n/2" }],
    },
  },
  {
    id: "geom", category: "algebra", title: "Геометрична прогресія",
    formula: ["bₙ = b₁ · qⁿ⁻¹", "Sₙ = b₁(qⁿ − 1) / (q − 1), q ≠ 1", "S = b₁ / (1 − q), |q| < 1"],
    calc: {
      inputs: inp("b1", "q", "n"),
      outputs: [{ label: "bₙ", expr: "b1*q^(n-1)" }, { label: "Sₙ", expr: "b1*(q^n-1)/(q-1)" }],
    },
  },
  {
    id: "logs", category: "algebra", title: "Логарифми",
    formula: [
      "a^(log_a b) = b",
      "log_a(bc) = log_a b + log_a c",
      "log_a(b/c) = log_a b − log_a c",
      "log_a bᵏ = k · log_a b",
      "log_a b = log_c b / log_c a",
    ],
    note: "Умови: a > 0, a ≠ 1, b > 0.",
  },
  {
    id: "abs", category: "algebra", title: "Модуль",
    formula: [
      "|a| = a, якщо a ≥ 0; |a| = −a, якщо a < 0",
      "|ab| = |a| · |b|",
      "|a + b| ≤ |a| + |b|",
      "|x| < a ⇔ −a < x < a",
      "|x| > a ⇔ x < −a або x > a",
    ],
  },
  {
    id: "percent", category: "algebra", title: "Відсотки й пропорція",
    formula: ["p% від N = N · p / 100", "a / b = c / d ⇒ a · d = b · c"],
    calc: {
      inputs: inp("N", "p"),
      outputs: [{ label: "p% від N", expr: "N*p/100" }, { label: "N + p%", expr: "N*(1+p/100)" }],
    },
  },
  {
    id: "comb", category: "algebra", title: "Комбінаторика",
    formula: ["Pₙ = n!", "Aₙᵏ = n! / (n − k)!", "Cₙᵏ = n! / (k! · (n − k)!)"],
    calc: {
      inputs: inp("n", "k"),
      outputs: [
        { label: "Pₙ", expr: "fact(n)" },
        { label: "Aₙᵏ", expr: "fact(n)/fact(n-k)" },
        { label: "Cₙᵏ", expr: "fact(n)/(fact(k)*fact(n-k))" },
      ],
    },
  },

  /* ───────────── геометрія: трикутники ───────────── */
  {
    id: "tri-angles", category: "geometry", title: "Сума кутів трикутника",
    formula: ["∠A + ∠B + ∠C = 180°"],
    note: "Зовнішній кут дорівнює сумі двох внутрішніх кутів, не суміжних з ним.",
    applies: ["triangle"],
    calc: { inputs: inp("A", "B"), outputs: [{ label: "∠C", expr: "180-A-B" }] },
  },
  {
    id: "tri-ineq", category: "geometry", title: "Нерівність трикутника",
    formula: ["a + b > c,  a + c > b,  b + c > a"],
    note: "Трикутник існує, якщо кожна сторона менша за суму двох інших.",
    applies: ["triangle"],
  },
  {
    id: "tri-area-h", category: "geometry", title: "Площа трикутника: основа й висота",
    formula: ["S = ½ · a · h"],
    applies: ["triangle"],
    calc: { inputs: inp("a", "h"), outputs: [{ label: "S", expr: "a*h/2" }] },
  },
  {
    id: "tri-area-sin", category: "geometry", title: "Площа трикутника: дві сторони й кут",
    formula: ["S = ½ · a · b · sin C"],
    applies: ["triangle"],
    calc: { inputs: inp("a", "b", "C"), deg: true, outputs: [{ label: "S", expr: "a*b*sin(C)/2" }] },
  },
  {
    id: "heron", category: "geometry", title: "Формула Герона",
    formula: ["p = (a + b + c) / 2", "S = √(p(p − a)(p − b)(p − c))"],
    applies: ["triangle"],
    calc: { inputs: inp("a", "b", "c"), outputs: [{ label: "p", expr: P3 }, { label: "S", expr: S3 }] },
  },
  {
    id: "pythag", category: "geometry", title: "Теорема Піфагора",
    formula: ["a² + b² = c²", "c — гіпотенуза, a і b — катети"],
    applies: ["right-triangle"],
    calc: { inputs: inp("a", "b"), outputs: [{ label: "c", expr: "sqrt(a^2+b^2)" }] },
  },
  {
    id: "pythag-leg", category: "geometry", title: "Катет за гіпотенузою й катетом",
    formula: ["b = √(c² − a²)"],
    applies: ["right-triangle"],
    calc: { inputs: inp("c", "a"), outputs: [{ label: "b", expr: "sqrt(c^2-a^2)" }] },
  },
  {
    id: "right-tri", category: "geometry", title: "Прямокутний трикутник",
    formula: [
      "sin α = протилежний катет / гіпотенуза",
      "cos α = прилеглий катет / гіпотенуза",
      "tg α = протилежний катет / прилеглий катет",
      "h = ab / c — висота до гіпотенузи",
      "R = c / 2,  r = (a + b − c) / 2",
    ],
    applies: ["right-triangle"],
    calc: {
      inputs: inp("a", "b"),
      outputs: [
        { label: "c", expr: "sqrt(a^2+b^2)" },
        { label: "h", expr: "a*b/sqrt(a^2+b^2)" },
        { label: "R", expr: "sqrt(a^2+b^2)/2" },
        { label: "r", expr: "(a+b-sqrt(a^2+b^2))/2" },
      ],
    },
  },
  {
    id: "cos-law", category: "geometry", title: "Теорема косинусів",
    formula: ["c² = a² + b² − 2ab · cos C", "cos C = (a² + b² − c²) / (2ab)"],
    applies: ["triangle"],
    calc: { inputs: inp("a", "b", "C"), deg: true, outputs: [{ label: "c", expr: "sqrt(a^2+b^2-2*a*b*cos(C))" }] },
  },
  {
    id: "sin-law", category: "geometry", title: "Теорема синусів",
    formula: ["a / sin A = b / sin B = c / sin C = 2R"],
    applies: ["triangle"],
    calc: { inputs: inp("a", "A"), deg: true, outputs: [{ label: "2R", expr: "a/sin(A)" }, { label: "R", expr: "a/(2*sin(A))" }] },
  },
  {
    id: "circles-tri", category: "geometry", title: "Вписане й описане кола трикутника",
    formula: ["r = S / p", "R = abc / (4S)"],
    applies: ["triangle"],
    calc: {
      inputs: inp("a", "b", "c"),
      outputs: [{ label: "r", expr: `${S3}/${P3}` }, { label: "R", expr: `a*b*c/(4*${S3})` }],
    },
  },
  {
    id: "median", category: "geometry", title: "Медіана трикутника",
    formula: ["mₐ = ½ · √(2b² + 2c² − a²)", "Медіани перетинаються в одній точці й діляться нею у відношенні 2 : 1"],
    applies: ["triangle"],
    calc: { inputs: inp("a", "b", "c"), outputs: [{ label: "mₐ", expr: "sqrt(2*b^2+2*c^2-a^2)/2" }] },
  },
  {
    id: "equilateral", category: "geometry", title: "Рівносторонній трикутник",
    formula: ["S = a²√3 / 4", "h = a√3 / 2", "R = a / √3,  r = a / (2√3)"],
    applies: ["equilateral"],
    calc: {
      inputs: inp("a"),
      outputs: [
        { label: "S", expr: "a^2*sqrt(3)/4" },
        { label: "h", expr: "a*sqrt(3)/2" },
        { label: "R", expr: "a/sqrt(3)" },
        { label: "r", expr: "a/(2*sqrt(3))" },
      ],
    },
  },
  {
    id: "isosceles", category: "geometry", title: "Рівнобедрений трикутник",
    formula: ["Кути при основі рівні", "Висота, медіана й бісектриса до основи збігаються"],
    applies: ["isosceles"],
  },
  {
    id: "congruence", category: "geometry", title: "Ознаки рівності трикутників",
    formula: ["за двома сторонами й кутом між ними", "за стороною й двома прилеглими кутами", "за трьома сторонами"],
    applies: ["triangle"],
  },
  {
    id: "similar", category: "geometry", title: "Подібні трикутники",
    formula: ["Відношення сторін: k = a₁ / a₂", "Відношення периметрів = k", "Відношення площ = k²"],
    applies: ["triangle"],
  },

  /* ───────────── геометрія: чотирикутники й многокутники ───────────── */
  {
    id: "rect", category: "geometry", title: "Прямокутник",
    formula: ["S = a · b", "P = 2(a + b)", "d = √(a² + b²)"],
    applies: ["rectangle"],
    calc: {
      inputs: inp("a", "b"),
      outputs: [{ label: "S", expr: "a*b" }, { label: "P", expr: "2*(a+b)" }, { label: "d", expr: "sqrt(a^2+b^2)" }],
    },
  },
  {
    id: "square", category: "geometry", title: "Квадрат",
    formula: ["S = a²", "P = 4a", "d = a√2"],
    applies: ["square"],
    calc: {
      inputs: inp("a"),
      outputs: [{ label: "S", expr: "a^2" }, { label: "P", expr: "4*a" }, { label: "d", expr: "a*sqrt(2)" }],
    },
  },
  {
    id: "parallelogram", category: "geometry", title: "Паралелограм",
    formula: ["S = a · h = a · b · sin α", "P = 2(a + b)", "d₁² + d₂² = 2(a² + b²)"],
    applies: ["parallelogram"],
    calc: { inputs: inp("a", "b", "h"), outputs: [{ label: "S", expr: "a*h" }, { label: "P", expr: "2*(a+b)" }] },
  },
  {
    id: "rhombus", category: "geometry", title: "Ромб",
    formula: ["S = d₁ · d₂ / 2 = a² · sin α", "P = 4a", "Діагоналі перпендикулярні й діляться навпіл", "a = ½ · √(d₁² + d₂²)"],
    applies: ["rhombus"],
    calc: {
      inputs: inp("d1", "d2"),
      outputs: [
        { label: "S", expr: "d1*d2/2" },
        { label: "a", expr: "sqrt(d1^2+d2^2)/2" },
        { label: "P", expr: "2*sqrt(d1^2+d2^2)" },
      ],
    },
  },
  {
    id: "trapezoid", category: "geometry", title: "Трапеція",
    formula: ["S = (a + b) / 2 · h", "Середня лінія m = (a + b) / 2"],
    applies: ["trapezoid"],
    calc: { inputs: inp("a", "b", "h"), outputs: [{ label: "S", expr: "(a+b)/2*h" }, { label: "m", expr: "(a+b)/2" }] },
  },
  {
    id: "kite", category: "geometry", title: "Дельтоїд",
    formula: ["S = d₁ · d₂ / 2", "Діагоналі перпендикулярні"],
    applies: ["kite"],
    calc: { inputs: inp("d1", "d2"), outputs: [{ label: "S", expr: "d1*d2/2" }] },
  },
  {
    id: "poly-angles", category: "geometry", title: "Кути многокутника",
    formula: ["Сума кутів n-кутника = (n − 2) · 180°", "Кут правильного n-кутника = (n − 2) · 180° / n"],
    applies: ["polygon"],
    calc: { inputs: inp("n"), outputs: [{ label: "Сума", expr: "(n-2)*180" }, { label: "Кут", expr: "(n-2)*180/n" }] },
  },
  {
    id: "regular", category: "geometry", title: "Правильний многокутник",
    formula: ["R = a / (2 sin(180°/n))", "r = a / (2 tg(180°/n))", "S = n · a² / (4 tg(180°/n))"],
    applies: ["regular"],
    calc: {
      inputs: inp("n", "a"), deg: true,
      outputs: [
        { label: "R", expr: "a/(2*sin(180/n))" },
        { label: "r", expr: "a/(2*tan(180/n))" },
        { label: "S", expr: "n*a^2/(4*tan(180/n))" },
      ],
    },
  },
  {
    id: "cyclic", category: "geometry", title: "Вписані й описані чотирикутники",
    formula: ["Вписаний: суми протилежних кутів = 180°", "Описаний: суми протилежних сторін рівні"],
    applies: ["quad"],
  },

  /* ───────────── геометрія: коло ───────────── */
  {
    id: "circle", category: "geometry", title: "Коло й круг",
    formula: ["C = 2πr", "S = πr²", "d = 2r"],
    applies: ["circle"],
    calc: {
      inputs: inp("r"),
      outputs: [{ label: "C", expr: "2*pi*r" }, { label: "S", expr: "pi*r^2" }, { label: "d", expr: "2*r" }],
    },
  },
  {
    id: "sector", category: "geometry", title: "Дуга й сектор",
    formula: ["l = π r α / 180°", "S сектора = π r² α / 360°"],
    applies: ["circle"],
    calc: {
      inputs: [{ name: "r", label: "r" }, { name: "α", label: "α°" }],
      outputs: [{ label: "l", expr: "pi*r*α/180" }, { label: "S", expr: "pi*r^2*α/360" }],
    },
  },
  {
    id: "inscribed", category: "geometry", title: "Вписані кути",
    formula: [
      "Вписаний кут дорівнює половині центрального, що спирається на ту саму дугу",
      "Кут, що спирається на діаметр, — прямий",
      "Вписані кути на одну дугу рівні",
    ],
    applies: ["circle"],
  },
  {
    id: "tangent-chord", category: "geometry", title: "Дотична й хорди",
    formula: ["Дотична ⟂ радіусу в точці дотику", "Відрізки дотичних з однієї точки рівні", "AM · MB = CM · MD (перетин хорд)"],
    applies: ["circle"],
  },

  /* ───────────── геометрія: координати ───────────── */
  {
    id: "distance", category: "geometry", title: "Відстань і середина відрізка",
    formula: ["d = √((x₂ − x₁)² + (y₂ − y₁)²)", "M((x₁ + x₂)/2 ; (y₁ + y₂)/2)"],
    applies: ["segment"],
    calc: {
      inputs: inp("x1", "y1", "x2", "y2"),
      outputs: [
        { label: "d", expr: "sqrt((x2-x1)^2+(y2-y1)^2)" },
        { label: "Mₓ", expr: "(x1+x2)/2" },
        { label: "M_y", expr: "(y1+y2)/2" },
      ],
    },
  },
  {
    id: "line-eq", category: "geometry", title: "Рівняння прямої",
    formula: ["y = kx + b,  k = (y₂ − y₁) / (x₂ − x₁)", "Ax + By + C = 0", "Паралельні: k₁ = k₂.  Перпендикулярні: k₁ · k₂ = −1"],
    applies: ["segment"],
    calc: {
      inputs: inp("x1", "y1", "x2", "y2"), deg: true,
      outputs: [
        { label: "k", expr: "(y2-y1)/(x2-x1)" },
        { label: "b", expr: "y1-(y2-y1)/(x2-x1)*x1" },
        { label: "кут з Ox", expr: "atan((y2-y1)/(x2-x1))" },
      ],
    },
  },
  {
    id: "circle-eq", category: "geometry", title: "Рівняння кола",
    formula: ["(x − a)² + (y − b)² = r²", "(a; b) — центр, r — радіус"],
    applies: ["circle"],
  },
  {
    id: "point-line", category: "geometry", title: "Відстань від точки до прямої",
    formula: ["d = |Ax₀ + By₀ + C| / √(A² + B²)"],
    calc: {
      inputs: inp("A", "B", "C", "x0", "y0"),
      outputs: [{ label: "d", expr: "abs(A*x0+B*y0+C)/sqrt(A^2+B^2)" }],
    },
  },
  {
    id: "vectors", category: "geometry", title: "Вектори",
    formula: ["|a| = √(x² + y²)", "a · b = x₁x₂ + y₁y₂ = |a||b| cos φ", "cos φ = (x₁x₂ + y₁y₂) / (|a||b|)"],
    calc: {
      inputs: inp("x1", "y1", "x2", "y2"), deg: true,
      outputs: [
        { label: "a · b", expr: "x1*x2+y1*y2" },
        { label: "φ", expr: "acos((x1*x2+y1*y2)/(sqrt(x1^2+y1^2)*sqrt(x2^2+y2^2)))" },
      ],
    },
  },

  /* ───────────── тригонометрія ───────────── */
  {
    id: "trig-id", category: "trig", title: "Основні тотожності",
    formula: ["sin²α + cos²α = 1", "tg α = sin α / cos α,  ctg α = cos α / sin α", "tg α · ctg α = 1", "1 + tg²α = 1 / cos²α", "1 + ctg²α = 1 / sin²α"],
  },
  {
    id: "trig-table", category: "trig", title: "Значення для 0°, 30°, 45°, 60°, 90°",
    formula: ["α = 0°, 30°, 45°, 60°, 90°", "sin α = 0, 1/2, √2/2, √3/2, 1", "cos α = 1, √3/2, √2/2, 1/2, 0", "tg α = 0, √3/3, 1, √3, —"],
  },
  {
    id: "trig-sum", category: "trig", title: "Формули додавання",
    formula: ["sin(α ± β) = sin α cos β ± cos α sin β", "cos(α ± β) = cos α cos β ∓ sin α sin β", "tg(α ± β) = (tg α ± tg β) / (1 ∓ tg α tg β)"],
  },
  {
    id: "trig-double", category: "trig", title: "Подвійний кут",
    formula: ["sin 2α = 2 sin α cos α", "cos 2α = cos²α − sin²α = 2cos²α − 1 = 1 − 2sin²α", "tg 2α = 2 tg α / (1 − tg²α)"],
  },
  {
    id: "trig-power", category: "trig", title: "Пониження степеня",
    formula: ["sin²α = (1 − cos 2α) / 2", "cos²α = (1 + cos 2α) / 2"],
  },
  {
    id: "trig-product", category: "trig", title: "Сума й різниця в добуток",
    formula: [
      "sin α + sin β = 2 sin((α + β)/2) cos((α − β)/2)",
      "sin α − sin β = 2 sin((α − β)/2) cos((α + β)/2)",
      "cos α + cos β = 2 cos((α + β)/2) cos((α − β)/2)",
      "cos α − cos β = −2 sin((α + β)/2) sin((α − β)/2)",
    ],
  },
  {
    id: "rad-deg", category: "trig", title: "Радіани й градуси",
    formula: ["180° = π рад", "α рад = α° · π / 180", "α° = α рад · 180 / π"],
    calc: {
      inputs: [{ name: "g", label: "градуси" }, { name: "r", label: "радіани" }],
      outputs: [{ label: "градуси → радіани", expr: "g*pi/180" }, { label: "радіани → градуси", expr: "r*180/pi" }],
    },
  },
  {
    id: "trig-eq", category: "trig", title: "Найпростіші тригонометричні рівняння",
    formula: ["sin x = a:  x = (−1)ⁿ arcsin a + πn", "cos x = a:  x = ± arccos a + 2πn", "tg x = a:  x = arctg a + πn"],
    note: "n ∈ ℤ. Для sin і cos потрібно |a| ≤ 1.",
  },

  /* ───────────── похідні й інтеграли ───────────── */
  {
    id: "deriv-table", category: "calculus", title: "Таблиця похідних",
    formula: [
      "(C)′ = 0",
      "(xⁿ)′ = n · xⁿ⁻¹",
      "(√x)′ = 1 / (2√x)",
      "(1/x)′ = −1 / x²",
      "(eˣ)′ = eˣ,  (aˣ)′ = aˣ ln a",
      "(ln x)′ = 1/x,  (log_a x)′ = 1 / (x ln a)",
      "(sin x)′ = cos x,  (cos x)′ = −sin x",
      "(tg x)′ = 1 / cos²x,  (ctg x)′ = −1 / sin²x",
      "(arcsin x)′ = 1 / √(1 − x²)",
      "(arctg x)′ = 1 / (1 + x²)",
    ],
    applies: ["function"],
  },
  {
    id: "deriv-rules", category: "calculus", title: "Правила диференціювання",
    formula: ["(u ± v)′ = u′ ± v′", "(C · u)′ = C · u′", "(u · v)′ = u′v + uv′", "(u / v)′ = (u′v − uv′) / v²", "(f(g(x)))′ = f′(g(x)) · g′(x)"],
    applies: ["function"],
  },
  {
    id: "tangent", category: "calculus", title: "Дотична до графіка",
    formula: ["k = f′(x₀) — кутовий коефіцієнт дотичної", "y = f(x₀) + f′(x₀)(x − x₀)"],
    applies: ["function"],
  },
  {
    id: "investigate", category: "calculus", title: "Дослідження функції",
    formula: ["f′ > 0 — функція зростає, f′ < 0 — спадає", "Екстремум там, де f′ змінює знак"],
    note: "Найбільше й найменше значення на відрізку: порівняти значення в критичних точках і на кінцях відрізка.",
    applies: ["function"],
  },
  {
    id: "integrals", category: "calculus", title: "Первісні й інтеграл",
    formula: [
      "∫ xⁿ dx = xⁿ⁺¹ / (n + 1) + C,  n ≠ −1",
      "∫ dx / x = ln|x| + C",
      "∫ eˣ dx = eˣ + C",
      "∫ sin x dx = −cos x + C,  ∫ cos x dx = sin x + C",
      "Ньютон–Лейбніц: ∫ₐᵇ f(x) dx = F(b) − F(a)",
    ],
  },

  /* ───────────── фізика ───────────── */
  {
    id: "uniform", category: "physics", title: "Рівномірний рух",
    formula: ["s = v · t"],
    calc: { inputs: inp("v", "t"), outputs: [{ label: "s", expr: "v*t" }] },
  },
  {
    id: "accel", category: "physics", title: "Рівноприскорений рух",
    formula: ["v = v₀ + a·t", "s = v₀·t + a·t² / 2", "v² = v₀² + 2·a·s"],
    calc: {
      inputs: inp("v0", "a", "t"),
      outputs: [{ label: "v", expr: "v0+a*t" }, { label: "s", expr: "v0*t+a*t^2/2" }],
    },
  },
  {
    id: "freefall", category: "physics", title: "Вільне падіння",
    formula: ["h = g·t² / 2,  v = g·t", "g ≈ 9,8 м/с²"],
    calc: { inputs: inp("t"), outputs: [{ label: "h, м", expr: "9.8*t^2/2" }, { label: "v, м/с", expr: "9.8*t" }] },
  },
  {
    id: "newton", category: "physics", title: "Закони Ньютона",
    formula: ["1-й: сили зрівноважені — швидкість не змінюється", "2-й: F = m · a", "3-й: F₁₂ = −F₂₁"],
    calc: { inputs: inp("m", "a"), outputs: [{ label: "F, Н", expr: "m*a" }] },
  },
  {
    id: "forces", category: "physics", title: "Сили",
    formula: ["Тяжіння: F = m·g", "Тертя: F = μ·N", "Пружність (Гук): F = k·x", "Тиск: p = F / S"],
  },
  {
    id: "momentum", category: "physics", title: "Імпульс",
    formula: ["p = m · v", "m₁v₁ + m₂v₂ = const у замкненій системі"],
    calc: { inputs: inp("m", "v"), outputs: [{ label: "p, кг·м/с", expr: "m*v" }] },
  },
  {
    id: "work", category: "physics", title: "Робота й потужність",
    formula: ["A = F · s · cos α", "N = A / t = F · v"],
    calc: {
      inputs: [{ name: "F", label: "F" }, { name: "s", label: "s" }, { name: "α", label: "α°" }],
      deg: true,
      outputs: [{ label: "A, Дж", expr: "F*s*cos(α)" }],
    },
  },
  {
    id: "energy", category: "physics", title: "Механічна енергія",
    formula: ["Eₖ = m·v² / 2", "Eₚ = m·g·h", "E = Eₖ + Eₚ = const без втрат"],
    calc: {
      inputs: inp("m", "v", "h"),
      outputs: [{ label: "Eₖ, Дж", expr: "m*v^2/2" }, { label: "Eₚ, Дж", expr: "m*9.8*h" }],
    },
  },
  {
    id: "ohm", category: "physics", title: "Закон Ома",
    formula: ["I = U / R", "P = U·I = I²R = U² / R", "R = ρ·l / S"],
    calc: { inputs: inp("U", "R"), outputs: [{ label: "I, А", expr: "U/R" }, { label: "P, Вт", expr: "U^2/R" }] },
  },
  {
    id: "resistors", category: "physics", title: "З'єднання резисторів",
    formula: ["Послідовне: R = R₁ + R₂", "Паралельне: 1/R = 1/R₁ + 1/R₂"],
    calc: {
      inputs: inp("R1", "R2"),
      outputs: [{ label: "послідовно", expr: "R1+R2" }, { label: "паралельно", expr: "R1*R2/(R1+R2)" }],
    },
  },
  {
    id: "coulomb", category: "physics", title: "Закон Кулона",
    formula: ["F = k · |q₁q₂| / r²", "k ≈ 9·10⁹ Н·м²/Кл²"],
    calc: { inputs: inp("q1", "q2", "r"), outputs: [{ label: "F, Н", expr: "9*10^9*abs(q1*q2)/r^2" }] },
  },
  {
    id: "fluid", category: "physics", title: "Тиск рідини й сила Архімеда",
    formula: ["p = ρ · g · h", "Fₐ = ρ · g · V"],
    calc: {
      inputs: [{ name: "ρ", label: "ρ" }, { name: "h", label: "h" }, { name: "V", label: "V" }],
      outputs: [{ label: "p, Па", expr: "ρ*9.8*h" }, { label: "Fₐ, Н", expr: "ρ*9.8*V" }],
    },
  },
  {
    id: "oscill", category: "physics", title: "Коливання",
    formula: ["Математичний маятник: T = 2π√(l/g)", "Пружинний: T = 2π√(m/k)", "ν = 1/T,  ω = 2πν"],
    calc: { inputs: inp("l"), outputs: [{ label: "T, с", expr: "2*pi*sqrt(l/9.8)" }] },
  },
  {
    id: "heat", category: "physics", title: "Кількість теплоти",
    formula: ["Нагрівання: Q = c·m·ΔT", "Плавлення: Q = λ·m", "Пароутворення: Q = L·m"],
    calc: { inputs: [{ name: "c", label: "c" }, { name: "m", label: "m" }, { name: "dT", label: "ΔT" }], outputs: [{ label: "Q, Дж", expr: "c*m*dT" }] },
  },
  {
    id: "gas", category: "physics", title: "Ідеальний газ",
    formula: ["pV = νRT,  R ≈ 8,31 Дж/(моль·К)", "p₁V₁ / T₁ = p₂V₂ / T₂"],
    calc: {
      inputs: [{ name: "ν", label: "ν" }, { name: "T", label: "T, К" }, { name: "V", label: "V" }],
      outputs: [{ label: "p, Па", expr: "ν*8.31*T/V" }],
    },
  },
  {
    id: "optics", category: "physics", title: "Оптика",
    formula: ["Тонка лінза: 1/F = 1/d + 1/f", "Заломлення: n₁ sin α = n₂ sin β", "n = c / v"],
    calc: { inputs: inp("d", "f"), outputs: [{ label: "F", expr: "1/(1/d+1/f)" }] },
  },
];

export const RULES_BY_ID: Record<string, Rule> = Object.fromEntries(RULES.map((r) => [r.id, r]));

/**
 * Правила, що стосуються об'єкта з такими тегами (від загального до конкретного).
 * Конкретніші правила йдуть першими: для прямокутного трикутника спершу Піфагор, а не «сума кутів».
 */
export function rulesFor(tags: string[], limit = 4): Rule[] {
  const score = (r: Rule) => Math.max(...(r.applies ?? []).filter((t) => tags.includes(t)).map((t) => tags.indexOf(t)));
  return RULES.filter((r) => r.applies?.some((t) => tags.includes(t)))
    .map((r, i) => ({ r, i, s: score(r) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.r);
}
