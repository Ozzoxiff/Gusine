import { describe, expect, it } from "vitest";
import {
  checkChoice,
  checkPart,
  decodeTask,
  encodeTask,
  parseAnswer,
  parseTask,
  textMatches,
  unitSlip,
  type Task,
} from "../task";

const task: Task = {
  v: 3,
  title: "Площа трикутника",
  text: "Знайдіть площу △ABC",
  mode: "solve",
  checkMode: "auto",
  parts: [
    { kind: "number", label: "Площа", answer: 6, tolerance: 1, unit: "см²" },
    { kind: "number", label: "Периметр", answer: 12, tolerance: 0, unit: "см" },
    { kind: "choice", label: "Тип трикутника", options: ["Рівносторонній", "Прямокутний"], correct: [1], unit: "" },
    {
      kind: "multiple",
      label: "Ознаки",
      options: ["Має прямий кут", "Усі сторони рівні", "Має гострий кут"],
      correct: [0, 2],
      unit: "",
    },
    { kind: "text", label: "Назва", answers: ["прямокутний", "right"], unit: "" },
  ],
  hints: ["Згадай формулу Герона", "Катети 3 і 4"],
  solution: "S = 3·4/2 = 6",
  showHints: true,
  showSolution: true,
  allowReset: true,
  scene: {
    v: 1,
    objects: [{ id: 1, kind: "point", points: [{ x: 0, y: 0 }], color: "#2f5d9e", label: "A", born: 0 }],
    nextId: 2, labelCount: 1, colorCount: 1, fnCount: 0,
    view: { cx: 0, cy: 0, scale: 0.05 }, constructKind: "segment",
    display: { labels: true, angles: true, marks: true, lengths: false },
  },
};

describe("перевірка числової відповіді", () => {
  it("приймає число, кому, вираз і допуск", () => {
    for (const a of ["6", "6,05", "12/2", "sqrt(36)", " 6 "]) expect(checkPart(task.parts[0], a).ok).toBe(true);
  });
  it("відхиляє неправильні та нечитабельні відповіді", () => {
    for (const a of ["7", "5.9", "abc", ""]) expect(checkPart(task.parts[0], a).ok).toBe(false);
    expect(parseAnswer("abc")).toBeNull();
  });
  it("нульовий допуск вимагає точного збігу", () => {
    expect(checkPart(task.parts[1], "12.001").ok).toBe(false);
    expect(checkPart(task.parts[1], "12").ok).toBe(true);
  });
  it("кома між цифрами в виразі теж десяткова", () => {
    expect(parseAnswer("1,5+2,5")).toBe(4);
  });
  it("помилка в одиницях розпізнається", () => {
    expect(unitSlip(task.parts[0], 600)).toBe(true);
    expect(unitSlip(task.parts[0], 0.06)).toBe(true);
    expect(unitSlip(task.parts[0], 7)).toBe(false);
    expect(unitSlip(task.parts[2], 600)).toBe(false);
  });
});

describe("вибір і текст", () => {
  it("один варіант: рівно один правильний індекс", () => {
    expect(checkPart(task.parts[2], [1]).ok).toBe(true);
    expect(checkPart(task.parts[2], [0]).ok).toBe(false);
    expect(checkPart(task.parts[2], []).invalid).toBe(true);
    expect(checkChoice(task.parts[2] as never, [1])).toBe(true);
  });
  it("кілька варіантів: порядок не важливий, зайвий — помилка", () => {
    expect(checkPart(task.parts[3], [2, 0]).ok).toBe(true);
    expect(checkPart(task.parts[3], [0]).ok).toBe(false);
    expect(checkPart(task.parts[3], [0, 1, 2]).ok).toBe(false);
  });
  it("текст нечутливий до регістру, пробілів і апострофів", () => {
    expect(checkPart(task.parts[4], "  Прямокутний ").ok).toBe(true);
    expect(checkPart(task.parts[4], "RIGHT").ok).toBe(true);
    expect(checkPart(task.parts[4], "гострий").ok).toBe(false);
    expect(textMatches(task.parts[4] as never, "right")).toBe(true);
  });
});

describe("посилання", () => {
  it("завдання переживає кодування й розкодування, українські літери теж", async () => {
    const back = await decodeTask(await encodeTask(task));
    expect(back?.title).toBe("Площа трикутника");
    expect(back?.mode).toBe("solve");
    expect(back?.parts).toHaveLength(5);
    expect(back?.hints).toEqual(task.hints);
    expect(back?.scene.objects).toHaveLength(1);
  });
  it("пошкоджений код не ламає застосунок", async () => {
    expect(await decodeTask("1.AAAA")).toBeNull();
    expect(await decodeTask("xyz")).toBeNull();
  });
  it("parseTask відкидає завдання без відповідей або з пошкодженою сценою", () => {
    expect(parseTask({ v: 3, title: "x", parts: [], scene: task.scene })).toBeNull();
    expect(parseTask({ ...task, scene: { v: 2 } })).toBeNull();
  });
  it("старі посилання (v1) відкриваються як завдання з одним числовим питанням", () => {
    const old = parseTask({ v: 1, title: "Старе", text: "?", answer: 6, tolerance: 5, scene: task.scene });
    expect(old?.v).toBe(3);
    expect(old?.mode).toBe("edit");
    expect(old?.parts).toEqual([{ kind: "number", label: "", answer: 6, tolerance: 5, unit: "" }]);
    expect(old?.hints).toEqual([]);
  });
  it("v2 без типів стає числовими питаннями", () => {
    const old = parseTask({
      v: 2,
      title: "Старе",
      parts: [{ label: "Площа", answer: 6, tolerance: 1, unit: "см²" }],
      scene: task.scene,
    });
    expect(old?.v).toBe(3);
    expect(old?.parts[0]).toMatchObject({ kind: "number", answer: 6 });
  });
  it("режим і прапорці зберігаються, а некоректні — беруть типові значення", () => {
    const custom = parseTask({ ...task, mode: "view", showHints: false, showSolution: false, allowReset: false });
    expect(custom?.mode).toBe("view");
    expect(custom?.showHints).toBe(false);
    expect(custom?.showSolution).toBe(false);
    expect(custom?.allowReset).toBe(false);

    const fallback = parseTask({ ...task, mode: "nonsense", showHints: "yes" });
    expect(fallback?.mode).toBe("edit");
    expect(fallback?.showHints).toBe(true);
  });
});
