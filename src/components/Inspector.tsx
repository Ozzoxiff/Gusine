import { useRef } from "react";
import { DEFAULT_METRIC, type MetricConfig, type SceneObject } from "../types";
import { describeObject } from "../lib/geometry";
import { compile, type FnAnalysis } from "../lib/algebra";
import { usePresence } from "../lib/usePresence";

interface InspectorProps {
  object: SceneObject | null;
  /** нулі й екстремуми виділеної функції (рахує Workspace за видимим проміжком) */
  analysis: FnAnalysis | null;
  /** одиниці й масштаб креслення */
  metric?: MetricConfig;
  /** правила, що стосуються цієї фігури */
  ruleChips: { id: string; title: string }[];
  onRule: (id: string) => void;
  onScope: (id: number, name: string, value: number) => void;
  onDerivative: (id: number) => void;
}

/** Картка з характеристиками виділеного об'єкта: тип, сторони, кути, периметр, площа, параметри функції… */
export function Inspector({ object, analysis, metric = DEFAULT_METRIC, ruleChips, onRule, onScope, onDerivative }: InspectorProps) {
  const last = useRef<SceneObject | null>(object);
  if (object) last.current = object;

  const { mounted, closing } = usePresence(object !== null, 200);
  const shown = object ?? last.current;
  if (!mounted || !shown) return null;

  const info = describeObject(shown, shown.kind === "function" ? analysis : null, metric);

  let params: string[] = [];
  if (shown.kind === "function" && shown.expr) {
    try {
      params = compile(shown.expr).params;
    } catch {
      params = [];
    }
  }

  return (
    <aside className="inspector" data-state={closing ? "closed" : "open"} aria-label="Властивості">
      <div className="inspector-head">
        <span className="inspector-swatch" style={{ background: shown.color }} />
        <div>
          <div className="inspector-title">{info.title}</div>
          {info.subtitle && <div className="inspector-sub">{info.subtitle}</div>}
        </div>
      </div>

      {params.length > 0 && (
        <div className="inspector-params">
          {params.map((p) => {
            const value = shown.scope?.[p] ?? 1;
            return (
              <label key={p} className="param-row">
                <span className="param-name">{p}</span>
                <input
                  type="range"
                  min={-10}
                  max={10}
                  step={0.1}
                  value={Math.max(-10, Math.min(10, value))}
                  onChange={(e) => onScope(shown.id, p, Number(e.target.value))}
                />
                <input
                  className="param-num"
                  type="number"
                  step={0.1}
                  value={Number(value.toFixed(3))}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) onScope(shown.id, p, v);
                  }}
                />
              </label>
            );
          })}
        </div>
      )}

      <dl className="inspector-rows" key={shown.id}>
        {info.rows.map((r) => (
          <div className="inspector-row" key={r.k}>
            <dt>{r.k}</dt>
            <dd>{r.v}</dd>
          </div>
        ))}
      </dl>

      {shown.kind === "function" && (
        <button type="button" className="inspector-btn" onClick={() => onDerivative(shown.id)}>
          Побудувати похідну {shown.label ?? "f"}′(x)
        </button>
      )}

      {ruleChips.length > 0 && (
        <div className="inspector-rules">
          <span className="inspector-rules-label">Правила</span>
          {ruleChips.map((c) => (
            <button key={c.id} type="button" className="rule-chip" onClick={() => onRule(c.id)}>
              {c.title}
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}
