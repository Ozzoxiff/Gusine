import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Delete, Equal, GripHorizontal, X } from "lucide-react";
import { evaluateWithMeta, fmt } from "../lib/plot";
import { usePresence } from "../lib/usePresence";

interface CalculatorPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onInsertFunctionToScene?: (expr: string) => void;
}

interface HistoryItem {
  expression: string;
  result: string;
  derivative?: string | null;
}

interface SciKey {
  label: string;
  insert: string;
  cursorOffset?: number;
  trig?: boolean;
  title?: string;
}

const SCI_KEYS: SciKey[] = [
  { label: "sin", insert: "sin()", cursorOffset: -1, trig: true },
  { label: "cos", insert: "cos()", cursorOffset: -1, trig: true },
  { label: "tg", insert: "tg()", cursorOffset: -1, trig: true },
  { label: "ctg", insert: "ctg()", cursorOffset: -1, trig: true },
  { label: "sh", insert: "sh()", cursorOffset: -1, title: "Гіперболічний синус" },
  { label: "ch", insert: "ch()", cursorOffset: -1, title: "Гіперболічний косинус" },
  { label: "th", insert: "th()", cursorOffset: -1, title: "Гіперболічний тангенс" },
  { label: "ln", insert: "ln()", cursorOffset: -1 },
  { label: "lg", insert: "lg()", cursorOffset: -1 },
  { label: "log2", insert: "log2()", cursorOffset: -1 },
  { label: "√", insert: "√()", cursorOffset: -1 },
  { label: "∛", insert: "cbrt()", cursorOffset: -1, title: "Кубічний корінь" },
  { label: "|x|", insert: "abs()", cursorOffset: -1 },
  { label: "x²", insert: "²" },
  { label: "x³", insert: "³" },
  { label: "xⁿ", insert: "^" },
  { label: "π", insert: "π" },
  { label: "deg→rad", insert: "deg2rad()", cursorOffset: -1 },
];

const KEYS = [
  ["(", ")", "⌫", "AC"],
  ["7", "8", "9", "÷"],
  ["4", "5", "6", "×"],
  ["1", "2", "3", "−"],
  ["0", ".", "e", "+"],
];

