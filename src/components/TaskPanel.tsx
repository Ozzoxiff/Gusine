import { useMemo, useState } from "react";
import { Check, Lightbulb, Plus, Share2, X } from "lucide-react";
import {
  MAX_HINTS,
  MAX_PARTS,
  checkPart,
  codeFromLink,
  decodeTask,
  parseAnswer,
  taskLink,
  unitSlip,
  type Task,
  type TaskPart,
} from "../lib/task";
import { usePresence } from "../lib/usePresence";
import "../task-ui.css";

export interface TaskMeasure {
  label: string;
  value: number;
  /** одиниця, у якій число: «см», «см²», «°» або порожньо */
  unit: string;
}

export interface TaskDraft {
  title: string;
  text: string;
  parts: TaskPart[];
  hints: string[];
  solution: string;
}

interface TaskPanelProps {
  isOpen: boolean;
  onClose: () => void;
  /** активне завдання (режим учня); null — режим вчителя */
  task: Task | null;
  /** змінюється з кожним відкритим завданням: скидає стан розв'язування */
  taskKey: number;
  onOpenTask: (t: Task) => void;
  onExit: () => void;
  onReset: () => void;
  /** числа виділеної фігури для швидкого заповнення відповіді */
  measures: TaskMeasure[];
  buildTask: (d: TaskDraft) => Task;
}

const TOLERANCES = [
  { value: 0, label: "точно" },
  { value: 0.1, label: "±0,1%" },
  { value: 1, label: "±1%" },
  { value: 5, label: "±5%" },
];

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};

/* ───────────── режим учня ───────────── */

type Status = "ok" | "bad" | "invalid" | "unit";

interface PartState {
  input: string;
  status: Status | null;
  tries: number;
  solved: boolean;
}

const emptyPart = (): PartState => ({ input: "", status: null, tries: 0, solved: false });

