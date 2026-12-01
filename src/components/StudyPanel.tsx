import { useEffect, useState } from "react";
import { Check, Copy, LogOut, Users, X } from "lucide-react";
import { studyLink, type Task } from "../lib/task";
import { usePresence } from "../lib/usePresence";
import type { StudySession } from "../lib/useStudySession";

interface StudyPanelProps {
  isOpen: boolean;
  onClose: () => void;
  session: StudySession;
  task: Task | null;
  initialCode?: string;
  onStartHost: (name: string) => void;
  onJoin: (code: string, name: string) => void;
  onShareTask: () => void;
}

const readName = () => {
  try {
    return localStorage.getItem("gusine:name") ?? "";
  } catch {
    return "";
  }
};

const storeName = (name: string) => {
  try {
    localStorage.setItem("gusine:name", name);
  } catch {
    /* не критично */
  }
};

export function StudyPanel({ isOpen, onClose, session, task, initialCode, onStartHost, onJoin, onShareTask }: StudyPanelProps) {
  const { mounted, closing } = usePresence(isOpen, 220);
  const [name, setName] = useState(readName);
  const [code, setCode] = useState(initialCode ?? "");
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (initialCode) setCode(initialCode);
  }, [initialCode]);

  if (!mounted) return null;

  const host = session.role === "host";
  const guest = session.role === "guest";
  const link = session.sessionId ? studyLink(session.sessionId) : "";

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied("Не вдалося скопіювати");
    }
  }

  function rememberName() {
    const clean = name.trim() || (host ? "Учитель" : "Гість");
    storeName(clean);
    return clean;
  }

  return (
    <aside className="rules-panel study-panel" data-state={closing ? "closed" : "open"} aria-label="Спільний урок">
      <div className="rules-head">
        <span className="rules-title">Спільний урок</span>
        <button type="button" className="rules-close" onClick={onClose} title="Закрити">
          <X size={16} />
        </button>
      </div>

      <div className="task-body">
        {!session.role && (
          <>
            <div className="task-hint">
              Урок працює через пряме з'єднання між браузерами. Учитель створює кімнату й ділиться посиланням.
            </div>
            <div className="task-section">Ваше ім'я</div>
            <input
              className="task-input"
              value={name}
              placeholder="Наприклад, Олена Петрівна"
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />

            <div className="task-section">Я вчитель</div>
            <button
              type="button"
              className="island-cta task-make"
              onClick={() => onStartHost(rememberName())}
              disabled={session.status === "connecting"}
            >
              <Users size={15} /> Створити урок
            </button>

            <div className="task-divider" />
            <div className="task-section">Я учень</div>
            <input
              className="task-input"
              value={code}
              placeholder="Код або посилання уроку"
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onJoin(code, rememberName());
              }}
            />
            <button
              type="button"
              className="island-cta task-make"
              onClick={() => onJoin(code, rememberName())}
              disabled={session.status === "connecting" || !code.trim()}
            >
              Приєднатися
            </button>

            {session.status === "connecting" && <div className="task-note">Підключаємося…</div>}
            {session.error && <div className="task-note is-error">{session.error}</div>}
          </>
        )}

        {session.role && (
          <>
            <div className={"study-status is-" + session.status}>
              <span className="study-dot" />
              {session.status === "live"
                ? host
                  ? "Урок відкрито"
                  : `Ви в уроці${session.hostName ? " · " + session.hostName : ""}`
                : session.status === "connecting"
                  ? "Підключення…"
                  : session.error || "Немає зв'язку"}
            </div>

            <div className="task-section">Код уроку</div>
            <div className="task-answer-row">
              <input className="task-input" readOnly value={session.sessionId} onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="task-link-btn" onClick={() => void copy(session.sessionId, "Код скопійовано")}>
                <Copy size={13} />
              </button>
            </div>

            {host && (
              <>
                <div className="task-section">Посилання для учнів</div>
                <input className="task-input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
                <div className="task-actions">
                  <button type="button" className="task-link-btn" onClick={() => void copy(link, "Посилання скопійовано")}>
                    <Copy size={13} /> Копіювати посилання
                  </button>
                  <button type="button" className="task-link-btn" onClick={() => void copy(session.sessionId, "Код скопійовано")}>
                    Копіювати код
                  </button>
                </div>

                <div className="task-section">Дозволи учням</div>
                <label className="study-toggle">
                  <input
                    type="checkbox"
                    checked={session.permissions.canDraw}
                    onChange={(e) => session.changePermissions({ ...session.permissions, canDraw: e.target.checked })}
                  />
                  <span>Перетягувати фігури й точки</span>
                </label>
                <label className="study-toggle">
                  <input
                    type="checkbox"
                    checked={session.permissions.canCreate}
                    onChange={(e) => session.changePermissions({ ...session.permissions, canCreate: e.target.checked })}
                  />
                  <span>Додавати нові фігури</span>
                </label>

                <div className="task-section">Учасники ({session.guests.length + 1})</div>
                <ul className="study-roster">
                  <li>
                    <span className="study-avatar">У</span>
                    <span>{session.hostName || "Учитель"}</span>
                    <span className="study-role">вчитель</span>
                  </li>
                  {session.guests.map((g) => (
                    <li key={g.id}>
                      <span className="study-avatar">{g.name.slice(0, 1).toUpperCase()}</span>
                      <span>{g.name}</span>
                    </li>
                  ))}
                </ul>

                {task && (
                  <button type="button" className="task-link-btn" onClick={onShareTask}>
                    <Check size={13} /> Надіслати поточне завдання
                  </button>
                )}
              </>
            )}

            {guest && (
              <div className="task-hint">
                {session.permissions.canDraw ? "Можна перетягувати фігури." : "Перетягувати фігури заборонено вчителем."}
                {session.permissions.canCreate ? " Можна додавати фігури." : " Додавати фігури заборонено."}
              </div>
            )}

            {copied && <div className="task-note">{copied}</div>}
            {session.error && session.status !== "live" && <div className="task-note is-error">{session.error}</div>}

            <div className="task-actions">
              <button type="button" className="task-link-btn" onClick={session.leave}>
                <LogOut size={13} /> {host ? "Завершити урок" : "Вийти з уроку"}
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
