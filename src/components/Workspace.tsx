import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  BookOpen,
  Calculator,
  Check,
  ClipboardList,
  Eye,
  EyeOff,
  FunctionSquare,
  Maximize2,
  MousePointer2,
  Shapes,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Canvas, type ConstructKind, type FnMark } from "./Canvas";
import { CalculatorPanel } from "./CalculatorPanel";
import { Inspector } from "./Inspector";
import { RulesPanel } from "./RulesPanel";
import { TaskPanel, type TaskDraft, type TaskMeasure } from "./TaskPanel";
import { StudyPanel } from "./StudyPanel";
import { ShapeIcon } from "./ShapeIcon";
import { DEFAULT_VIEW, type Viewport } from "../lib/plot";
import { analyze, compile, derivativeExpr } from "../lib/algebra";
import { dist, measuresOf, resolveScene, shortName, tagsOf, varsOf } from "../lib/geometry";
import { LENGTH_UNITS, calibrate, isDefaultMetric, metricFromScale, scaleVars, unitsPerCell, withUnit } from "../lib/metric";
import { rulesFor } from "../lib/rules";
import { CATEGORIES, SHAPES, SHAPES_BY_ID, type ShapeCategory, type ShapeDef } from "../lib/shapes";
import {
  DEFAULT_DISPLAY,
  exportPng,
  exportScene,
  loadScene,
  readSceneFile,
  saveScene,
  type Display,
  type SavedScene,
} from "../lib/storage";
import { resultFromHash, studyFromHash, taskFromHash, type Task, type TaskResult } from "../lib/task";
import { DEFAULT_METRIC, UNIT_LABELS, type LengthUnit, type MetricConfig, type ModeId, type Pt, type SceneObject } from "../types";
import { usePresence } from "../lib/usePresence";
import { useStudySession } from "../lib/useStudySession";
import "../animations.css";
import "../geometry-ui.css";

const EMPTY_SCENE: SavedScene = {
  v: 1,
  objects: [],
  nextId: 1,
  labelCount: 0,
  colorCount: 0,
  fnCount: 0,
  view: DEFAULT_VIEW,
  constructKind: "segment",
  display: DEFAULT_DISPLAY,
  metric: DEFAULT_METRIC,
};

/** Кольори точок: по колу, щоб сусідні точки відрізнялись */
const POINT_COLORS = ["#2f5d9e", "#c25f2e", "#3f7d4e", "#a03b3b", "#6b5a9e", "#c2882a", "#2d8a8a", "#b0527a"];
const FUNC_COLORS = ["#6b5a9e", "#a03b3b", "#2f5d9e", "#3f7d4e", "#c25f2e"];
const FN_LABELS = "fghpqrstuvw";
const POINT_LABELS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SAME_POINT = 1e-9;
const HISTORY_LIMIT = 100;

const MATH_KEYS: { label: string; insert: string; cursorOffset?: number }[] = [
  { label: "x²", insert: "²" },
  { label: "xⁿ", insert: "^" },
  { label: "√", insert: "√()", cursorOffset: -1 },
  { label: "|x|", insert: "abs()", cursorOffset: -1 },
  { label: "sin", insert: "sin()", cursorOffset: -1 },
  { label: "cos", insert: "cos()", cursorOffset: -1 },
  { label: "tg", insert: "tg()", cursorOffset: -1 },
  { label: "ln", insert: "ln()", cursorOffset: -1 },
  { label: "π", insert: "π" },
  { label: "e", insert: "e" },
];

/** Усі об'єкти, що прямо чи опосередковано залежать від видалених: відрізки на видаленій точці тощо */
function withDependents(list: SceneObject[], rootIds: number[]): Set<number> {
  const gone = new Set(rootIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const o of list) {
      if (!gone.has(o.id) && o.refs?.some((r) => gone.has(r))) {
        gone.add(o.id);
        changed = true;
      }
    }
  }
  return gone;
}

function sameRefs(a: number[], b: number[], ordered: boolean) {
  if (a.length !== b.length) return false;
  if (ordered) return a.every((id, i) => id === b[i]);
  return a.every((id) => b.includes(id));
}

const isTypingTarget = () => {
  const el = document.activeElement;
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
};

/** Один крок історії: об'єкти й лічильники назв, щоб після скасування не пропадали літери */
interface Snap {
  objects: SceneObject[];
  labelCount: number;
  colorCount: number;
  fnCount: number;
}