function Solve({ task, onExit, onReset }: { task: Task; onExit: () => void; onReset: () => void }) {
  const [parts, setParts] = useState<PartState[]>(() => task.parts.map(emptyPart));
  const [hintsShown, setHintsShown] = useState(0);
  const [solutionShown, setSolutionShown] = useState(false);

  const solvedCount = parts.filter((p) => p.solved).length;
  const total = task.parts.length;
  const allSolved = solvedCount === total;
  const tries = parts.reduce((n, p) => n + p.tries, 0);
  const failedTries = parts.reduce((n, p) => n + Math.max(0, p.tries - (p.solved ? 1 : 0)), 0);
  const canShowSolution = !!task.solution && (allSolved || failedTries >= 2);

  const patch = (i: number, next: Partial<PartState>) =>
    setParts((cur) => cur.map((p, k) => (k === i ? { ...p, ...next } : p)));

  function check(i: number) {
    const part = task.parts[i];
    const st = parts[i];
    if (st.solved) return;
    const r = checkPart(part, st.input);
    if (r.value === null) {
      patch(i, { status: "invalid" });
      return;
    }
    if (r.ok) patch(i, { status: "ok", tries: st.tries + 1, solved: true });
    else patch(i, { status: unitSlip(part, r.value) ? "unit" : "bad", tries: st.tries + 1 });
  }

  return (
    <>
      <div className="task-title">{task.title}</div>
      {task.text && <p className="task-text">{task.text}</p>}

      {total > 1 && (
        <div className="task-progress" aria-label={`Розв'язано ${solvedCount} з ${total}`}>
          <div className="task-progress-bar">
            <span style={{ width: `${(solvedCount / total) * 100}%` }} />
          </div>
          <span className="task-progress-label">
            {solvedCount} з {total}
          </span>
        </div>
      )}

      <div className="task-parts">
        {task.parts.map((part, i) => {
          const st = parts[i];
          return (
            <div key={i} className={"task-part" + (st.solved ? " is-solved" : "")}>
              {(part.label || total > 1) && <div className="task-part-label">{part.label || `Питання ${i + 1}`}</div>}
              <div className="task-answer-row">
                <div className="task-field">
                  <input
                    className="task-input"
                    value={st.input}
                    disabled={st.solved}
                    placeholder="Твоя відповідь"
                    inputMode="decimal"
                    spellCheck={false}
                    aria-label={part.label || `Відповідь ${i + 1}`}
                    onChange={(e) => patch(i, { input: e.target.value, status: null })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") check(i);
                    }}
                  />
                  {part.unit && <span className="task-unit">{part.unit}</span>}
                </div>
                <button type="button" className="island-cta" disabled={st.solved || !st.input.trim()} onClick={() => check(i)}>
                  {st.solved ? <Check size={15} /> : "Перевірити"}
                </button>
              </div>

              {st.status && (
                <div key={st.tries + st.status} className={"task-result is-" + st.status} role="status">
                  {st.status === "ok" && (
                    <>
                      <Check size={16} />
                      {st.tries > 1 ? `Правильно, з ${st.tries}-ї спроби` : "Правильно, з першої спроби"}
                    </>
                  )}
                  {st.status === "bad" && "Не зовсім. Перевір ще раз"}
                  {st.status === "unit" && `Схоже, річ в одиницях: відповідь потрібна ${part.unit ? "в " + part.unit : "в тих, що на кресленні"}`}
                  {st.status === "invalid" && "Не вдалося розібрати відповідь"}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {allSolved ? (
        <div className="task-done" role="status">
          <Check size={18} />
          <div>
            <strong>{total > 1 ? "Усе розв'язано!" : "Готово!"}</strong>
            <span>
              {tries} {plural(tries, "перевірка", "перевірки", "перевірок")}
            </span>
          </div>
        </div>
      ) : (
        <div className="task-hint">Можна числом або виразом: 12, 3,5, 6*4/2, sqrt(2)</div>
      )}

      {hintsShown > 0 && (
        <ol className="task-hints">
          {task.hints.slice(0, hintsShown).map((h, i) => (
            <li key={i}>{h}</li>
          ))}
        </ol>
      )}

      {solutionShown && (
        <div className="task-solution">
          <div className="task-solution-title">Розв'язок</div>
          <p className="task-text">{task.solution}</p>
        </div>
      )}

      <div className="task-actions">
        {hintsShown < task.hints.length && !allSolved && (
          <button type="button" className="task-link-btn" onClick={() => setHintsShown((n) => n + 1)}>
            <Lightbulb size={13} /> Підказка ({hintsShown + 1} з {task.hints.length})
          </button>
        )}
        {canShowSolution && !solutionShown && (
          <button type="button" className="task-link-btn" onClick={() => setSolutionShown(true)}>
            Показати розв'язок
          </button>
        )}
        <button type="button" className="task-link-btn" onClick={onReset}>
          Скинути креслення
        </button>
        <button type="button" className="task-link-btn" onClick={onExit}>
          Вийти із завдання
        </button>
      </div>
    </>
  );
}

/* ───────────── режим вчителя ───────────── */

interface DraftPart {
  label: string;
  answer: string;
  tolerance: number;
  unit: string;
}

interface Draft {
  title: string;
  text: string;
  parts: DraftPart[];
  hints: string;
  solution: string;
}

const newDraftPart = (): DraftPart => ({ label: "", answer: "", tolerance: 1, unit: "" });

/** Чернетка живе поза компонентом, щоб не пропадати, коли панель закрили або відкрили перегляд завдання */
let draftCache: Draft = { title: "", text: "", parts: [newDraftPart()], hints: "", solution: "" };

function Compose({
  measures,
  buildTask,
  onOpenTask,
}: Pick<TaskPanelProps, "measures" | "buildTask" | "onOpenTask">) {
  const [draft, setDraftState] = useState<Draft>(draftCache);
  const [active, setActive] = useState(0);
  const [link, setLink] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");

  const setDraft = (next: Draft) => {
    draftCache = next;
    setDraftState(next);
    setNote(null);
  };
  const setPart = (i: number, p: Partial<DraftPart>) =>
    setDraft({ ...draft, parts: draft.parts.map((x, k) => (k === i ? { ...x, ...p } : x)) });

  const parsed = useMemo(() => draft.parts.map((p) => parseAnswer(p.answer)), [draft.parts]);
  const hintList = draft.hints
    .split("\n")
    .map((h) => h.trim())
    .filter(Boolean)
    .slice(0, MAX_HINTS);

  function assemble(): Task | null {
    const bad = parsed.findIndex((v) => v === null);
    if (bad >= 0) {
      setNote(
        draft.parts.length > 1
          ? `Питання ${bad + 1}: введіть відповідь числом або виразом`
          : "Введіть відповідь числом або виразом"
      );
      return null;
    }
    return buildTask({
      title: draft.title.trim() || "Завдання",
      text: draft.text.trim(),
      parts: draft.parts.map((p, i) => ({
        label: p.label.trim(),
        answer: parsed[i] as number,
        tolerance: p.tolerance,
        unit: p.unit.trim(),
      })),
      hints: hintList,
      solution: draft.solution.trim(),
    });
  }

  async function make() {
    const t = assemble();
    if (!t) return;
    const url = await taskLink(t);
    setLink(url);
    setNote(url.length > 8000 ? "Посилання дуже довге: спростіть креслення" : null);
  }

  function preview() {
    const t = assemble();
    if (t) onOpenTask(t);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setNote("Посилання скопійовано");
    } catch {
      setNote("Не вдалося скопіювати: виділіть посилання вручну");
    }
  }

  async function openPasted() {
    const t = await decodeTask(codeFromLink(pasted));
    if (t) {
      setPasted("");
      onOpenTask(t);
    } else {
      setNote("Не вдалося відкрити завдання з цього посилання");
    }
  }

  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <>
      <div className="task-hint">Побудуй креслення-умову, напиши питання й відповіді, і діліться посиланням.</div>

      <input
        className="task-input"
        value={draft.title}
        placeholder="Назва завдання"
        onChange={(e) => setDraft({ ...draft, title: e.target.value })}
      />
      <textarea
        className="task-input task-textarea"
        value={draft.text}
        placeholder="Умова: наприклад, «Знайдіть площу △ABC»"
        onChange={(e) => setDraft({ ...draft, text: e.target.value })}
      />

      <div className="task-section">Відповіді</div>
      {draft.parts.map((p, i) => (
        <div key={i} className={"task-part is-edit" + (active === i ? " is-active" : "")} onFocus={() => setActive(i)}>
          <div className="task-answer-row">
            <input
              className="task-input"
              value={p.label}
              placeholder={draft.parts.length > 1 ? `Питання ${i + 1}` : "Що знайти (необов'язково)"}
              onChange={(e) => setPart(i, { label: e.target.value })}
            />
            {draft.parts.length > 1 && (
              <button
                type="button"
                className="task-icon-btn"
                title="Прибрати питання"
                onClick={() => {
                  setDraft({ ...draft, parts: draft.parts.filter((_, k) => k !== i) });
                  setActive(0);
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <div className="task-answer-row">
            <div className="task-field">
              <input
                className="task-input"
                value={p.answer}
                placeholder="Правильна відповідь"
                inputMode="decimal"
                spellCheck={false}
                onChange={(e) => setPart(i, { answer: e.target.value })}
              />
              <input
                className="task-unit-input"
                value={p.unit}
                placeholder="од."
                maxLength={12}
                aria-label="Одиниця виміру"
                onChange={(e) => setPart(i, { unit: e.target.value })}
              />
            </div>
            <select
              className="task-select"
              value={p.tolerance}
              onChange={(e) => setPart(i, { tolerance: Number(e.target.value) })}
              title="Допуск"
            >
              {TOLERANCES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      ))}

      {draft.parts.length < MAX_PARTS && (
        <button
          type="button"
          className="task-link-btn task-add"
          onClick={() => {
            setDraft({ ...draft, parts: [...draft.parts, newDraftPart()] });
            setActive(draft.parts.length);
          }}
        >
          <Plus size={13} /> Ще одне питання
        </button>
      )}

      {measures.length > 0 && (
        <div className="task-measures">
          <span className="task-measures-label">
            Взяти з виділеної фігури{draft.parts.length > 1 ? ` (для питання ${active + 1})` : ""}
          </span>
          {measures.map((m) => (
            <button
              key={m.label}
              type="button"
              className="rule-chip"
              onClick={() => setPart(Math.min(active, draft.parts.length - 1), { answer: String(m.value), unit: m.unit, label: draft.parts[Math.min(active, draft.parts.length - 1)].label || m.label })}
            >
              {m.label} = {m.value}
              {m.unit ? ` ${m.unit}` : ""}
            </button>
          ))}
        </div>
      )}

      <details className="task-more">
        <summary>Підказки й розв'язок</summary>
        <textarea
          className="task-input task-textarea"
          value={draft.hints}
          placeholder={`Підказки, кожна з нового рядка (до ${MAX_HINTS})`}
          onChange={(e) => setDraft({ ...draft, hints: e.target.value })}
        />
        <textarea
          className="task-input task-textarea"
          value={draft.solution}
          placeholder="Розв'язок: учень відкриє його після двох невдалих спроб"
          onChange={(e) => setDraft({ ...draft, solution: e.target.value })}
        />
      </details>

      <div className="task-actions">
        <button type="button" className="island-cta task-make" onClick={() => void make()}>
          Створити посилання
        </button>
        <button type="button" className="task-link-btn" onClick={preview}>
          Спробувати як учень
        </button>
      </div>

      {link && (
        <div className="task-linkbox">
          <input className="task-input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="task-link-btn" onClick={() => void copy()}>
            Копіювати
          </button>
          {canShare && (
            <button
              type="button"
              className="task-icon-btn"
              title="Поділитися"
              onClick={() => void navigator.share({ title: draft.title || "Завдання", url: link }).catch(() => {})}
            >
              <Share2 size={14} />
            </button>
          )}
        </div>
      )}
      {note && <div className="task-note">{note}</div>}

      <div className="task-divider" />
      <div className="task-hint">Отримали посилання на завдання? Вставте його:</div>
      <div className="task-answer-row">
        <input className="task-input" value={pasted} placeholder="https://…#task=…" onChange={(e) => setPasted(e.target.value)} />
        <button type="button" className="task-link-btn" onClick={() => void openPasted()} disabled={!pasted.trim()}>
          Відкрити
        </button>
      </div>
    </>
  );
}

export function TaskPanel(props: TaskPanelProps) {
  const { isOpen, onClose, task, taskKey, onOpenTask, onExit, onReset, measures, buildTask } = props;
  const { mounted, closing } = usePresence(isOpen, 220);
  if (!mounted) return null;

  return (
    <aside className="rules-panel task-panel" data-state={closing ? "closed" : "open"} aria-label="Завдання">
      <div className="rules-head">
        <span className="rules-title">{task ? "Завдання" : "Скласти завдання"}</span>
        <button type="button" className="rules-close" onClick={onClose} title="Закрити">
          <X size={16} />
        </button>
      </div>
      <div className="task-body">
        {task ? (
          <Solve key={taskKey} task={task} onExit={onExit} onReset={onReset} />
        ) : (
          <Compose measures={measures} buildTask={buildTask} onOpenTask={onOpenTask} />
        )}
      </div>
    </aside>
  );
}
