import { describe, expect, it } from "vitest";
import { checkPart, decodeTask, encodeTask, parseAnswer, parseTask, unitSlip, type Task } from "../task";

const task: Task = {
  v: 2,
  title: "Площа трикутника",
  text: "Знайдіть площу △ABC",
  parts: [
    { label: "Площа", answer: 6, tolerance: 1, unit: "см²" },
    { label: "Периметр", answer: 12, tolerance: 0, unit: "см" },
  ],
  hints: ["Згадай формулу Герона", "Катети 3 і 4"],
  solution: "S = 3·4/2 = 6",
  scene: {
    v: 1,
    objects: [{ id: 1, kind: "point", points: [{ x: 0, y: 0 }], color: "#2f5d9e", label: "A", born: 0 }],
    nextId: 2, labelCount: 1, colorCount: 1, fnCount: 0,
    view: { cx: 0, cy: 0, scale: 0.05 }, constructKind: "segment",
    display: { labels: true, angles: true, marks: true, lengths: false },
  },
};

describe("перевірка відповіді", () => {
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
  });
});

describe("посилання", () => {
  it("завдання переживає кодування й розкодування, українські літери теж", async () => {
    const back = await decodeTask(await encodeTask(task));
    expect(back?.title).toBe("Площа трикутника");
    expect(back?.parts).toHaveLength(2);
    expect(back?.hints).toEqual(task.hints);
    expect(back?.scene.objects).toHaveLength(1);
  });
  it("пошкоджений код не ламає застосунок", async () => {
    expect(await decodeTask("1.AAAA")).toBeNull();
    expect(await decodeTask("xyz")).toBeNull();
  });
  it("parseTask відкидає завдання без відповідей або з пошкодженою сценою", () => {
    expect(parseTask({ v: 2, title: "x", parts: [], scene: task.scene })).toBeNull();
    expect(parseTask({ ...task, scene: { v: 2 } })).toBeNull();
  });
  it("старі посилання (v1) відкриваються як завдання з одним питанням", () => {
    const old = parseTask({ v: 1, title: "Старе", text: "?", answer: 6, tolerance: 5, scene: task.scene });
    expect(old?.v).toBe(2);
    expect(old?.parts).toEqual([{ label: "", answer: 6, tolerance: 5, unit: "" }]);
    expect(old?.hints).toEqual([]);
  });
});