export function Workspace() {
  // Остання збережена сцена читається один раз при старті
  const savedRef = useRef<SavedScene | null | undefined>(undefined);
  if (savedRef.current === undefined) savedRef.current = loadScene();
  const saved = savedRef.current;

  const [mode, setMode] = useState<ModeId>("construct");
  const [constructKind, setConstructKind] = useState<ConstructKind>(saved?.constructKind ?? "segment");
  const [objects, setObjects] = useState<SceneObject[]>(() => saved?.objects ?? []);
  const [draft, setDraft] = useState<Pt[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [expr, setExpr] = useState("x^2");
  const [exprError, setExprError] = useState<string | null>(null);
  const [view, setView] = useState<Viewport>(saved?.view ?? DEFAULT_VIEW);
  const [display, setDisplay] = useState<Display>(saved?.display ?? DEFAULT_DISPLAY);
  const [metric, setMetric] = useState<MetricConfig>(saved?.metric ?? DEFAULT_METRIC);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [studyOpen, setStudyOpen] = useState(false);
  const [studyCode, setStudyCode] = useState("");
  const [task, setTask] = useState<Task | null>(null);
  const [result, setResult] = useState<TaskResult | null>(null);
  const [taskKey, setTaskKey] = useState(0);
  const [rulesFocus, setRulesFocus] = useState<{ id: string | null; tick: number }>({ id: null, tick: 0 });
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuNote, setMenuNote] = useState<string | null>(null);
  const [errTick, setErrTick] = useState(0);
  const [, setHistTick] = useState(0);

  const idRef = useRef(saved?.nextId ?? 1);
  const labelCountRef = useRef(saved?.labelCount ?? 0);
  const colorCountRef = useRef(saved?.colorCount ?? 0);
  const fnCountRef = useRef(saved?.fnCount ?? 0);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Поява й зникнення випливаючих панелей
  const funcP = usePresence(mode === "function", 180);
  const kindP = usePresence(mode === "construct", 180);
  const menuP = usePresence(menuOpen, 170);

  // Фігури зберігають лише посилання на точки; координати й кольори збираються тут
  const scene = useMemo(() => resolveScene(objects), [objects]);
  const visible = useMemo(() => scene.filter((o) => !o.hidden), [scene]);
  const selected = useMemo(() => scene.find((o) => o.id === selectedId) ?? null, [scene, selectedId]);
  const def: ShapeDef | undefined = SHAPES_BY_ID[constructKind];

  /* ───────────── історія: Ctrl+Z / Ctrl+Shift+Z ───────────── */

  const objectsRef = useRef(objects);
  objectsRef.current = objects;
  const past = useRef<Snap[]>([]);
  const future = useRef<Snap[]>([]);
  const restoring = useRef(false);
  const takeSnap = (): Snap => ({
    objects: objectsRef.current,
    labelCount: labelCountRef.current,
    colorCount: colorCountRef.current,
    fnCount: fnCountRef.current,
  });
  const committed = useRef<Snap>({
    objects,
    labelCount: labelCountRef.current,
    colorCount: colorCountRef.current,
    fnCount: fnCountRef.current,
  });

  /** Фіксує поточний стан як крок історії (після короткої паузи, щоб перетягування було одним кроком) */
  const commit = useCallback(() => {
    if (objectsRef.current === committed.current.objects) return;
    past.current.push(committed.current);
    if (past.current.length > HISTORY_LIMIT) past.current.shift();
    future.current = [];
    committed.current = takeSnap();
    setHistTick((t) => t + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (restoring.current) {
      restoring.current = false;
      return;
    }
    if (objects === committed.current.objects) return;
    const t = window.setTimeout(commit, 350);
    return () => window.clearTimeout(t);
  }, [objects, commit]);

  const applySnap = useCallback((snap: Snap) => {
    if (snap.objects !== objectsRef.current) restoring.current = true;
    labelCountRef.current = snap.labelCount;
    colorCountRef.current = snap.colorCount;
    fnCountRef.current = snap.fnCount;
    setObjects(snap.objects);
    setDraft([]);
    setSelectedId(null);
    setHistTick((t) => t + 1);
  }, []);

  const undo = useCallback(() => {
    commit();
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(committed.current);
    committed.current = prev;
    applySnap(prev);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit, applySnap]);

  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(committed.current);
    committed.current = next;
    applySnap(next);
  }, [applySnap]);

  const canUndo = past.current.length > 0 || objects !== committed.current.objects;
  const canRedo = future.current.length > 0;

  /* ───────────── збереження ───────────── */

  const makeSaved = useCallback(
    (): SavedScene => ({
      v: 1,
      objects: objectsRef.current,
      nextId: idRef.current,
      labelCount: labelCountRef.current,
      colorCount: colorCountRef.current,
      fnCount: fnCountRef.current,
      view,
      constructKind,
      display,
      metric,
    }),
    [view, constructKind, display, metric]
  );

  // Автозбереження з паузою, щоб не писати на кожен піксель перетягування
  useEffect(() => {
    if (task) return; // чуже завдання не перезаписує власне креслення
    const t = window.setTimeout(() => saveScene(makeSaved()), 300);
    return () => window.clearTimeout(t);
  }, [objects, makeSaved, task]);

  /** Підставляє збережену сцену цілком: лічильники, камеру, підписи, і скидає історію */
  const applyScene = useCallback((sc: SavedScene) => {
    idRef.current = sc.nextId;
    labelCountRef.current = sc.labelCount;
    colorCountRef.current = sc.colorCount;
    fnCountRef.current = sc.fnCount;
    past.current = [];
    future.current = [];
    committed.current = { objects: sc.objects, labelCount: sc.labelCount, colorCount: sc.colorCount, fnCount: sc.fnCount };
    restoring.current = sc.objects !== objectsRef.current;
    setObjects(sc.objects);
    setView(sc.view);
    setConstructKind(sc.constructKind);
    setDisplay(sc.display);
    setMetric(sc.metric ?? DEFAULT_METRIC);
    setDraft([]);
    setSelectedId(null);
    setHistTick((t) => t + 1);
  }, []);

  const importFile = useCallback(
    async (file: File) => {
      try {
        applyScene(await readSceneFile(file));
        setMenuNote(null);
        setMenuOpen(false);
      } catch (err) {
        setMenuNote((err as Error).message || "Не вдалося відкрити файл");
      }
    },
    [applyScene]
  );

  /* ───────────── завдання ───────────── */

  const startTask = useCallback(
    (t: Task) => {
      // власне креслення зберігаємо одразу: автозбереження з паузою не встигло б, а в завданні воно вимкнене
      if (!task && !result) saveScene(makeSaved());
      applyScene(t.scene);
      setTask(t);
      setResult(null);
      setTaskKey((n) => n + 1);
      setTaskOpen(true);
      setRulesOpen(false);
      setMode("move");
      setDraft([]);
    },
    [applyScene, makeSaved, task, result]
  );

  /** Відкриває роботу учня на перевірку: показує креслення завдання в режимі перегляду */
  const startResult = useCallback(
    (r: TaskResult) => {
      if (!task && !result) saveScene(makeSaved());
      applyScene(r.task.scene);
      setTask(r.task);
      setResult(r);
      setTaskKey((n) => n + 1);
      setTaskOpen(true);
      setRulesOpen(false);
      setMode("move");
      setDraft([]);
    },
    [applyScene, makeSaved, task, result]
  );

  /** Вихід із чужого завдання повертає власне креслення, яке не чіпали */
  const exitTask = useCallback(() => {
    applyScene(loadScene() ?? EMPTY_SCENE);
    setTask(null);
    setResult(null);
    setTaskOpen(false);
    // без цього перезавантаження сторінки знову відкрило б завдання
    if (window.location.hash.startsWith("#task=") || window.location.hash.startsWith("#result=")) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, [applyScene]);

  const resetTask = useCallback(() => {
    if (task) applyScene(task.scene);
  }, [task, applyScene]);

  /* ───────────── спільний урок ───────────── */

  const applyingRemoteScene = useRef(false);
  const applyingRemoteTask = useRef(false);

  const study = useStudySession({
    onScene: (sc) => {
      applyingRemoteScene.current = true;
      applyScene(sc);
    },
    onTask: (t) => {
      applyingRemoteTask.current = true;
      if (!t) {
        setTask(null);
        setResult(null);
        return;
      }
      applyingRemoteScene.current = true;
      applyScene(t.scene);
      setTask(t);
      setResult(null);
      setTaskKey((n) => n + 1);
      setTaskOpen(true);
      setRulesOpen(false);
      setMode("move");
      setDraft([]);
    },
    onPermissions: () => {
      /* дозволи читаються зі стану сесії */
    },
  });

  // Надсилаємо локальні зміни сцени учасникам уроку (із паузою, щоб не спамити)
  useEffect(() => {
    if (!study.role) return;
    if (applyingRemoteScene.current) {
      applyingRemoteScene.current = false;
      return;
    }
    const t = window.setTimeout(() => study.pushScene(makeSaved()), 150);
    return () => window.clearTimeout(t);
  }, [objects, view, display, metric, constructKind, study.role, study.pushScene, makeSaved]);

  // Завдання в уроку роздає лише вчитель
  useEffect(() => {
    if (!study.role) return;
    if (applyingRemoteTask.current) {
      applyingRemoteTask.current = false;
      return;
    }
    study.pushTask(task);
  }, [task, study.role, study.pushTask]);

  // Посилання виду …#task=… або …#result=… відкривається одразу, і вставлене в уже відкриту сторінку теж
  const startTaskRef = useRef(startTask);
  startTaskRef.current = startTask;
  const startResultRef = useRef(startResult);
  startResultRef.current = startResult;
  useEffect(() => {
    const open = () => {
      if (window.location.hash.startsWith("#study=")) {
        const id = studyFromHash(window.location.hash);
        if (id) {
          setStudyCode(id);
          setStudyOpen(true);
          setTaskOpen(false);
          setRulesOpen(false);
        }
        return;
      }
      if (window.location.hash.startsWith("#result=")) {
        void resultFromHash(window.location.hash).then((r) => {
          if (r) startResultRef.current(r);
        });
        return;
      }
      void taskFromHash(window.location.hash).then((t) => {
        if (t) startTaskRef.current(t);
      });
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  /* ───────────── створення об'єктів ───────────── */

  /** Наступна назва (A, B, C…) і колір для нової точки */
  const nextPointStyle = useCallback((preferredLabel?: string) => {
    const colorIdx = colorCountRef.current++;
    let label = preferredLabel;
    if (!label) {
      const idx = labelCountRef.current++;
      const letter = POINT_LABELS[idx % POINT_LABELS.length];
      const cycle = Math.floor(idx / POINT_LABELS.length);
      label = cycle === 0 ? letter : `${letter}${cycle}`;
    }
    return { label, color: POINT_COLORS[colorIdx % POINT_COLORS.length] };
  }, []);

  /** Будує фігуру: для кожної вершини бере наявну точку або створює нову з назвою й кольором */
  const createShape = useCallback(
    (shape: ShapeDef, clicks: Pt[]) => {
      if (study.role === "guest" && !study.permissions.canCreate) return;
      const built = shape.build(clicks);
      if (!built) return;

      // дві вершини в одному місці: вироджена фігура
      for (let i = 0; i < built.points.length; i++) {
        for (let j = i + 1; j < built.points.length; j++) {
          const a = built.points[i];
          const b = built.points[j];
          if (Math.hypot(a.x - b.x, a.y - b.y) < SAME_POINT) return;
        }
      }

      const batch: SceneObject[] = [];
      const refs: number[] = [];
      built.points.forEach((p, i) => {
        const pool = [...objects, ...batch];
        const hit = pool.find(
          (o) => o.kind === "point" && Math.hypot(o.points[0].x - p.x, o.points[0].y - p.y) < SAME_POINT
        );
        if (hit) {
          refs.push(hit.id);
          return;
        }
        const wantsO =
          built.kind === "circle" && i === 0 && !pool.some((o) => o.kind === "point" && o.label === "O");
        const { label, color } = nextPointStyle(wantsO ? "O" : undefined);
        const id = idRef.current++;
        batch.push({ id, kind: "point", points: [p], color, label, born: performance.now() });
        refs.push(id);
      });

      if (built.kind === "point") {
        if (batch.length > 0) setObjects((prev) => [...prev, ...batch]);
        setSelectedId(refs[0]);
        return;
      }

      // така фігура вже є: просто виділяємо її
      const twin = objects.find(
        (o) => o.kind === built.kind && o.refs && sameRefs(o.refs, refs, built.kind === "circle")
      );
      if (twin) {
        setSelectedId(twin.id);
        return;
      }

      const id = idRef.current++;
      const obj: SceneObject = {
        id,
        kind: built.kind,
        points: built.points,
        refs,
        color: "#7a6f5a",
        born: performance.now(),
      };
      setObjects((prev) => [...prev, ...batch, obj]);
      setSelectedId(id);
    },
    [objects, nextPointStyle, study.role, study.permissions.canCreate]
  );

  /** Нова функція з параметрами; label лишається порожнім, тоді береться наступна літера f, g, h… */
  const createFunction = useCallback((e: string, scope: Record<string, number>, label?: string) => {
    if (study.role === "guest" && !study.permissions.canCreate) return;
    const idx = fnCountRef.current++;
    const id = idRef.current++;
    const obj: SceneObject = {
      id,
      kind: "function",
      points: [],
      color: FUNC_COLORS[idx % FUNC_COLORS.length],
      expr: e,
      label: label ?? FN_LABELS[idx % FN_LABELS.length],
      scope,
      born: performance.now(),
    };
    setObjects((prev) => [...prev, obj]);
    setSelectedId(id);
  }, [study.role, study.permissions.canCreate]);

  const handleAddDraftPoint = useCallback(
    (world: Pt) => {
      if (!def) return;
      const next = [...draft, world];
      if (def.clicks === "variable") {
        setDraft(next);
        return;
      }
      if (next.length >= def.clicks) {
        createShape(def, next);
        setDraft([]);
        return;
      }
      setDraft(next);
    },
    [def, draft, createShape]
  );

  const finishPolygon = useCallback(() => {
    if (def && def.clicks === "variable" && draft.length >= 3) createShape(def, draft);
    setDraft([]);
  }, [def, draft, createShape]);

  const insertToken = useCallback(
    (token: string, cursorOffset = 0) => {
      const el = inputRef.current;
      if (!el) {
        setExpr((prev) => prev + token);
        return;
      }
      const start = el.selectionStart ?? expr.length;
      const end = el.selectionEnd ?? expr.length;
      const nextValue = expr.slice(0, start) + token + expr.slice(end);
      setExpr(nextValue);
      setExprError(null);

      requestAnimationFrame(() => {
        el.focus();
        const pos = Math.max(0, Math.min(nextValue.length, start + token.length + cursorOffset));
        el.setSelectionRange(pos, pos);
      });
    },
    [expr]
  );

  const addFunction = useCallback(() => {
    const trimmed = expr.trim();
    if (!trimmed) return;
    let params: string[];
    try {
      params = compile(trimmed).params;
    } catch (err) {
      setExprError((err as Error).message);
      setErrTick((n) => n + 1);
      return;
    }
    // вільні параметри (a, b, k…) стають повзунками, початкове значення 1
    const scope: Record<string, number> = {};
    for (const p of params) scope[p] = 1;
    createFunction(trimmed, scope);
    setExprError(null);
  }, [expr, createFunction]);

  const addDerivative = useCallback(
    (id: number) => {
      const src = objects.find((o) => o.id === id);
      if (!src?.expr) return;
      try {
        const dExpr = derivativeExpr(src.expr);
        // у похідної лишаються лише ті параметри, що справді в неї входять
        const scope: Record<string, number> = {};
        for (const p of compile(dExpr).params) scope[p] = src.scope?.[p] ?? 1;
        createFunction(dExpr, scope, `${src.label ?? "f"}′`);
      } catch {
        /* вираз не диференціюється */
      }
    },
    [objects, createFunction]
  );

  const setScope = useCallback((id: number, name: string, value: number) => {
    setObjects((prev) => prev.map((o) => (o.id === id ? { ...o, scope: { ...(o.scope ?? {}), [name]: value } } : o)));
  }, []);

  const toggleHidden = useCallback((id: number) => {
    setObjects((prev) => prev.map((o) => (o.id === id ? { ...o, hidden: !o.hidden } : o)));
  }, []);

  /** Тягнемо точку: фігури на ній ідуть слідом. Тягнемо фігуру: рухаємо всі її вершини */
  const handleMoveObject = useCallback((id: number, dx: number, dy: number, pointIndex?: number) => {
    if (study.role === "guest" && !study.permissions.canDraw) return;
    setObjects((prev) => {
      const target = prev.find((o) => o.id === id);
      if (!target || target.kind === "function") return prev;

      let moving: Set<number>;
      if (target.kind === "point") {
        moving = new Set([id]);
      } else if (target.refs) {
        const one = pointIndex !== undefined ? target.refs[pointIndex] : undefined;
        moving = one !== undefined ? new Set([one]) : new Set(target.refs);
      } else {
        return prev.map((o) =>
          o.id === id ? { ...o, points: o.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) } : o
        );
      }

      return prev.map((o) =>
        moving.has(o.id) ? { ...o, points: [{ x: o.points[0].x + dx, y: o.points[0].y + dy }] } : o
      );
    });
  }, [study.role, study.permissions.canDraw]);

  const deleteObjects = useCallback(
    (ids: number[]) => {
      if (study.role === "guest" && !study.permissions.canDraw) return;
      const gone = withDependents(objects, ids);
      setObjects((prev) => prev.filter((o) => !gone.has(o.id)));
      setSelectedId((cur) => (cur !== null && gone.has(cur) ? null : cur));
    },
    [objects, study.role, study.permissions.canDraw]
  );

  const removeSelected = useCallback(() => {
    if (selectedId !== null) deleteObjects([selectedId]);
  }, [selectedId, deleteObjects]);

  const removeObject = useCallback((id: number) => deleteObjects([id]), [deleteObjects]);

  const clearAll = useCallback(() => {
    if (study.role === "guest" && !study.permissions.canDraw) return;
    setObjects([]);
    setDraft([]);
    setSelectedId(null);
    labelCountRef.current = 0;
    colorCountRef.current = 0;
    fnCountRef.current = 0;
  }, [study.role, study.permissions.canDraw]);

  const resetView = useCallback(() => setView(DEFAULT_VIEW), []);

  /* ───────────── властивості, аналіз і правила ───────────── */

  // Нулі й екстремуми виділеної функції на видимому проміжку
  // Аналіз дорогий, тож під час перетягування камери він відстає від кадрів, а не гальмує їх
  const analysisView = useDeferredValue(view);
  const analysis = useMemo(() => {
    if (!selected || selected.kind !== "function" || !selected.expr) return null;
    try {
      const { fn } = compile(selected.expr);
      const half = analysisView.scale * 760;
      return analyze(fn, selected.scope, analysisView.cx - half, analysisView.cx + half);
    } catch {
      return null;
    }
  }, [selected, analysisView]);

  const fnMarks = useMemo<FnMark[]>(() => {
    if (!analysis) return [];
    const marks: FnMark[] = analysis.roots.map((x) => ({ x, y: 0, kind: "root" as const }));
    for (const e of analysis.extrema) marks.push({ x: e.x, y: e.y, kind: e.kind });
    if (analysis.y0 !== null && !analysis.roots.includes(0)) marks.push({ x: 0, y: analysis.y0, kind: "y0" });
    return marks;
  }, [analysis]);

  const ruleChips = useMemo(
    () => (selected ? rulesFor(tagsOf(selected), 4).map((r) => ({ id: r.id, title: r.title })) : []),
    [selected]
  );
  // Числа для правил і завдань рахуються в реальних одиницях креслення
  const selectedVars = useMemo(() => (selected ? scaleVars(varsOf(selected), metric) : {}), [selected, metric]);

  const taskMeasures = useMemo<TaskMeasure[]>(() => {
    if (!selected) return [];
    const u = UNIT_LABELS[metric.unit];
    return measuresOf(selected, metric).map((m) => ({
      ...m,
      unit: m.label.startsWith("∠") ? "°" : m.label === "x" || m.label === "y" ? "" : m.label.includes("Площа") ? `${u}²` : u,
    }));
  }, [selected, metric]);
  const buildTask = useCallback((d: TaskDraft): Task => ({ v: 3, ...d, scene: makeSaved() }), [makeSaved]);
  /** У режимах «перегляд» і «розв'язання» креслення не можна змінювати */
  const taskReadOnly = result !== null || (task !== null && task.mode !== "edit");
  // учитель у спільному уроці може показувати розв'язок навіть у заблокованому завданні
  const editLocked = taskReadOnly && study.role !== "host";

  /** Калібрування: виділений відрізок має реальну довжину len (в поточних одиницях) */
  const segmentLength = selected?.kind === "segment" && selected.points.length >= 2 ? dist(selected.points[0], selected.points[1]) : null;
  const calibrateBy = useCallback(
    (real: number) => {
      if (segmentLength === null) return false;
      const next = calibrate(metric, segmentLength, real);
      if (next) setMetric(next);
      return next !== null;
    },
    [segmentLength, metric]
  );

  /** Функція з калькулятора: вільні параметри стають повзунками, як і при ручному введенні */
  const insertFromCalculator = useCallback(
    (e: string) => {
      try {
        const scope: Record<string, number> = {};
        for (const p of compile(e).params) scope[p] = 1;
        createFunction(e, scope);
        setMode("function");
      } catch {
        /* вираз із калькулятора не будується як графік */
      }
    },
    [createFunction]
  );

  const openRule = useCallback((id: string) => {
    setTaskOpen(false);
    setRulesOpen(true);
    setRulesFocus((f) => ({ id, tick: f.tick + 1 }));
  }, []);

  /* ───────────── клавіатура ───────────── */

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const typing = isTypingTarget();

      if ((event.ctrlKey || event.metaKey) && !typing) {
        // e.code, а не e.key: працює і в українській розкладці
        if (editLocked) return;
        if (event.code === "KeyZ") {
          event.preventDefault();
          if (event.shiftKey) redo();
          else undo();
          return;
        }
        if (event.code === "KeyY") {
          event.preventDefault();
          redo();
          return;
        }
      }

      if (event.key === "Escape") {
        setDraft([]);
        setSelectedId(null);
        setMenuOpen(false);
      } else if (event.key === "Enter" && mode === "construct" && def?.clicks === "variable" && !typing && !editLocked) {
        finishPolygon();
      } else if ((event.key === "Backspace" || event.key === "Delete") && !typing && !editLocked) {
        removeSelected();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode, def, finishPolygon, removeSelected, undo, redo, editLocked]);

  // Клік повз меню закриває його
  useEffect(() => {
    if (!menuOpen) return;
    function onDown(e: PointerEvent) {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [menuOpen]);

  return (
    <div className="workspace">
      <div className="canvas-area">
        <Canvas
          objects={visible}
          draft={draft}
          mode={mode}
          constructKind={constructKind}
          selectedId={selectedId}
          view={view}
          onViewChange={setView}
          onSelectObject={setSelectedId}
          onAddDraftPoint={handleAddDraftPoint}
          onFinishPolygon={finishPolygon}
          onMoveObject={handleMoveObject}
          display={display}
          fnMarks={fnMarks}
          metric={metric}
          readOnly={taskReadOnly && study.role !== "host"}
          allowMove={study.role !== "guest" || study.permissions.canDraw}
          allowCreate={study.role !== "guest" || study.permissions.canCreate}
        />

        <RulesPanel
          isOpen={rulesOpen}
          onClose={() => setRulesOpen(false)}
          focusId={rulesFocus.id}
          focusTick={rulesFocus.tick}
          prefill={selectedVars}
        />

        <TaskPanel
          isOpen={taskOpen}
          onClose={() => setTaskOpen(false)}
          task={task}
          result={result}
          taskKey={taskKey}
          onOpenTask={startTask}
          onOpenResult={startResult}
          onExit={exitTask}
          onReset={resetTask}
          measures={taskMeasures}
          buildTask={buildTask}
        />

        <StudyPanel
          isOpen={studyOpen}
          onClose={() => setStudyOpen(false)}
          session={study}
          task={task}
          initialCode={studyCode}
          onStartHost={(name) => study.startHost(name, makeSaved(), task)}
          onJoin={(code, name) => study.startGuest(code, name)}
          onShareTask={() => study.pushTask(task)}
        />

        <CalculatorPanel
          isOpen={calculatorOpen}
          onClose={() => setCalculatorOpen(false)}
          onInsertFunctionToScene={insertFromCalculator}
        />

        {draft.length > 0 && def && (
          <div className="draft-hint">
            {def.clicks === "variable" ? (
              <>
                <span>вершин: {draft.length} · Enter або клік по першій точці завершить</span>
                {draft.length >= 3 && (
                  <button type="button" className="finish-btn" onClick={finishPolygon} title="Завершити многокутник">
                    <Check size={14} />
                  </button>
                )}
              </>
            ) : (
              <span>
                {draft.length + 1} з {def.clicks}: {def.steps[draft.length]} · Esc — скасувати
              </span>
            )}
            <button type="button" className="hint-cancel" onClick={() => setDraft([])} title="Скасувати">
              <X size={14} />
            </button>
          </div>
        )}

        {(!taskReadOnly || study.role === "host") && (study.role !== "guest" || study.permissions.canDraw) && (
          <Inspector
            object={selected}
            analysis={analysis}
            metric={metric}
            ruleChips={ruleChips}
            onRule={openRule}
            onScope={setScope}
            onDerivative={addDerivative}
          />
        )}

        <div className="island-dock">
          {(funcP.mounted || kindP.mounted) && (
            <div className="island-stage">
              {funcP.mounted && (
                <div className="func-popover" data-state={funcP.closing ? "closed" : "open"}>
                  <div className="func-input-row">
                    <span className="func-prefix">f(x) =</span>
                    <input
                      ref={inputRef}
                      value={expr}
                      placeholder="2x + 1, ax² + bx + c, sin(kx)"
                      onChange={(e) => {
                        setExpr(e.target.value);
                        setExprError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") addFunction();
                      }}
                      spellCheck={false}
                      autoFocus
                    />
                    <button type="button" className="island-cta" onClick={addFunction}>
                      Побудувати
                    </button>
                  </div>

                  <div className="math-keypad">
                    {MATH_KEYS.map((k) => (
                      <button
                        key={k.label}
                        type="button"
                        className="math-key"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertToken(k.insert, k.cursorOffset ?? 0)}
                      >
                        {k.label}
                      </button>
                    ))}
                  </div>

                  {exprError && (
                    <span key={errTick} className="func-err">
                      {exprError}
                    </span>
                  )}
                </div>
              )}

              {kindP.mounted && (
                <KindSwitcher
                  kind={constructKind}
                  closing={kindP.closing}
                  onChange={(k) => {
                    setConstructKind(k);
                    setDraft([]);
                  }}
                />
              )}
            </div>
          )}

          <nav className="floating-island" aria-label="Панель інструментів">
            <button
              type="button"
              className={"island-btn" + (calculatorOpen ? " is-active" : "")}
              onClick={() => setCalculatorOpen((open) => !open)}
              title="Калькулятор"
            >
              <Calculator size={17} strokeWidth={1.9} />
              <span>Калькулятор</span>
            </button>

            <button
              type="button"
              className={"island-btn" + (rulesOpen ? " is-active" : "")}
              onClick={() => {
                const next = !rulesOpen;
                setRulesOpen(next);
                if (next) setTaskOpen(false);
              }}
              title="Правила й формули"
            >
              <BookOpen size={17} strokeWidth={1.9} />
              <span>Правила</span>
            </button>

            <button
              type="button"
              className={"island-btn" + (taskOpen ? " is-active" : "") + (task ? " has-dot" : "")}
              onClick={() => {
                const next = !taskOpen;
                setTaskOpen(next);
                if (next) setRulesOpen(false);
              }}
              title="Завдання"
            >
              <ClipboardList size={17} strokeWidth={1.9} />
              <span>Завдання</span>
            </button>

            <button
              type="button"
              className={"island-btn" + (studyOpen ? " is-active" : "") + (study.role ? " has-dot" : "")}
              onClick={() => {
                const next = !studyOpen;
                setStudyOpen(next);
                if (next) {
                  setTaskOpen(false);
                  setRulesOpen(false);
                }
              }}
              title="Спільний урок"
            >
              <Users size={17} strokeWidth={1.9} />
              <span>Урок</span>
            </button>

            <span className="island-sep" />

            <SliderRow className="mode-group" activeKey={mode}>
              <button
                type="button"
                className={"island-btn" + (mode === "move" ? " is-active" : "")}
                onClick={() => {
                  setMode("move");
                  setDraft([]);
                }}
                title="Вибір і переміщення"
              >
                <MousePointer2 size={17} strokeWidth={1.9} />
                <span>Рух</span>
              </button>

              <button
                type="button"
                className={"island-btn" + (mode === "construct" ? " is-active" : "")}
                onClick={() => setMode("construct")}
                title="Побудова фігур"
                disabled={taskReadOnly && study.role !== "host"}
              >
                <Shapes size={17} strokeWidth={1.9} />
                <span>Побудова</span>
              </button>

              <button
                type="button"
                className={"island-btn" + (mode === "function" ? " is-active" : "")}
                onClick={() => {
                  setMode("function");
                  setDraft([]);
                }}
                title="Графік функції"
                disabled={taskReadOnly && study.role !== "host"}
              >
                <FunctionSquare size={17} strokeWidth={1.9} />
                <span>Функція</span>
              </button>
            </SliderRow>

            <span className="island-sep" />

            <span key={objects.length} className="island-counter is-tick">
              {objects.length}
            </span>

            <button type="button" className="island-icon" onClick={resetView} title="Центрувати вид">
              <Maximize2 size={16} strokeWidth={1.8} />
            </button>

            <Slot open={(!taskReadOnly || study.role === "host") && selectedId !== null && (study.role !== "guest" || study.permissions.canDraw)}>
              <button type="button" className="island-icon is-danger" onClick={removeSelected} title="Видалити вибране">
                <Trash2 size={16} strokeWidth={1.8} />
              </button>
            </Slot>

            <Slot open={(!taskReadOnly || study.role === "host") && objects.length > 0 && (study.role !== "guest" || study.permissions.canDraw)}>
              <button type="button" className="island-icon is-danger" onClick={clearAll} title="Очистити все">
                <X size={16} strokeWidth={1.9} />
              </button>
            </Slot>

            <div className="menu-anchor" ref={menuRef}>
              <button
                type="button"
                className={"island-icon" + (menuOpen ? " is-open" : "")}
                onClick={() => setMenuOpen((o) => !o)}
                title="Меню: скасування, підписи, файли"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <circle cx="5" cy="12" r="1.8" />
                  <circle cx="12" cy="12" r="1.8" />
                  <circle cx="19" cy="12" r="1.8" />
                </svg>
              </button>

              {menuP.mounted && (
                <div className="menu-pop" role="menu" data-state={menuP.closing ? "closed" : "open"}>
                  <div className="menu-row-pair">
                    <button type="button" className="menu-item" disabled={taskReadOnly || !canUndo} onClick={undo}>
                      Скасувати <kbd>Ctrl Z</kbd>
                    </button>
                    <button type="button" className="menu-item" disabled={taskReadOnly || !canRedo} onClick={redo}>
                      Повторити <kbd>Ctrl ⇧ Z</kbd>
                    </button>
                  </div>

                  <div className="menu-sep" />
                  <div className="menu-label">Показувати</div>
                  <MenuToggle label="Назви точок" on={display.labels} onChange={(v) => setDisplay((d) => ({ ...d, labels: v }))} />
                  <MenuToggle label="Кути" on={display.angles} onChange={(v) => setDisplay((d) => ({ ...d, angles: v }))} />
                  <MenuToggle
                    label="Рівні сторони й кути"
                    on={display.marks}
                    onChange={(v) => setDisplay((d) => ({ ...d, marks: v }))}
                  />
                  <MenuToggle label="Довжини сторін" on={display.lengths} onChange={(v) => setDisplay((d) => ({ ...d, lengths: v }))} />

                  <div className="menu-sep" />
                  <MetricControls metric={metric} onChange={setMetric} canCalibrate={segmentLength !== null} onCalibrate={calibrateBy} />

                  <div className="menu-sep" />
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      exportScene(makeSaved());
                      setMenuOpen(false);
                    }}
                  >
                    Зберегти у файл
                  </button>
                  <button type="button" className="menu-item" disabled={taskReadOnly} onClick={() => fileRef.current?.click()}>
                    Відкрити з файлу
                  </button>
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      exportPng();
                      setMenuOpen(false);
                    }}
                  >
                    Зберегти як зображення
                  </button>
                  {menuNote && <div className="menu-note">{menuNote}</div>}
                  <div className="menu-hint">Гусінус 0.6.0 · креслення зберігається в браузері автоматично</div>
                </div>
              )}
            </div>
          </nav>

          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f && !taskReadOnly) void importFile(f);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      <ObjectList
        objects={scene}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onRemove={removeObject}
        onToggleHidden={toggleHidden}
        readOnly={taskReadOnly}
      />
    </div>
  );
}

