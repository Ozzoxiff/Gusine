export type ObjKind =
  | "point"
  | "segment"
  | "line"
  | "ray"
  | "polygon"
  | "circle"
  | "ellipse"
  | "function";

export interface Pt {
  x: number;
  y: number;
}

export type LengthUnit = "px" | "mm" | "cm" | "m" | "km" | "in" | "ft";

export interface MetricConfig {
  unit: LengthUnit;
  /** Скільки світових одиниць (1 світова одиниця = 1px на базовому масштабі) в одній одиниці вимірювання */
  pixelsPerUnit: number;
}

export const DEFAULT_METRIC: MetricConfig = {
  unit: "cm",
  pixelsPerUnit: 37.7952755906, // ~96 DPI -> 1 см = 37.8px
};

export const UNIT_FACTORS_FROM_PX: Record<LengthUnit, number> = {
  px: 1,
  mm: 25.4 / 96,
  cm: 2.54 / 96,
  m: 0.0254 / 96,
  km: 0.0000254 / 96,
  in: 1 / 96,
  ft: 1 / (96 * 12),
};

export const UNIT_LABELS: Record<LengthUnit, string> = {
  px: "px",
  mm: "мм",
  cm: "см",
  m: "м",
  km: "км",
  in: "дюйм",
  ft: "фут",
};

export interface SceneObject {
  id: number;
  kind: ObjKind;
  points: Pt[];
  color: string;
  label?: string;
  expr?: string;
  born: number;
  refs?: number[];
  vcolors?: string[];
  vlabels?: string[];
  scope?: Record<string, number>;
  hidden?: boolean;
}

export type ModeId = "move" | "construct" | "function";
/** Розділи застосунку (використовує Nav) */
export type SectionId = "home" | "coordinates" | "geometry" | "formulas" | "calculators";
