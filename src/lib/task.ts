import { compile } from "./algebra";
import { parseScene, type SavedScene } from "./storage";

/**
 * Завдання: креслення-умова + питання + відповіді.
 * Ділитися можна посиланням (#task=…): сервер не потрібен, усе лежить у самому посиланні.
 * Відповіді видно тому, хто вміє читати посилання, тож це класна робота, а не іспит.
 *
 * v3 додає типи питань (число, вибір, текст) і режими доступу учня.
 */
export type TaskMode = "view" | "solve" | "edit";

/** Як перевіряти роботу: одразу на пристрої учня чи вручну вчителем */
export type TaskCheckMode = "auto" | "manual";

export type TaskPartKind = "number" | "choice" | "multiple" | "text";

interface TaskPartBase {
  /** назва питання: «Площа», «∠B»; може бути порожньою */
  label: string;
  /** що писати біля поля: «см», «см²», «°» */
  unit: string;
}

export interface NumberTaskPart extends TaskPartBase {
  kind: "number";
  answer: number;
  /** допуск у відсотках від відповіді; 0 — лише точний збіг */
  tolerance: number;
}

export interface ChoiceTaskPart extends TaskPartBase {
  kind: "choice" | "multiple";
  options: string[];
  /** індекси правильних варіантів */
  correct: number[];
}

export interface TextTaskPart extends TaskPartBase {
  kind: "text";
  /** прийнятні варіанти написання */
  answers: string[];
}

export type TaskPart = NumberTaskPart | ChoiceTaskPart | TextTaskPart;

export interface Task {
  v: 3;
  title: string;
  text: string;
  /** що дозволено учневі: лише дивитись, розв'язувати чи ще й редагувати креслення */
  mode: TaskMode;
  /** автоматична перевірка чи ручна перевірка вчителем */
  checkMode: TaskCheckMode;
  parts: TaskPart[];
  /** підказки відкриваються по одній */
  hints: string[];
  /** розв'язок, який учень може відкрити після кількох невдач */
  solution: string;
  showHints: boolean;
  showSolution: boolean;
  /** чи можна скинути креслення до умови */
  allowReset: boolean;
  scene: SavedScene;
}

export const MAX_PARTS = 6;
export const MAX_HINTS = 6;
export const MAX_OPTIONS = 6;
export const MAX_TEXT_ANSWERS = 5;
/** Українська 12-бальна шкала */
export const MAX_GRADE = 12;

export const TASK_CHECK_MODES: TaskCheckMode[] = ["auto", "manual"];

export const TASK_CHECK_MODE_INFO: Record<TaskCheckMode, { label: string; hint: string }> = {
  auto: {
    label: "Автоматично",
    hint: "Учень одразу бачить, правильно чи ні; оцінка рахується сама",
  },
  manual: {
    label: "Вчителем",
    hint: "Учень надсилає відповіді лінком, а вчитель перевіряє й виставляє оцінку",
  },
};

export const TASK_MODES: TaskMode[] = ["view", "solve", "edit"];

export const TASK_MODE_INFO: Record<TaskMode, { label: string; hint: string }> = {
  view: {
    label: "Лише перегляд",
    hint: "Учень бачить умову й креслення, але не може його редагувати чи відповідати",
  },
  solve: {
    label: "Розв'язання",
    hint: "Креслення заблоковане: учень лише відповідає на питання",
  },
  edit: {
    label: "Редагування",
    hint: "Учень може змінювати креслення, щоб досліджувати, і відповідати",
  },
};

export const TASK_PART_KINDS: TaskPartKind[] = ["number", "choice", "multiple", "text"];