/* ───────────── меню ───────────── */

/** Одиниці й масштаб: «1 одиниця сітки = N одиниць», або калібрування по виділеному відрізку */
function MetricControls({
  metric,
  onChange,
  canCalibrate,
  onCalibrate,
}: {
  metric: MetricConfig;
  onChange: (m: MetricConfig) => void;
  canCalibrate: boolean;
  onCalibrate: (real: number) => boolean;
}) {
  const perCell = unitsPerCell(metric);
  const [cellText, setCellText] = useState(String(Number(perCell.toPrecision(6))));
  const [realText, setRealText] = useState("");
  const [bad, setBad] = useState(false);

  // масштаб міг змінитися ззовні (відкрили файл, калібрування): поле показує поточне значення
  useEffect(() => {
    setCellText(String(Number(perCell.toPrecision(6))));
  }, [perCell]);

  const num = (t: string) => Number(t.replace(",", "."));

  return (
    <div className="menu-metric">
      <div className="menu-label">Одиниці й масштаб</div>
      <div className="metric-row">
        <span>1 од. сітки =</span>
        <input
          className="metric-input"
          inputMode="decimal"
          value={cellText}
          aria-label="Скільки одиниць в одній клітинці"
          onChange={(e) => {
            setCellText(e.target.value);
            const v = num(e.target.value);
            if (Number.isFinite(v) && v > 0) onChange(metricFromScale(metric.unit, v));
          }}
        />
        <select
          className="metric-select"
          value={metric.unit}
          aria-label="Одиниця довжини"
          onChange={(e) => onChange(withUnit(metric, e.target.value as LengthUnit))}
        >
          {LENGTH_UNITS.map((u) => (
            <option key={u} value={u}>
              {UNIT_LABELS[u]}
            </option>
          ))}
        </select>
      </div>

      <div className="metric-row">
        <span>виділений відрізок =</span>
        <input
          className={"metric-input" + (bad ? " is-bad" : "")}
          inputMode="decimal"
          placeholder="довжина"
          value={realText}
          disabled={!canCalibrate}
          aria-label="Справжня довжина виділеного відрізка"
          onChange={(e) => {
            setRealText(e.target.value);
            setBad(false);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            if (onCalibrate(num(realText))) setRealText("");
            else setBad(true);
          }}
        />
        <span>{UNIT_LABELS[metric.unit]}</span>
      </div>
      {!canCalibrate && <div className="menu-hint">Виділіть відрізок, щоб задати масштаб за ним (Enter)</div>}

      {!isDefaultMetric(metric) && (
        <button type="button" className="menu-item" onClick={() => onChange(DEFAULT_METRIC)}>
          Скинути масштаб (1 од. = 1 см)
        </button>
      )}
    </div>
  );
}

function MenuToggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="menu-item menu-toggle" onClick={() => onChange(!on)}>
      <span>{label}</span>
      <span className={"switch" + (on ? " is-on" : "")} aria-hidden="true" />
    </button>
  );
}

/* ───────────── анімаційні допоміжні штуки ───────────── */

/** Плаваючий індикатор під активною кнопкою групи: їде до неї, а не стрибає */
function useSlider<T extends HTMLElement>(activeKey: string) {
  const ref = useRef<T>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [ready, setReady] = useState(false);

  const measure = useCallback(() => {
    const el = ref.current?.querySelector<HTMLElement>(".is-active");
    if (!el) {
      setBox(null);
      return;
    }
    const next = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
    setBox((prev) =>
      prev && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h ? prev : next
    );
  }, []);

  useLayoutEffect(() => {
    measure();
  }, [activeKey, measure]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    // перший замір без анімації, перехід вмикаємо з наступного кадру
    const raf = requestAnimationFrame(() => setReady(true));
    // коли підвантажиться шрифт, кнопки змінюють ширину
    void document.fonts?.ready.then(() => measure());
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [measure]);

  const style: CSSProperties = box
    ? { width: box.w, height: box.h, transform: `translate(${box.x}px, ${box.y}px)` }
    : { opacity: 0 };

  return { ref, ready, style };
}

