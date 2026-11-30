import { compile } from "./algebra";
import { parseScene, type SavedScene } from "./storage";

/**
 * Завдання: креслення-умова + питання + одна чи кілька числових відповідей.
 * Ділитися можна посиланням (#task=…): сервер не потрібен, усе лежить у самому посиланні.
 * Відповіді видно тому, хто вміє читати посилання, тож це класна робота, а не іспит.
 */
export interface TaskPart {
  /** назва питання: «Площа», «∠B»; може бути порожньою */
  label: string;
  answer: number;
  /** допуск у відсотках від відповіді; 0 — лише точний збіг */
  tolerance: number;
  /** що писати біля поля: «см», «см²», «°» */
  unit: string;
}

export interface Task {
  v: 2;
  title: string;
  text: string;
  parts: TaskPart[];
  /** підказки відкриваються по одній */
  hints: string[];
  /** розв'язок, який учень може відкрити після кількох невдач */
  solution: string;
  scene: SavedScene;
}

export const MAX_PARTS = 6;
export const MAX_HINTS = 6;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const tol = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 1);

function parsePart(raw: unknown): TaskPart | null {
  if (!isObj(raw) || typeof raw.answer !== "number" || !Number.isFinite(raw.answer)) return null;
  return { label: str(raw.label, 60), answer: raw.answer, tolerance: tol(raw.tolerance), unit: str(raw.unit, 12) };
}

/** Перевіряє структуру завдання; повертає null, якщо дані пошкоджені. Приймає і старі посилання (v1) */
export function parseTask(raw: unknown): Task | null {
  if (!isObj(raw) || (raw.v !== 1 && raw.v !== 2)) return null;
  const scene = parseScene(raw.scene);
  if (!scene) return null;

  let parts: TaskPart[];
  if (raw.v === 1) {
    const one = parsePart({ answer: raw.answer, tolerance: raw.tolerance });
    if (!one) return null;
    parts = [one];
  } else {
    if (!Array.isArray(raw.parts)) return null;
    parts = raw.parts.slice(0, MAX_PARTS).map(parsePart).filter((p): p is TaskPart => p !== null);
    if (parts.length === 0) return null;
  }

  const hints = Array.isArray(raw.hints)
    ? raw.hints
        .map((h) => str(h, 400).trim())
        .filter(Boolean)
        .slice(0, MAX_HINTS)
    : [];

  return {
    v: 2,
    title: str(raw.title, 120) || "Завдання",
    text: str(raw.text, 2000),
    parts,
    hints,
    solution: str(raw.solution, 3000),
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

export function checkPart(part: TaskPart, input: string): { ok: boolean; value: number | null } {
  const value = parseAnswer(input);
  if (value === null) return { ok: false, value: null };
  const allowed = Math.abs(part.answer) * (part.tolerance / 100) + 1e-9;
  return { ok: Math.abs(value - part.answer) <= allowed, value };
}

/** Перевірка першого питання (для сумісності) */
export const checkAnswer = (task: Task, input: string) => checkPart(task.parts[0], input);

/**
 * Якщо відповідь учня відрізняється від правильної рівно в 10, 100, 1000… разів,
 * ймовірно, він порахував в іншій одиниці. Повертає підказку або null.
 */
export function unitSlip(part: TaskPart, value: number): boolean {
  if (part.answer === 0 || value === 0) return false;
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

/** Завдання → короткий текст для посилання (стиснення deflate, а де його немає, звичайний base64) */
export async function encodeTask(task: Task): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(task));
  if (typeof CompressionStream === "function") {
    return "1." + toB64(await pipe(bytes, new CompressionStream("deflate-raw")));
  }
  return "0." + toB64(bytes);
}

export async function decodeTask(code: string): Promise<Task | null> {
  try {
    const dot = code.indexOf(".");
    const kind = code.slice(0, dot);
    const bytes = fromB64(code.slice(dot + 1));
    const raw =
      kind === "1" ? await pipe(bytes, new DecompressionStream("deflate-raw")) : kind === "0" ? bytes : null;
    return raw ? parseTask(JSON.parse(new TextDecoder().decode(raw))) : null;
  } catch {
    return null;
  }
}

const HASH = "#task=";

export async function taskLink(task: Task): Promise<string> {
  return `${location.origin}${location.pathname}${HASH}${await encodeTask(task)}`;
}

/** Бере завдання з адресного рядка, якщо там є #task=… */
export async function taskFromHash(hash: string): Promise<Task | null> {
  return hash.startsWith(HASH) ? decodeTask(hash.slice(HASH.length)) : null;
}

/** Код завдання з вставленого посилання або самого коду */
export function codeFromLink(pasted: string): string {
  const s = pasted.trim();
  const i = s.indexOf(HASH);
  return i >= 0 ? s.slice(i + HASH.length) : s.replace(/^#?task=/, "");
}