export const TASK_KIND_INFO: Record<TaskPartKind, { label: string; short: string }> = {
  number: { label: "Число або вираз", short: "число" },
  choice: { label: "Один варіант", short: "вибір" },
  multiple: { label: "Кілька варіантів", short: "кілька" },
  text: { label: "Текст або формула", short: "текст" },
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const tol = (v: unknown) => (num(v) && v >= 0 ? v : 1);
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

function parseNumberPart(raw: Record<string, unknown>): NumberTaskPart | null {
  if (!num(raw.answer)) return null;
  return {
    kind: "number",
    label: str(raw.label, 60),
    answer: raw.answer,
    tolerance: tol(raw.tolerance),
    unit: str(raw.unit, 12),
  };
}

function parseChoicePart(raw: Record<string, unknown>, kind: "choice" | "multiple"): ChoiceTaskPart | null {
  if (!Array.isArray(raw.options)) return null;
  const options = raw.options
    .map((o) => str(o, 200).trim())
    .filter(Boolean)
    .slice(0, MAX_OPTIONS);
  if (options.length < 2) return null;

  const correct = Array.isArray(raw.correct)
    ? [...new Set(raw.correct.filter((n): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < options.length))]
    : [];
  if (correct.length === 0) return null;
  if (kind === "choice" && correct.length !== 1) return null;

  return {
    kind,
    label: str(raw.label, 60),
    unit: str(raw.unit, 12),
    options,
    correct: kind === "choice" ? [correct[0]] : correct,
  };
}

function parseTextPart(raw: Record<string, unknown>): TextTaskPart | null {
  const answers = Array.isArray(raw.answers)
    ? raw.answers
        .map((a) => str(a, 120).trim())
        .filter(Boolean)
        .slice(0, MAX_TEXT_ANSWERS)
    : [];
  if (answers.length === 0) return null;
  return {
    kind: "text",
    label: str(raw.label, 60),
    unit: str(raw.unit, 12),
    answers,
  };
}

function parsePart(raw: unknown): TaskPart | null {
  if (!isObj(raw)) return null;
  const kind = raw.kind;
  if (kind === "choice" || kind === "multiple") return parseChoicePart(raw, kind);
  if (kind === "text") return parseTextPart(raw);
  return parseNumberPart(raw);
}

/** Перевіряє структуру завдання; повертає null, якщо дані пошкоджені. Приймає й старі посилання (v1, v2) */
export function parseTask(raw: unknown): Task | null {
  if (!isObj(raw) || (raw.v !== 1 && raw.v !== 2 && raw.v !== 3)) return null;
  const scene = parseScene(raw.scene);
  if (!scene) return null;

  let parts: TaskPart[];
  if (raw.v === 1) {
    const one = parseNumberPart({ answer: raw.answer, tolerance: raw.tolerance });
    if (!one) return null;
    parts = [one];
  } else {
    if (!Array.isArray(raw.parts)) return null;
    parts = raw.parts
      .slice(0, MAX_PARTS)
      .map(parsePart)
      .filter((p): p is TaskPart => p !== null);
    if (parts.length === 0) return null;
  }

  const hints = Array.isArray(raw.hints)
    ? raw.hints
        .map((h) => str(h, 400).trim())
        .filter(Boolean)
        .slice(0, MAX_HINTS)
    : [];

  const mode: TaskMode =
    raw.mode === "view" || raw.mode === "solve" || raw.mode === "edit" ? raw.mode : "edit";
  const checkMode: TaskCheckMode = raw.checkMode === "manual" ? "manual" : "auto";

  return {
    v: 3,
    title: str(raw.title, 120) || "Завдання",
    text: str(raw.text, 2000),
    mode,
    checkMode,
    parts,
    hints,
    solution: str(raw.solution, 3000),
    showHints: bool(raw.showHints, true),
    showSolution: bool(raw.showSolution, true),
    allowReset: bool(raw.allowReset, true),
    scene,
  };
}

/** Відповідь учня: число або вираз (3*4/2, sqrt(2)); кома між цифрами вважається десятковою. null — не розібрано */
export function parseAnswer(input: string): number | null {
  let s = input.trim();
  if (!s) return null;
  if (/^[\d\s.,+\-*/^()]*$/.test(s)) s = s.replace(/(\d),(\d)/g, "$1.$2");
  try {
    const v = compile(s, { allowParams: false }).fn(0);
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

/** Текст порівнюємо нечутливо до регістру, зайвих пробілів і форми апострофа */
export function normalizeText(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, " ")
    .replace(/,/g, ".");
}

export function textMatches(part: TextTaskPart, input: string): boolean {
  const value = normalizeText(input);
  if (!value) return false;
  return part.answers.some((a) => normalizeText(a) === value);
}

export function checkChoice(part: ChoiceTaskPart, selected: number[]): boolean {
  const a = [...new Set(selected)].sort((x, y) => x - y);
  const b = [...new Set(part.correct)].sort((x, y) => x - y);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export type PartResponse = string | number[];

export interface CheckOutcome {
  ok: boolean;
  /** число для числових відповідей; для інших типів — null */
  value: number | null;
  /** відповідь не вдалося розібрати (порожня, не число, нічого не вибрано) */
  invalid: boolean;
  /** схоже, учень помилився в одиницях */
  unitSlip: boolean;
}

export function checkPart(part: TaskPart, response: PartResponse): CheckOutcome {
  if (part.kind === "number") {
    const input = typeof response === "string" ? response : "";
    const value = parseAnswer(input);
    if (value === null) return { ok: false, value: null, invalid: true, unitSlip: false };
    const allowed = Math.abs(part.answer) * (part.tolerance / 100) + 1e-9;
    return {
      ok: Math.abs(value - part.answer) <= allowed,
      value,
      invalid: false,
      unitSlip: unitSlip(part, value),
    };
  }

  if (part.kind === "text") {
    const input = typeof response === "string" ? response : "";
    if (!input.trim()) return { ok: false, value: null, invalid: true, unitSlip: false };
    return { ok: textMatches(part, input), value: null, invalid: false, unitSlip: false };
  }

  const selected = Array.isArray(response) ? response : [];
  if (selected.length === 0) return { ok: false, value: null, invalid: true, unitSlip: false };
  return { ok: checkChoice(part, selected), value: null, invalid: false, unitSlip: false };
}

/** Перевірка першого питання (для сумісності) */
export const checkAnswer = (task: Task, input: string) => checkPart(task.parts[0], input);

/* ───────────── результати й оцінки ───────────── */

export interface TaskReview {
  correct: boolean[];
  note: string;
  gradedAt: number;
}

export interface TaskResult {
  v: 1;
  task: Task;
  student: string;
  responses: PartResponse[];
  submittedAt: number;
  /** оцінка за 12-бальною шкалою; немає — ще не перевірено */
  grade?: number;
  review?: TaskReview;
}

export interface GradeInfo {
  correct: boolean[];
  solved: number;
  grade: number;
}

const gradeFromSolved = (solved: number, total: number) =>
  total > 0 ? Math.min(MAX_GRADE, Math.max(1, Math.round((solved / total) * MAX_GRADE))) : 1;

/** Автоматична оцінка: кожне питання рівноважне, мінімум 1 бал */
export function gradeResponses(task: Task, responses: PartResponse[]): GradeInfo {
  const correct = task.parts.map((part, i) => checkPart(part, responses[i] ?? "").ok);
  const solved = correct.filter(Boolean).length;
  return { correct, solved, grade: gradeFromSolved(solved, task.parts.length) };
}

export function gradeFromMarks(correct: boolean[]): number {
  return gradeFromSolved(correct.filter(Boolean).length, correct.length);
}

function parseResponse(part: TaskPart, raw: unknown): PartResponse {
  if (part.kind === "choice" || part.kind === "multiple") {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((n): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < part.options.length)
      .slice(0, part.options.length);
  }
  return typeof raw === "string" ? raw.slice(0, 500) : "";
}

/** Відповіді учня разом із завданням, щоб учитель міг перевірити без сервера */
export function parseResult(raw: unknown): TaskResult | null {
  if (!isObj(raw) || raw.v !== 1) return null;
  const task = parseTask(raw.task);
  if (!task) return null;

  const rawResponses = Array.isArray(raw.responses) ? raw.responses : [];
  const responses = task.parts.map((part, i) => parseResponse(part, rawResponses[i]));

  const grade = num(raw.grade) ? Math.min(MAX_GRADE, Math.max(1, Math.round(raw.grade))) : undefined;
  const reviewRaw = isObj(raw.review) ? raw.review : null;
  const review: TaskReview | undefined = reviewRaw
    ? {
        correct: task.parts.map((_, i) =>
          Array.isArray(reviewRaw.correct) ? reviewRaw.correct[i] === true : false
        ),
        note: str(reviewRaw.note, 1000),
        gradedAt: num(reviewRaw.gradedAt) ? reviewRaw.gradedAt : Date.now(),
      }
    : undefined;

  return {
    v: 1,
    task,
    student: str(raw.student, 80) || "Учень",
    responses,
    submittedAt: num(raw.submittedAt) ? raw.submittedAt : Date.now(),
    grade,
    review,
  };
}

/** Текст правильної відповіді для перевірки вчителем */
export function correctAnswerText(part: TaskPart): string {
  if (part.kind === "number") return `${part.answer}${part.unit ? " " + part.unit : ""}`;
  if (part.kind === "text") return part.answers.join(" / ");
  return part.options
    .map((option, i) => (part.correct.includes(i) ? option : null))
    .filter((option): option is string => option !== null)
    .join(", ");
}

/** Текст відповіді учня для перевірки вчителем */
export function responseText(part: TaskPart, response: PartResponse | undefined): string {
  if (part.kind === "choice" || part.kind === "multiple") {
    const selected = Array.isArray(response) ? response : [];
    return (
      selected
        .map((i) => part.options[i])
        .filter((option): option is string => option !== undefined)
        .join(", ") || "—"
    );
  }
  return (typeof response === "string" ? response.trim() : "") || "—";
}


/**
 * Якщо відповідь учня відрізняється від правильної рівно в 10, 100, 1000… разів,
 * ймовірно, він порахував в іншій одиниці. Повертає true, якщо це схоже на таку помилку.
 */
export function unitSlip(part: TaskPart, value: number): boolean {
  if (part.kind !== "number" || part.answer === 0 || value === 0) return false;
  const r = Math.abs(value / part.answer);
  return [10, 100, 1000, 1e4, 1e6].some((f) => Math.abs(r / f - 1) < 1e-3 || Math.abs(r * f - 1) < 1e-3);
}

/* ───────────── посилання ───────────── */

const toB64 = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromB64 = (str: string) => {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** Значення → короткий текст для посилання (стиснення deflate, а де його немає, звичайний base64) */
async function encodePayload(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  if (typeof CompressionStream === "function") {
    return "1." + toB64(await pipe(bytes, new CompressionStream("deflate-raw")));
  }
  return "0." + toB64(bytes);
}

async function decodePayload(code: string): Promise<unknown> {
  try {
    const dot = code.indexOf(".");
    const kind = code.slice(0, dot);
    const bytes = fromB64(code.slice(dot + 1));
    const raw =
      kind === "1"
        ? await pipe(bytes, new DecompressionStream("deflate-raw"))
        : kind === "0"
          ? bytes
          : null;
    return raw ? JSON.parse(new TextDecoder().decode(raw)) : null;
  } catch {
    return null;
  }
}

export async function encodeTask(task: Task): Promise<string> {
  return encodePayload(task);
}

export async function decodeTask(code: string): Promise<Task | null> {
  return parseTask(await decodePayload(code));
}

export async function encodeResult(result: TaskResult): Promise<string> {
  return encodePayload(result);
}

export async function decodeResult(code: string): Promise<TaskResult | null> {
  return parseResult(await decodePayload(code));
}

const TASK_HASH = "#task=";
const RESULT_HASH = "#result=";
const STUDY_HASH = "#study=";

const baseUrl = () => `${location.origin}${location.pathname}`;

export async function taskLink(task: Task): Promise<string> {
  return `${baseUrl()}${TASK_HASH}${await encodeTask(task)}`;
}

export async function resultLink(result: TaskResult): Promise<string> {
  return `${baseUrl()}${RESULT_HASH}${await encodeResult(result)}`;
}

export function studyLink(sessionId: string): string {
  return `${baseUrl()}${STUDY_HASH}${sessionId}`;
}

/** Бере завдання з адресного рядка, якщо там є #task=… */
export async function taskFromHash(hash: string): Promise<Task | null> {
  return hash.startsWith(TASK_HASH) ? decodeTask(hash.slice(TASK_HASH.length)) : null;
}

/** Бере роботу учня з адресного рядка, якщо там є #result=… */
export async function resultFromHash(hash: string): Promise<TaskResult | null> {
  return hash.startsWith(RESULT_HASH) ? decodeResult(hash.slice(RESULT_HASH.length)) : null;
}

/** Код Deep-study сесії з адресного рядка, якщо там є #study=… */
export function studyFromHash(hash: string): string | null {
  return hash.startsWith(STUDY_HASH) ? hash.slice(STUDY_HASH.length) : null;
}

/** Код завдання/результату з вставленого посилання або самого коду */
export function codeFromLink(pasted: string): string {
  const s = pasted.trim();
  for (const h of [TASK_HASH, RESULT_HASH, STUDY_HASH]) {
    const i = s.indexOf(h);
    if (i >= 0) return s.slice(i + h.length);
  }
  return s.replace(/^#?(task|result|study)=/, "");
}

export type SharedLinkKind = "task" | "result" | "study";

/** Розпізнає тип вставленого посилання; без префікса вважає його кодом завдання */
export function sharedLinkKind(pasted: string): SharedLinkKind | null {
  const s = pasted.trim();
  if (!s) return null;
  if (s.includes(RESULT_HASH)) return "result";
  if (s.includes(STUDY_HASH)) return "study";
  if (s.includes(TASK_HASH)) return "task";
  return "task";
}