export function CalculatorPanel({ isOpen, onClose, onInsertFunctionToScene }: CalculatorPanelProps) {
  const [calculation, setCalculation] = useState("");
  const [result, setResult] = useState("");
  const [derivative, setDerivative] = useState<string | null>(null);
  const [rootsSummary, setRootsSummary] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [angleMode, setAngleMode] = useState<"RAD" | "DEG">("RAD");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const { mounted, closing } = usePresence(isOpen, 200);

  const [pos, setPos] = useState({ x: 16, y: 16 });
  const panelRef = useRef<HTMLDivElement>(null);
  const exprInputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const clampPosition = useCallback((nextX: number, nextY: number) => {
    const el = panelRef.current;
    const parent = el?.offsetParent as HTMLElement | null;
    const maxW = parent ? parent.clientWidth : window.innerWidth;
    const maxH = parent ? parent.clientHeight : window.innerHeight;
    const w = el ? el.offsetWidth : 330;
    const h = el ? el.offsetHeight : 420;

    return {
      x: Math.min(Math.max(8, nextX), Math.max(8, maxW - w - 8)),
      y: Math.min(Math.max(8, nextY), Math.max(8, maxH - h - 8)),
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onResize = () => {
      setPos((prev) => clampPosition(prev.x, prev.y));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [isOpen, clampPosition]);

  if (!mounted) return null;

  function handlePointerDown(e: PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
    };
  }

  function handlePointerMove(e: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    setPos(clampPosition(drag.originX + dx, drag.originY + dy));
  }

  function handlePointerUp(e: PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  }

  function insertAtCursor(token: string, cursorOffset = 0) {
    const input = exprInputRef.current;
    setError("");

    if (!input) {
      setCalculation((prev) => prev + token);
      return;
    }

    const start = input.selectionStart ?? calculation.length;
    const end = input.selectionEnd ?? calculation.length;
    const next = calculation.slice(0, start) + token + calculation.slice(end);
    setCalculation(next);

    requestAnimationFrame(() => {
      input.focus();
      const targetPos = Math.max(0, Math.min(next.length, start + token.length + cursorOffset));
      input.setSelectionRange(targetPos, targetPos);
    });
  }

  function handleKeyPress(key: string) {
    if (key === "AC") {
      setCalculation("");
      setResult("");
      setDerivative(null);
      setRootsSummary(null);
      setError("");
      return;
    }

    if (key === "⌫") {
      const input = exprInputRef.current;
      setError("");
      if (!input) {
        setCalculation((prev) => prev.slice(0, -1));
        return;
      }
      const start = input.selectionStart ?? calculation.length;
      const end = input.selectionEnd ?? calculation.length;
      if (start !== end) {
        const next = calculation.slice(0, start) + calculation.slice(end);
        setCalculation(next);
        requestAnimationFrame(() => {
          input.focus();
          input.setSelectionRange(start, start);
        });
      } else if (start > 0) {
        const next = calculation.slice(0, start - 1) + calculation.slice(start);
        setCalculation(next);
        requestAnimationFrame(() => {
          input.focus();
          input.setSelectionRange(start - 1, start - 1);
        });
      }
      return;
    }

    const mapped = key === "×" ? "*" : key === "÷" ? "/" : key === "−" ? "-" : key;
    insertAtCursor(mapped);
  }

  function handleEquals() {
    const source = calculation.trim();
    if (!source) return;

    try {
      // Звичайний калькулятор не має окремого поля для підстановки x.
      const meta = evaluateWithMeta(source, { x: 0, deg: angleMode === "DEG" });

      if (typeof meta.value !== "number" || !Number.isFinite(meta.value)) {
        throw new Error("Результат не є скінченним числом");
      }

      const cleaned = Math.abs(meta.value) < 1e-12 ? 0 : meta.value;
      const formatted = Number(cleaned.toPrecision(12)).toString();
      setResult(formatted);
      setDerivative(meta.derivative);
      setRootsSummary(
        meta.analysis?.roots?.length
          ? `Нулі: ${meta.analysis.roots.map((r) => fmt(r, 2)).join(", ")}`
          : null
      );
      setError("");
      setHistory((prev) => [
        {
          expression: `${source}${angleMode === "DEG" ? " [°]" : ""}`,
          result: formatted,
          derivative: meta.derivative,
        },
        ...prev.slice(0, 9),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка обчислення");
      setResult("");
      setDerivative(null);
      setRootsSummary(null);
    }
  }

  return (
    <div
      ref={panelRef}
      className="calculator-panel"
      role="dialog"
      aria-label="Інженерний калькулятор"
      data-state={closing ? "closed" : "open"}
      style={{ translate: `${pos.x}px ${pos.y}px` } as CSSProperties}
    >
      <div
        className="calculator-header"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        title="Перетягни, щоб перемістити"
      >
        <span className="calculator-title">
          <GripHorizontal className="calculator-grip" size={15} />
          Калькулятор
        </span>

        <div className="calculator-header-actions">
          <button
            type="button"
            className="calculator-angle-btn"
            onClick={() => setAngleMode((m) => (m === "RAD" ? "DEG" : "RAD"))}
            title="Перемкнути радіани / градуси"
          >
            {angleMode}
          </button>

          <button
            type="button"
            className="calculator-close"
            onClick={onClose}
            title="Закрити"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="calculator-display">
        <input
          ref={exprInputRef}
          type="text"
          className="calculator-expression-input"
          value={calculation}
          placeholder="Введи вираз, наприклад: 2 + 3 × 4"
          onChange={(e) => {
            setCalculation(e.target.value);
            setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleEquals();
            }
          }}
          spellCheck={false}
        />

        <div className="calculator-result">
          {error ? (
            <span className="calculator-error">{error}</span>
          ) : result ? (
            `= ${result}`
          ) : (
            ""
          )}
        </div>

        {(derivative || rootsSummary) && !error && (
          <div className="calculator-meta">
            {derivative && <div>f'(x) = {derivative}</div>}
            {rootsSummary && <div>{rootsSummary}</div>}
          </div>
        )}
      </div>

      <div className="calculator-sci-grid">
        {SCI_KEYS.map((item) => (
          <button
            key={item.label}
            type="button"
            className="calculator-sci-key"
            title={item.title ?? item.label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertAtCursor(item.insert, item.cursorOffset ?? 0)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="calculator-grid">
        {KEYS.flat().map((key) => (
          <button
            key={key}
            type="button"
            className={[
              "calculator-key",
              ["+", "−", "×", "÷"].includes(key) ? "is-operator" : "",
              key === "AC" ? "is-clear" : "",
              key === "⌫" ? "is-delete" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleKeyPress(key)}
          >
            {key === "⌫" ? <Delete size={16} /> : key}
          </button>
        ))}

        <button
          type="button"
          className="calculator-key is-operator"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => insertAtCursor("**")}
          title="Степінь (** або ^)"
        >
          **
        </button>

        <button
          type="button"
          className="calculator-key is-equals"
          onClick={handleEquals}
          title="Обчислити (Enter)"
        >
          <Equal size={18} />
        </button>
      </div>

      {history.length > 0 && (
        <div className="calculator-history">
          {history.map((item, idx) => (
            <button
              key={`${item.expression}-${idx}`}
              type="button"
              className="calculator-history-row"
              onClick={() => {
                setCalculation(item.expression.replace(" [°]", ""));
                setResult(item.result);
                setDerivative(item.derivative ?? null);
                setError("");
              }}
            >
              <span>{item.expression}</span>
              <strong>{item.result}</strong>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}