/** Рядок кнопок із плаваючим індикатором активної */
function SliderRow({
  activeKey,
  className,
  children,
}: {
  activeKey: string;
  className?: string;
  children: ReactNode;
}) {
  const s = useSlider<HTMLDivElement>(activeKey);
  return (
    <div ref={s.ref} className={"has-slider " + (className ?? "")}>
      <span className={"slider" + (s.ready ? " is-ready" : "")} style={s.style} aria-hidden="true" />
      {children}
    </div>
  );
}

/** Кнопка, що плавно виїжджає в панель і ховається назад, не стрибаючи шириною */
function Slot({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="slot" data-open={open} aria-hidden={!open}>
      <div className="slot-inner">{children}</div>
    </div>
  );
}

/* ───────────── вибір фігури: категорії й фігури ───────────── */

interface KindSwitcherProps {
  kind: ConstructKind;
  closing: boolean;
  onChange: (k: ConstructKind) => void;
}

function KindSwitcher({ kind, closing, onChange }: KindSwitcherProps) {
  const [cat, setCat] = useState<ShapeCategory>(SHAPES_BY_ID[kind]?.category ?? "basic");
  const shapes = SHAPES.filter((s) => s.category === cat);

  return (
    <div
      className="kind-switcher is-multi"
      role="group"
      aria-label="Тип фігури"
      data-state={closing ? "closed" : "open"}
    >
      <SliderRow className="kind-row kind-cats" activeKey={cat}>
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            className={"kind-pill kind-cat" + (cat === c.id ? " is-active" : "")}
            onClick={() => {
              setCat(c.id);
              if (SHAPES_BY_ID[kind]?.category !== c.id) {
                const first = SHAPES.find((s) => s.category === c.id);
                if (first) onChange(first.id);
              }
            }}
          >
            {c.label}
          </button>
        ))}
      </SliderRow>

      <SliderRow key={cat} className="kind-row" activeKey={kind}>
        {shapes.map((s) => (
          <button
            key={s.id}
            type="button"
            className={"kind-pill" + (kind === s.id ? " is-active" : "")}
            title={s.label}
            onClick={() => onChange(s.id)}
          >
            <ShapeIcon id={s.id} />
            <span>{s.label}</span>
          </button>
        ))}
      </SliderRow>
    </div>
  );
}

