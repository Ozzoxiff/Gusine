import { describe, expect, it } from "vitest";
import { DEFAULT_METRIC } from "../../types";
import { calibrate, metricFromScale, parseMetric, scaleVars, unitsPerCell, withUnit } from "../metric";
import { toMetricArea, toMetricLength } from "../plot";

describe("метрика", () => {
  it("типова метрика: 1 одиниця = 1 см", () => {
    expect(unitsPerCell(DEFAULT_METRIC)).toBeCloseTo(1, 9);
  });
  it("масштаб «1 од. = 5 м» дає 15 м для трьох клітинок і 225 м² для площі 9 клітинок", () => {
    const m = metricFromScale("m", 5);
    expect(toMetricLength(3, m)).toBeCloseTo(15, 9);
    expect(toMetricArea(9, m)).toBeCloseTo(225, 9);
  });
  it("зміна одиниці зберігає масштаб клітинки", () => {
    expect(unitsPerCell(withUnit(metricFromScale("cm", 5), "m"))).toBeCloseTo(5, 9);
  });
  it("калібрування по відрізку", () => {
    const m = calibrate(DEFAULT_METRIC, 4, 10);
    expect(m && toMetricLength(4, m)).toBeCloseTo(10, 9);
    expect(calibrate(DEFAULT_METRIC, 0, 10)).toBeNull();
    expect(calibrate(DEFAULT_METRIC, 4, -1)).toBeNull();
  });
  it("перевірка даних із файлу", () => {
    expect(parseMetric({ unit: "km", pixelsPerUnit: 3 })).toEqual({ unit: "km", pixelsPerUnit: 3 });
    expect(parseMetric({ unit: "x", pixelsPerUnit: 3 })).toEqual(DEFAULT_METRIC);
    expect(parseMetric({ unit: "cm", pixelsPerUnit: -3 })).toEqual(DEFAULT_METRIC);
    expect(parseMetric(null)).toEqual(DEFAULT_METRIC);
  });
  it("змінні фігури для правил: довжини ×k, площа ×k², кути без змін", () => {
    const m = metricFromScale("cm", 2);
    expect(scaleVars({ a: 3, b: 4, S: 6, A: 90, n: 3 }, m)).toEqual({ a: 6, b: 8, S: 24, A: 90, n: 3 });
  });
});
