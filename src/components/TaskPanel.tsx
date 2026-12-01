import { useMemo, useState } from "react";
import { Check, Lightbulb, Plus, Share2, X } from "lucide-react";
import {
  MAX_GRADE,
  MAX_HINTS,
  MAX_OPTIONS,
  MAX_PARTS,
  MAX_TEXT_ANSWERS,
  TASK_CHECK_MODES,
  TASK_CHECK_MODE_INFO,
  TASK_KIND_INFO,
  TASK_MODES,
  TASK_MODE_INFO,
  checkPart,
  codeFromLink,
  correctAnswerText,
  decodeResult,
  decodeTask,
  gradeFromMarks,
  gradeResponses,
  parseAnswer,
  responseText,
  resultLink,
  sharedLinkKind,
  taskLink,
  type ChoiceTaskPart,
  type PartResponse,
  type Task,
  type TaskCheckMode,
  type TaskMode,
  type TaskPart,
  type TaskPartKind,
  type TaskResult,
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
  mode: TaskMode;
  checkMode: TaskCheckMode;
  parts: TaskPart[];
  hints: string[];
  solution: string;
  showHints: boolean;
  showSolution: boolean;
  allowReset: boolean;
}

interface TaskPanelProps {
  isOpen: boolean;
  onClose: () => void;
  /** активне завдання (режим учня); null — режим вчителя */
  task: Task | null;
  /** робота учня на перевірку; має пріоритет над task */
  result: TaskResult | null;
  /** змінюється з кожним відкритим завданням: скидає стан розв'язування */
  taskKey: number;
  onOpenTask: (t: Task) => void;
  onOpenResult: (r: TaskResult) => void;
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

const isChoice = (part: TaskPart): part is ChoiceTaskPart => part.kind === "choice" || part.kind === "multiple";

const partName = (part: TaskPart, i: number) => part.label || `Питання ${i + 1}`;

/* ───────────── режим учня ───────────── */

type Status = "ok" | "bad" | "invalid" | "unit";

interface PartState {
  input: string;
  selected: number[];
  status: Status | null;
  tries: number;
  solved: boolean;
}

const emptyPart = (): PartState => ({ input: "", selected: [], status: null, tries: 0, solved: false });

function Solve({ task, onExit, onReset }: { task: Task; onExit: () => void; onReset: () => void }) {
  const [parts, setParts] = useState<PartState[]>(() => task.parts.map(emptyPart));
  const [hintsShown, setHintsShown] = useState(0);
  const [solutionShown, setSolutionShown] = useState(false);
  const [studentName, setStudentName] = useState(() => {
    try {
      return localStorage.getItem("gusine:student") ?? "";
    } catch {
      return "";
    }
  });
  const [submittedLink, setSubmittedLink] = useState("");
  const [submitNote, setSubmitNote] = useState<string | null>(null);

  const manual = task.checkMode === "manual";
  const viewOnly = task.mode === "view";
  const hasNumber = task.parts.some((p) => p.kind === "number");
  const solvedCount = parts.filter((p) => p.solved).length;
  const total = task.parts.length;
  const allSolved = solvedCount === total;
  const tries = parts.reduce((n, p) => n + p.tries, 0);
  const failedTries = parts.reduce((n, p) => n + Math.max(0, p.tries - (p.solved ? 1 : 0)), 0);
  const canShowSolution = !!task.solution && task.showSolution && (allSolved || failedTries >= 2);
  const canCheck = (i: number) => {
    const st = parts[i];
    const part = task.parts[i];
    if (st.solved) return false;
    return isChoice(part) ? st.selected.length > 0 : st.input.trim().length > 0;
  };

  const responses = (): PartResponse[] =>
    task.parts.map((part, i) => (isChoice(part) ? parts[i].selected : parts[i].input));

  const patch = (i: number, next: Partial<PartState>) =>
    setParts((cur) => cur.map((p, k) => (k === i ? { ...p, ...next } : p)));

  function toggleChoice(i: number, option: number, kind: TaskPartKind) {
    const st = parts[i];
    if (st.solved) return;
    const selected =
      kind === "choice" ? [option] : st.selected.includes(option) ? st.selected.filter((x) => x !== option) : [...st.selected, option];
    patch(i, { selected, status: null });
  }

  function check(i: number) {
    const part = task.parts[i];
    const st = parts[i];
    if (st.solved) return;
    const response = isChoice(part) ? st.selected : st.input;
    const r = checkPart(part, response);
    if (r.invalid) {
      patch(i, { status: "invalid" });
      return;
    }
    if (r.ok) patch(i, { status: "ok", tries: st.tries + 1, solved: true });
    else patch(i, { status: r.unitSlip ? "unit" : "bad", tries: st.tries + 1 });
  }

  function validateAll(): boolean {
    let ok = true;
    const next = task.parts.map((part, i) => {
      const st = parts[i];
      const response = isChoice(part) ? st.selected : st.input;
      const r = checkPart(part, response);
      if (r.invalid) {
        ok = false;
        return { ...st, status: "invalid" as Status };
      }
      return st;
    });
    setParts(next);
    return ok;
  }

  async function submit() {
    if (!validateAll()) {
      setSubmitNote("Заповніть усі питання, щоб надіслати роботу");
      return;
    }
    const name = studentName.trim() || "Учень";
    try {
      localStorage.setItem("gusine:student", name);
    } catch {
      /* сховище недоступне — не критично */
    }
    const answerList = responses();
    const auto = gradeResponses(task, answerList);
    const result: TaskResult = {
      v: 1,
      task,
      student: name,
      responses: answerList,
      submittedAt: Date.now(),
      ...(manual ? {} : { grade: auto.grade, review: { correct: auto.correct, note: "", gradedAt: Date.now() } }),
    };
    setSubmittedLink(await resultLink(result));
    setSubmitNote(null);
  }

  async function copySubmitted() {
    try {
      await navigator.clipboard.writeText(submittedLink);
      setSubmitNote("Посилання на роботу скопійовано");
    } catch {
      setSubmitNote("Не вдалося скопіювати: виділіть посилання вручну");
    }
  }

  const invalidMessage = (part: TaskPart) =>
    isChoice(part) ? "Виберіть хоча б один варіант" : part.kind === "text" ? "Введіть відповідь" : "Не вдалося розібрати відповідь";

  return (
    <>
      <div className="task-title">{task.title}</div>
      <div className="task-badges">
        <span className={"task-mode-badge is-" + task.mode}>{TASK_MODE_INFO[task.mode].label}</span>
        <span className={"task-check-badge is-" + task.checkMode}>
          {TASK_CHECK_MODE_INFO[task.checkMode].label}
        </span>
      </div>
      {task.text && <p className="task-text">{task.text}</p>}

      {viewOnly && (
        <div className="task-locked">
          <span>Це завдання лише для перегляду: креслення й відповіді змінювати не можна.</span>
        </div>
      )}
      {task.mode === "solve" && (
        <div className="task-hint">Креслення заблоковане — зосередься на відповідях.</div>
      )}
      {manual && !viewOnly && (
        <div className="task-hint">Відповіді перевірить учитель після того, як ви надішлете роботу.</div>
      )}

      {!viewOnly && total > 1 && (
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
            <div key={i} className={"task-part" + (st.solved ? " is-solved" : "") + (viewOnly ? " is-view" : "")}>
              <div className="task-part-head">
                {(part.label || total > 1) && <div className="task-part-label">{partName(part, i)}</div>}
                <span className="task-part-kind">{TASK_KIND_INFO[part.kind].short}</span>
              </div>

              {isChoice(part) && (
                <div className="task-choices" role={part.kind === "choice" ? "radiogroup" : "group"} aria-label={partName(part, i)}>
                  {part.options.map((option, k) => {
                    const on = st.selected.includes(k);
                    const correct = st.solved && part.correct.includes(k);
                    const wrong = st.status === "bad" && on && !part.correct.includes(k);
                    return (
                      <button
                        key={k}
                        type="button"
                        role={part.kind === "choice" ? "radio" : "checkbox"}
                        aria-checked={on}
                        disabled={st.solved || viewOnly}
                        className={
                          "task-choice" +
                          (on ? " is-selected" : "") +
                          (correct ? " is-correct" : "") +
                          (wrong ? " is-wrong" : "")
                        }
                        onClick={() => toggleChoice(i, k, part.kind)}
                      >
                        <span
                          className={
                            "task-choice-mark" +
                            (part.kind === "multiple" ? " is-square" : "") +
                            (on ? " is-on" : "")
                          }
                        >
                          {on && <Check size={12} />}
                        </span>
                        <span>{option}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {part.kind === "text" && (
                <div className="task-answer-row">
                  <div className="task-field">
                    <input
                      className="task-input"
                      value={st.input}
                      disabled={st.solved || viewOnly}
                      placeholder="Твоя відповідь"
                      spellCheck={false}
                      aria-label={partName(part, i)}
                      onChange={(e) => patch(i, { input: e.target.value, status: null })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !manual) check(i);
                      }}
                    />
                    {part.unit && <span className="task-unit">{part.unit}</span>}
                  </div>
                </div>
              )}

              {part.kind === "number" && (
                <div className="task-answer-row">
                  <div className="task-field">
                    <input
                      className="task-input"
                      value={st.input}
                      disabled={st.solved || viewOnly}
                      placeholder="Твоя відповідь"
                      inputMode="decimal"
                      spellCheck={false}
                      aria-label={partName(part, i)}
                      onChange={(e) => patch(i, { input: e.target.value, status: null })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !manual) check(i);
                      }}
                    />
                    {part.unit && <span className="task-unit">{part.unit}</span>}
                  </div>
                </div>
              )}

              {!viewOnly && !manual && (
                <div className="task-part-actions">
                  <button
                    type="button"
                    className="island-cta"
                    disabled={st.solved || !canCheck(i)}
                    onClick={() => check(i)}
                  >
                    {st.solved ? <Check size={15} /> : "Перевірити"}
                  </button>
                </div>
              )}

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
                  {st.status === "invalid" && invalidMessage(part)}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!viewOnly && !manual &&
        (allSolved ? (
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
          hasNumber && <div className="task-hint">Можна числом або виразом: 12, 3,5, 6*4/2, sqrt(2)</div>
        ))}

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

      {!viewOnly && (
        <div className="task-submit">
          <div className="task-section">Надіслати вчителю</div>
          <input
            className="task-input"
            value={studentName}
            placeholder="Твоє ім'я"
            maxLength={80}
            onChange={(e) => setStudentName(e.target.value)}
          />
          <div className="task-actions">
            <button type="button" className="island-cta task-make" onClick={() => void submit()}>
              Створити лінк-результат
            </button>
            {submittedLink && (
              <button type="button" className="task-link-btn" onClick={() => void copySubmitted()}>
                Копіювати
              </button>
            )}
          </div>
          {submittedLink && (
            <input
              className="task-input"
              readOnly
              value={submittedLink}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="Посилання на роботу"
            />
          )}
          {submitNote && <div className="task-note">{submitNote}</div>}
        </div>
      )}

      <div className="task-actions">
        {task.showHints && hintsShown < task.hints.length && !allSolved && (
          <button type="button" className="task-link-btn" onClick={() => setHintsShown((n) => n + 1)}>
            <Lightbulb size={13} /> Підказка ({hintsShown + 1} з {task.hints.length})
          </button>
        )}
        {canShowSolution && !solutionShown && (
          <button type="button" className="task-link-btn" onClick={() => setSolutionShown(true)}>
            Показати розв'язок
          </button>
        )}
        {task.allowReset && (
          <button type="button" className="task-link-btn" onClick={onReset}>
            Скинути креслення
          </button>
        )}
        <button type="button" className="task-link-btn" onClick={onExit}>
          Вийти із завдання
        </button>
      </div>
    </>
  );
}

/* ───────────── перевірка роботи вчителем ───────────── */

function Review({ result, onExit }: { result: TaskResult; onExit: () => void }) {
  const auto = useMemo(() => gradeResponses(result.task, result.responses), [result]);
  const [correct, setCorrect] = useState<boolean[]>(() => result.review?.correct ?? auto.correct);
  const [grade, setGrade] = useState<number>(() => result.grade ?? auto.grade);
  const [note, setNote] = useState(result.review?.note ?? "");
  const [link, setLink] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const total = result.task.parts.length;
  const solved = correct.filter(Boolean).length;
  const computed = gradeFromMarks(correct);

  async function makeGraded() {
    const graded: TaskResult = {
      ...result,
      grade,
      review: { correct, note: note.trim(), gradedAt: Date.now() },
    };
    setLink(await resultLink(graded));
    setMessage(null);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Оцінений лінк скопійовано");
    } catch {
      setMessage("Не вдалося скопіювати: виділіть посилання вручну");
    }
  }

  return (
    <>
      <div className="task-title">Перевірка роботи</div>
      <div className="task-review-meta">
        <span>{result.student}</span>
        <span>{new Date(result.submittedAt).toLocaleString("uk-UA")}</span>
      </div>

      <div className="task-grade-banner">
        <div>
          <strong>{grade}</strong>
          <span>з {MAX_GRADE}</span>
        </div>
        <div className="task-grade-detail">
          Правильно: {solved} з {total}
          <span className="task-hint">Автоматично: {auto.solved} з {total} → {auto.grade} балів</span>
        </div>
      </div>

      <div className="task-title">{result.task.title}</div>
      {result.task.text && <p className="task-text">{result.task.text}</p>}

      <div className="task-parts">
        {result.task.parts.map((part, i) => (
          <div key={i} className={"task-review-part" + (correct[i] ? " is-correct" : "")}>
            <div className="task-part-head">
              <div className="task-part-label">{partName(part, i)}</div>
              <span className="task-part-kind">{TASK_KIND_INFO[part.kind].short}</span>
            </div>
            <div className="task-review-row">
              <span>Учень:</span>
              <span>{responseText(part, result.responses[i])}</span>
            </div>
            <div className="task-review-row">
              <span>Правильно:</span>
              <span>{correctAnswerText(part)}</span>
            </div>
            <div className="task-review-actions">
              <span className={"task-auto-badge " + (auto.correct[i] ? "is-ok" : "is-bad")}>
                авто: {auto.correct[i] ? "правильно" : "помилка"}
              </span>
              <button
                type="button"
                className={"task-link-btn" + (correct[i] ? " is-on" : "")}
                onClick={() => setCorrect((cur) => cur.map((v, k) => (k === i ? !v : v)))}
              >
                {correct[i] ? "Зараховано" : "Зарахувати"}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="task-section">Оцінка за 12-бальною шкалою</div>
      <div className="task-grade-controls">
        <select className="task-select" value={grade} onChange={(e) => setGrade(Number(e.target.value))} aria-label="Оцінка">
          {Array.from({ length: MAX_GRADE }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n} балів
            </option>
          ))}
        </select>
        <button type="button" className="task-link-btn" onClick={() => setGrade(computed)}>
          За зарахованими ({computed})
        </button>
        <button type="button" className="task-link-btn" onClick={() => setGrade(auto.grade)}>
          Як авто ({auto.grade})
        </button>
      </div>

      <textarea
        className="task-input task-textarea"
        value={note}
        placeholder="Коментар для учня (необов'язково)"
        onChange={(e) => setNote(e.target.value)}
      />

      <div className="task-actions">
        <button type="button" className="island-cta task-make" onClick={() => void makeGraded()}>
          Створити оцінений лінк
        </button>
        {link && (
          <button type="button" className="task-link-btn" onClick={() => void copy()}>
            Копіювати
          </button>
        )}
        <button type="button" className="task-link-btn" onClick={onExit}>
          Вийти
        </button>
      </div>

      {link && (
        <input className="task-input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Оцінений результат" />
      )}
      {message && <div className="task-note">{message}</div>}
    </>
  );
}

/* ───────────── режим вчителя ───────────── */

interface DraftOption {
  text: string;
  correct: boolean;
}

interface DraftPart {
  kind: TaskPartKind;
  label: string;
  unit: string;
  answer: string;
  tolerance: number;
  options: DraftOption[];
  answers: string;
}

interface Draft {
  title: string;
  text: string;
  mode: TaskMode;
  checkMode: TaskCheckMode;
  parts: DraftPart[];
  hints: string;
  solution: string;
  showHints: boolean;
  showSolution: boolean;
  allowReset: boolean;
}

const newOption = (correct = false): DraftOption => ({ text: "", correct });

const newDraftPart = (kind: TaskPartKind = "number"): DraftPart => ({
  kind,
  label: "",
  unit: "",
  answer: "",
  tolerance: 1,
  options: kind === "choice" || kind === "multiple" ? [newOption(true), newOption()] : [],
  answers: "",
});

/** Чернетка живе поза компонентом, щоб не пропадати, коли панель закрили або відкрили перегляд завдання */
let draftCache: Draft = {
  title: "",
  text: "",
  mode: "solve",
  checkMode: "auto",
  parts: [newDraftPart()],
  hints: "",
  solution: "",
  showHints: true,
  showSolution: true,
  allowReset: true,
};

function Compose({
  measures,
  buildTask,
  onOpenTask,
  onOpenResult,
}: Pick<TaskPanelProps, "measures" | "buildTask" | "onOpenTask" | "onOpenResult">) {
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

  const parsed = useMemo(
    () => draft.parts.map((p) => (p.kind === "number" ? parseAnswer(p.answer) : null)),
    [draft.parts]
  );
  const hintList = draft.hints
    .split("\n")
    .map((h) => h.trim())
    .filter(Boolean)
    .slice(0, MAX_HINTS);

  function changeKind(i: number, kind: TaskPartKind) {
    const p = draft.parts[i];
    let options =
      kind === "choice" || kind === "multiple"
        ? p.options.length >= 2
          ? p.options
          : [newOption(true), newOption()]
        : p.options;
    if (kind === "choice") {
      let taken = false;
      options = options.map((o) => {
        const correct = o.correct && !taken;
        if (correct) taken = true;
        return { ...o, correct };
      });
    }
    setPart(i, { kind, options });
  }

  function toggleCorrect(i: number, k: number) {
    const p = draft.parts[i];
    const options = p.options.map((o, x) =>
      p.kind === "choice" ? { ...o, correct: x === k } : x === k ? { ...o, correct: !o.correct } : o
    );
    setPart(i, { options });
  }

  function addOption(i: number) {
    const p = draft.parts[i];
    if (p.options.length >= MAX_OPTIONS) return;
    setPart(i, { options: [...p.options, newOption()] });
  }

  function removeOption(i: number, k: number) {
    const p = draft.parts[i];
    if (p.options.length <= 2) return;
    setPart(i, { options: p.options.filter((_, x) => x !== k) });
  }

  function assemble(): Task | null {
    const built: TaskPart[] = [];
    for (let i = 0; i < draft.parts.length; i++) {
      const p = draft.parts[i];
      const label = p.label.trim();
      const unit = p.unit.trim();

      if (p.kind === "number") {
        const answer = parsed[i];
        if (answer === null) {
          setNote(draft.parts.length > 1 ? `Питання ${i + 1}: введіть відповідь числом або виразом` : "Введіть відповідь числом або виразом");
          return null;
        }
        built.push({ kind: "number", label, unit, answer, tolerance: p.tolerance });
        continue;
      }

      if (p.kind === "text") {
        const answers = p.answers
          .split("\n")
          .map((a) => a.trim())
          .filter(Boolean)
          .slice(0, MAX_TEXT_ANSWERS);
        if (answers.length === 0) {
          setNote(`Питання ${i + 1}: додайте хоча б одну прийнятну відповідь`);
          return null;
        }
        built.push({ kind: "text", label, unit, answers });
        continue;
      }

      const entries = p.options
        .map((o) => ({ text: o.text.trim(), correct: o.correct }))
        .filter((o) => o.text)
        .slice(0, MAX_OPTIONS);
      const options = entries.map((o) => o.text);
      const correct = entries.map((o, k) => (o.correct ? k : -1)).filter((k) => k >= 0);
      if (options.length < 2) {
        setNote(`Питання ${i + 1}: потрібно щонайменше два непорожні варіанти`);
        return null;
      }
      if (correct.length === 0) {
        setNote(`Питання ${i + 1}: позначте правильний варіант`);
        return null;
      }
      if (p.kind === "choice" && correct.length !== 1) {
        setNote(`Питання ${i + 1}: для одного варіанта має бути рівно одна правильна відповідь`);
        return null;
      }
      built.push({ kind: p.kind, label, unit, options, correct });
    }

    return buildTask({
      title: draft.title.trim() || "Завдання",
      text: draft.text.trim(),
      mode: draft.mode,
      checkMode: draft.checkMode,
      parts: built,
      hints: hintList,
      solution: draft.solution.trim(),
      showHints: draft.showHints,
      showSolution: draft.showSolution,
      allowReset: draft.allowReset,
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
    const kind = sharedLinkKind(pasted);
    const code = codeFromLink(pasted);
    if (kind === "study") {
      setNote("Це посилання на урок. Відкрийте його через кнопку «Урок».");
      return;
    }
    if (kind === "result") {
      const r = await decodeResult(code);
      if (r) {
        setPasted("");
        onOpenResult(r);
        return;
      }
    } else {
      const t = await decodeTask(code);
      if (t) {
        setPasted("");
        onOpenTask(t);
        return;
      }
      const r = await decodeResult(code);
      if (r) {
        setPasted("");
        onOpenResult(r);
        return;
      }
    }
    setNote("Не вдалося відкрити завдання з цього посилання");
  }

  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const activePart = draft.parts[Math.min(active, draft.parts.length - 1)];

  return (
    <>
      <div className="task-hint">Побудуй креслення-умову, додай питання різних типів і поділись посиланням.</div>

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

      <div className="task-section">Доступ учня</div>
      <div className="task-mode-grid">
        {TASK_MODES.map((m) => (
          <button
            key={m}
            type="button"
            className={"task-mode-card" + (draft.mode === m ? " is-active" : "")}
            onClick={() => setDraft({ ...draft, mode: m })}
          >
            <strong>{TASK_MODE_INFO[m].label}</strong>
            <span>{TASK_MODE_INFO[m].hint}</span>
          </button>
        ))}
      </div>

      <div className="task-section">Перевірка</div>
      <div className="task-mode-grid">
        {TASK_CHECK_MODES.map((m) => (
          <button
            key={m}
            type="button"
            className={"task-mode-card" + (draft.checkMode === m ? " is-active" : "")}
            onClick={() => setDraft({ ...draft, checkMode: m })}
          >
            <strong>{TASK_CHECK_MODE_INFO[m].label}</strong>
            <span>{TASK_CHECK_MODE_INFO[m].hint}</span>
          </button>
        ))}
      </div>

      <div className="task-toggles">
        <label className="task-toggle">
          <input
            type="checkbox"
            checked={draft.showHints}
            onChange={(e) => setDraft({ ...draft, showHints: e.target.checked })}
          />
          <span>Показувати підказки</span>
        </label>
        <label className="task-toggle">
          <input
            type="checkbox"
            checked={draft.showSolution}
            onChange={(e) => setDraft({ ...draft, showSolution: e.target.checked })}
          />
          <span>Дозволити відкрити розв'язок</span>
        </label>
        <label className="task-toggle">
          <input
            type="checkbox"
            checked={draft.allowReset}
            onChange={(e) => setDraft({ ...draft, allowReset: e.target.checked })}
          />
          <span>Дозволити скидання креслення</span>
        </label>
      </div>

      <div className="task-section">Питання</div>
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

          <div className="task-type-pills" role="group" aria-label="Тип питання">
            {(["number", "choice", "multiple", "text"] as TaskPartKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                className={"task-type-pill" + (p.kind === kind ? " is-active" : "")}
                onClick={() => changeKind(i, kind)}
              >
                {TASK_KIND_INFO[kind].label}
              </button>
            ))}
          </div>

          {p.kind === "number" && (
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
          )}

          {(p.kind === "choice" || p.kind === "multiple") && (
            <div className="task-options">
              {p.options.map((o, k) => (
                <div key={k} className="task-option-row">
                  <button
                    type="button"
                    className={
                      "task-option-mark" +
                      (p.kind === "multiple" ? " is-square" : "") +
                      (o.correct ? " is-on" : "")
                    }
                    title={o.correct ? "Правильний варіант" : "Позначити правильним"}
                    aria-pressed={o.correct}
                    onClick={() => toggleCorrect(i, k)}
                  >
                    {o.correct && <Check size={12} />}
                  </button>
                  <input
                    className="task-input"
                    value={o.text}
                    placeholder={`Варіант ${k + 1}`}
                    onChange={(e) =>
                      setPart(i, {
                        options: p.options.map((x, n) => (n === k ? { ...x, text: e.target.value } : x)),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="task-icon-btn"
                    title="Прибрати варіант"
                    disabled={p.options.length <= 2}
                    onClick={() => removeOption(i, k)}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
              {p.options.length < MAX_OPTIONS && (
                <button type="button" className="task-link-btn task-add" onClick={() => addOption(i)}>
                  <Plus size={13} /> Ще варіант
                </button>
              )}
            </div>
          )}

          {p.kind === "text" && (
            <textarea
              className="task-input task-textarea"
              value={p.answers}
              placeholder={`Прийнятні відповіді, кожна з нового рядка (до ${MAX_TEXT_ANSWERS})`}
              onChange={(e) => setPart(i, { answers: e.target.value })}
            />
          )}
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
            Взяти з виділеної фігури{draft.parts.length > 1 ? ` (для питання ${Math.min(active, draft.parts.length - 1) + 1})` : ""}
          </span>
          {measures.map((m) => (
            <button
              key={m.label}
              type="button"
              className="rule-chip"
              onClick={() => {
                const idx = Math.min(active, draft.parts.length - 1);
                const current = draft.parts[idx];
                setPart(idx, {
                  kind: "number",
                  answer: String(m.value),
                  unit: m.unit,
                  label: current.label || m.label,
                });
              }}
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

      {activePart && activePart.kind !== "number" && (
        <div className="task-hint">Швидке заповнення числами працює лише для питань типу «число».</div>
      )}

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
      <div className="task-hint">Отримали посилання на завдання або роботу учня? Вставте його:</div>
      <div className="task-answer-row">
        <input className="task-input" value={pasted} placeholder="https://…#task=… або #result=…" onChange={(e) => setPasted(e.target.value)} />
        <button type="button" className="task-link-btn" onClick={() => void openPasted()} disabled={!pasted.trim()}>
          Відкрити
        </button>
      </div>
    </>
  );
}

export function TaskPanel(props: TaskPanelProps) {
  const { isOpen, onClose, task, result, taskKey, onOpenTask, onOpenResult, onExit, onReset, measures, buildTask } = props;
  const { mounted, closing } = usePresence(isOpen, 220);
  if (!mounted) return null;

  return (
    <aside className="rules-panel task-panel" data-state={closing ? "closed" : "open"} aria-label="Завдання">
      <div className="rules-head">
        <span className="rules-title">{result ? "Перевірка роботи" : task ? "Завдання" : "Скласти завдання"}</span>
        <button type="button" className="rules-close" onClick={onClose} title="Закрити">
          <X size={16} />
        </button>
      </div>
      <div className="task-body">
        {result ? (
          <Review key={taskKey} result={result} onExit={onExit} />
        ) : task ? (
          <Solve key={taskKey} task={task} onExit={onExit} onReset={onReset} />
        ) : (
          <Compose measures={measures} buildTask={buildTask} onOpenTask={onOpenTask} onOpenResult={onOpenResult} />
        )}
      </div>
    </aside>
  );
}