/* ───────────── список об'єктів ───────────── */

interface Row {
  object: SceneObject;
  leaving: boolean;
}

/** Видалені об'єкти ще ~200 мс лишаються в списку «привидами», щоб рядок встиг згорнутись */
function useRows(objects: SceneObject[], exitMs = 200): Row[] {
  const [ghosts, setGhosts] = useState<{ object: SceneObject; index: number }[]>([]);
  const prev = useRef<SceneObject[]>(objects);

  useEffect(() => {
    const alive = new Set(objects.map((o) => o.id));
    const removed = prev.current
      .map((object, index) => ({ object, index }))
      .filter((r) => !alive.has(r.object.id));
    prev.current = objects;
    if (removed.length === 0) return;

    setGhosts((g) => [...g, ...removed]);
    window.setTimeout(() => {
      setGhosts((g) => g.filter((x) => !removed.includes(x)));
    }, exitMs);
  }, [objects, exitMs]);

  const rows: Row[] = objects.map((object) => ({ object, leaving: false }));
  for (const g of [...ghosts].sort((a, b) => a.index - b.index)) {
    rows.splice(Math.min(g.index, rows.length), 0, { object: g.object, leaving: true });
  }
  return rows;
}

interface ObjectListProps {
  objects: SceneObject[];
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  onRemove: (id: number) => void;
  onToggleHidden: (id: number) => void;
  readOnly?: boolean;
}

