import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { compile } from "../lib/algebra";
import { fmt } from "../lib/plot";
import { RULES, RULE_CATEGORIES, type Rule, type RuleCategory } from "../lib/rules";
import { usePresence } from "../lib/usePresence";
import "../rules-ui.css";

interface RulesPanelProps {
  isOpen: boolean;
  onClose: () => void;
  /** правило, яке потрібно розкрити (клік по чипу в картці властивостей) */
  focusId: string | null;
  /** змінюється при кожному кліку по чипу, щоб повторний клік по тому самому правилу теж спрацьовував */
  focusTick: number;
  /** числа виділеної фігури (сторони, кути, радіус…) для підстановки в калькулятор */
  prefill: Record<string, number>;
}

type Values = Record<string, string>;

function outputsOf(rule: Rule, values: Values) {
  const calc = rule.calc!;
  const names = calc.inputs.map((i) => i.name);
  const scope: Record<string, number> = {};
  for (const n of names) {
    const raw = values[n];
    if (raw === undefined || raw.trim() === "") continue;
    const v = Number(raw.replace(",", "."));
    if (Number.isFinite(v)) scope[n] = v;
  }
  return calc.outputs.map((o) => {
    try {
      const c = compile(o.expr, { deg: calc.deg, vars: names });
      if (c.params.some((p) => !(p in scope))) return { label: o.label, value: "—" };
      const v = c.fn(0, scope);
      return { label: o.label, value: Number.isFinite(v) ? fmt(v, 4) : "—" };
    } catch {
      return { label: o.label, value: "—" };
    }
  });
}

function RuleCard({
  rule,
  open,
  onToggle,
  values,
  onValues,
  prefill,
}: {
  rule: Rule;
  open: boolean;
  onToggle: () => void;
  values: Values;
  onValues: (v: Values) => void;
  prefill: Record<string, number>;
}) {
  const calc = rule.calc;
  const fillable = calc ? calc.inputs.filter((i) => prefill[i.name] !== undefined) : [];

  return (
    <div id={"rule-" + rule.id} className={"rule-card" + (open ? " is-open" : "")}>
      <button type="button" className="rule-head" aria-expanded={open} onClick={onToggle}>
        <span className="rule-title">{rule.title}</span>
        {calc && <span className="rule-badge">калькулятор</span>}
      </button>

      <div className="rule-formula">
        {(open ? rule.formula : rule.formula.slice(0, 2)).map((line, i) => (
          <div key={i}>{line}</div>
        ))}
        {!open && rule.formula.length > 2 && <div className="rule-more">…</div>}
      </div>

      {open && (
        <div className="rule-body">
          {rule.note && <p className="rule-note">{rule.note}</p>}

          {calc && (
            <div className="rule-calc">
              <div className="rule-inputs">
                {calc.inputs.map((i) => (
                  <label key={i.name} className="rule-input">
                    <span>{i.label}</span>
                    <input
                      inputMode="decimal"
                      value={values[i.name] ?? ""}
                      placeholder="0"
                      spellCheck={false}
                      onChange={(e) => onValues({ ...values, [i.name]: e.target.value })}
                    />
                  </label>
                ))}
              </div>

              {fillable.length > 0 && (
                <button
                  type="button"
                  className="rule-fill"
                  onClick={() => {
                    const next: Values = { ...values };
                    for (const i of fillable) next[i.name] = String(prefill[i.name]);
                    onValues(next);
                  }}
                >
                  Підставити з фігури
                </button>
              )}

              <div className="rule-outputs">
                {outputsOf(rule, values).map((o) => (
                  <div key={o.label} className="rule-output">
                    <span>{o.label}</span>
                    <strong>{o.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function RulesPanel({ isOpen, onClose, focusId, focusTick, prefill }: RulesPanelProps) {
  const { mounted, closing } = usePresence(isOpen, 220);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<RuleCategory | "all">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [valuesById, setValuesById] = useState<Record<string, Values>>({});

  // Клік по чипу правила в картці властивостей: розкрити його й підставити числа фігури
  useEffect(() => {
    if (!focusId) return;
    const rule = RULES.find((r) => r.id === focusId);
    if (!rule) return;
    setOpenId(focusId);
    setCategory("all");
    setQuery("");
    if (rule.calc) {
      const filled: Values = {};
      for (const i of rule.calc.inputs) if (prefill[i.name] !== undefined) filled[i.name] = String(prefill[i.name]);
      setValuesById((prev) => ({ ...prev, [focusId]: { ...(prev[focusId] ?? {}), ...filled } }));
    }
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => document.getElementById("rule-" + focusId)?.scrollIntoView({ block: "nearest", behavior: "smooth" }))
    );
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTick]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return RULES.filter((r) => {
      if (category !== "all" && r.category !== category) return false;
      if (!q) return true;
      return r.title.toLowerCase().includes(q) || r.formula.some((f) => f.toLowerCase().includes(q));
    });
  }, [query, category]);

  if (!mounted) return null;

  return (
    <aside className="rules-panel" data-state={closing ? "closed" : "open"} aria-label="Правила й формули">
      <div className="rules-head">
        <span className="rules-title">Правила й формули</span>
        <button type="button" className="rules-close" onClick={onClose} title="Закрити">
          <X size={16} />
        </button>
      </div>

      <input
        className="rules-search"
        value={query}
        placeholder="Пошук: Герон, дискримінант, sin 2α…"
        spellCheck={false}
        onChange={(e) => setQuery(e.target.value)}
      />

      <div className="rules-cats">
        <button type="button" className={"rules-cat" + (category === "all" ? " is-active" : "")} onClick={() => setCategory("all")}>
          Усі
        </button>
        {RULE_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            className={"rules-cat" + (category === c.id ? " is-active" : "")}
            onClick={() => setCategory(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="rules-list">
        {shown.length === 0 && <div className="rules-empty">Нічого не знайдено</div>}
        {shown.map((r) => (
          <RuleCard
            key={r.id}
            rule={r}
            open={openId === r.id}
            onToggle={() => setOpenId((cur) => (cur === r.id ? null : r.id))}
            values={valuesById[r.id] ?? {}}
            onValues={(v) => setValuesById((prev) => ({ ...prev, [r.id]: v }))}
            prefill={prefill}
          />
        ))}
      </div>
    </aside>
  );
}