function ObjectList({ objects, selectedId, onSelect, onRemove, onToggleHidden, readOnly = false }: ObjectListProps) {
  const panel = usePresence(objects.length > 0, 220);
  const rows = useRows(objects, 200);

  if (!panel.mounted) return null;

  return (
    <div className="object-list" data-state={panel.closing ? "closed" : "open"}>
      <div className="object-list-head">об'єкти</div>
      {rows.map(({ object, leaving }) => (
        <div
          key={object.id}
          className={
            "object-row" +
            (selectedId === object.id ? " is-selected" : "") +
            (leaving ? " is-leaving" : "") +
            (object.hidden ? " is-hidden" : "")
          }
          onClick={() => {
            if (!leaving) onSelect(object.id);
          }}
        >
          <span className="object-dot" style={{ background: object.color }} />
          <span className="object-name">{shortName(object)}</span>
          {!readOnly && (
            <button
              type="button"
              className="object-eye"
              onClick={(event) => {
                event.stopPropagation();
                onToggleHidden(object.id);
              }}
              title={object.hidden ? "показати" : "сховати"}
            >
              {object.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          )}
          {!readOnly && (
            <button
              type="button"
              className="object-remove"
              onClick={(event) => {
                event.stopPropagation();
                onRemove(object.id);
              }}
              title="видалити"
            >
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
