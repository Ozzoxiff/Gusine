import { useCallback, useEffect, useRef, useState } from "react";
import Peer, { type DataConnection } from "peerjs";
import type { SavedScene } from "./storage";
import { codeFromLink, type Task } from "./task";

export interface StudyPermissions {
  canDraw: boolean;
  canCreate: boolean;
}

export interface StudyGuest {
  id: string;
  name: string;
}

export type StudyRole = "host" | "guest" | null;
export type StudyStatus = "idle" | "connecting" | "live" | "error";

interface StudyHandlers {
  onScene: (scene: SavedScene) => void;
  onTask: (task: Task | null) => void;
  onPermissions: (permissions: StudyPermissions) => void;
}

type StudyMessage =
  | { type: "hello"; name: string }
  | { type: "init"; scene: SavedScene; task: Task | null; permissions: StudyPermissions; hostName: string }
  | { type: "scene"; scene: SavedScene }
  | { type: "task"; task: Task | null }
  | { type: "permissions"; permissions: StudyPermissions }
  | { type: "roster"; guests: StudyGuest[] };

const DEFAULT_PERMISSIONS: StudyPermissions = { canDraw: true, canCreate: true };

const makeSessionId = () => {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  let id = "";
  for (let i = 0; i < 8; i++) id += chars[Math.floor(Math.random() * chars.length)];
  return `gusine-${id}`;
};

const errorText = (err: unknown) => {
  const type = (err as { type?: string })?.type;
  switch (type) {
    case "unavailable-id":
      return "Цей код уроку вже зайнятий. Спробуйте створити новий.";
    case "peer-unavailable":
      return "Не знайдено уроку з таким кодом. Перевірте посилання.";
    case "network":
    case "server-error":
      return "Немає зв'язку з сервером уроку. Перевірте інтернет.";
    case "browser-incompatible":
      return "Браузер не підтримує спільну роботу.";
    default:
      return (err as { message?: string })?.message || "Не вдалося під'єднатися до уроку.";
  }
};

export function useStudySession(handlers: StudyHandlers) {
  const cb = useRef(handlers);
  cb.current = handlers;

  const [role, setRole] = useState<StudyRole>(null);
  const [status, setStatus] = useState<StudyStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [guests, setGuests] = useState<StudyGuest[]>([]);
  const [hostName, setHostName] = useState("");
  const [myName, setMyName] = useState("");
  const [permissions, setPermissions] = useState<StudyPermissions>(DEFAULT_PERMISSIONS);

  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const connsRef = useRef<Map<string, DataConnection>>(new Map());
  const namesRef = useRef<Map<string, string>>(new Map());
  const sceneRef = useRef<SavedScene | null>(null);
  const taskRef = useRef<Task | null>(null);
  const permissionsRef = useRef<StudyPermissions>(DEFAULT_PERMISSIONS);
  const roleRef = useRef<StudyRole>(null);
  const hostNameRef = useRef("");

  roleRef.current = role;

  const send = useCallback((conn: DataConnection, msg: StudyMessage) => {
    try {
      if (conn.open) conn.send(msg);
    } catch {
      /* з'єднання могло закритися */
    }
  }, []);

  const broadcast = useCallback(
    (msg: StudyMessage, except?: string) => {
      connsRef.current.forEach((conn, id) => {
        if (id !== except) send(conn, msg);
      });
    },
    [send]
  );

  const publishRoster = useCallback(() => {
    const list: StudyGuest[] = [...connsRef.current.keys()].map((id) => ({
      id,
      name: namesRef.current.get(id) || "Гість",
    }));
    setGuests(list);
    broadcast({ type: "roster", guests: list });
  }, [broadcast]);

  const applyPermissions = useCallback((p: StudyPermissions) => {
    permissionsRef.current = p;
    setPermissions(p);
    cb.current.onPermissions(p);
  }, []);

  const hostMessage = useCallback(
    (conn: DataConnection, data: unknown) => {
      const msg = data as StudyMessage;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "hello") {
        namesRef.current.set(conn.peer, msg.name?.trim() || "Гість");
        if (!sceneRef.current) return;
        send(conn, {
          type: "init",
          scene: sceneRef.current,
          task: taskRef.current,
          permissions: permissionsRef.current,
          hostName: hostNameRef.current,
        });
        publishRoster();
        return;
      }
      if (msg.type === "scene") {
        if (!permissionsRef.current.canDraw && !permissionsRef.current.canCreate) return;
        cb.current.onScene(msg.scene);
        broadcast({ type: "scene", scene: msg.scene }, conn.peer);
      }
    },
    [broadcast, publishRoster, send]
  );

  const attachHostConnection = useCallback(
    (conn: DataConnection) => {
      conn.on("open", () => {
        connsRef.current.set(conn.peer, conn);
        publishRoster();
      });
      conn.on("data", (data) => hostMessage(conn, data));
      conn.on("close", () => {
        connsRef.current.delete(conn.peer);
        namesRef.current.delete(conn.peer);
        publishRoster();
      });
      conn.on("error", () => {
        connsRef.current.delete(conn.peer);
        namesRef.current.delete(conn.peer);
        publishRoster();
      });
    },
    [hostMessage, publishRoster]
  );

  const destroy = useCallback(() => {
    connsRef.current.forEach((conn) => {
      try {
        conn.close();
      } catch {
        /* ignore */
      }
    });
    connsRef.current.clear();
    namesRef.current.clear();
    connRef.current?.close();
    connRef.current = null;
    peerRef.current?.destroy();
    peerRef.current = null;
  }, []);

  const leave = useCallback(() => {
    destroy();
    setRole(null);
    setStatus("idle");
    setError(null);
    setSessionId("");
    setGuests([]);
    setHostName("");
    setMyName("");
    setPermissions(DEFAULT_PERMISSIONS);
    permissionsRef.current = DEFAULT_PERMISSIONS;
    sceneRef.current = null;
    taskRef.current = null;
    hostNameRef.current = "";
    if (window.location.hash.startsWith("#study=")) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, [destroy]);

  const startHost = useCallback(
    (name: string, scene: SavedScene, task: Task | null) => {
      destroy();
      const id = makeSessionId();
      const cleanName = name.trim() || "Учитель";
      sceneRef.current = scene;
      taskRef.current = task;
      hostNameRef.current = cleanName;
      setRole("host");
      setStatus("connecting");
      setError(null);
      setSessionId(id);
      setHostName(cleanName);
      setMyName(cleanName);
      setGuests([]);
      applyPermissions(DEFAULT_PERMISSIONS);

      const peer = new Peer(id);
      peerRef.current = peer;
      peer.on("open", () => setStatus("live"));
      peer.on("connection", attachHostConnection);
      peer.on("error", (err) => {
        setError(errorText(err));
        setStatus("error");
      });
    },
    [applyPermissions, attachHostConnection, destroy]
  );

  const startGuest = useCallback(
    (id: string, name: string) => {
      destroy();
      const cleanId = codeFromLink(id);
      const cleanName = name.trim() || "Гість";
      if (!cleanId) {
        setError("Введіть код уроку.");
        setStatus("error");
        return;
      }
      setRole("guest");
      setStatus("connecting");
      setError(null);
      setSessionId(cleanId);
      setMyName(cleanName);
      setGuests([]);
      hostNameRef.current = "";

      const peer = new Peer();
      peerRef.current = peer;
      peer.on("open", () => {
        const conn = peer.connect(cleanId, { reliable: true });
        connRef.current = conn;
        conn.on("open", () => {
          setStatus("live");
          send(conn, { type: "hello", name: cleanName });
        });
        conn.on("data", (data) => {
          const msg = data as StudyMessage;
          if (!msg || typeof msg !== "object") return;
          if (msg.type === "init") {
            hostNameRef.current = msg.hostName;
            setHostName(msg.hostName);
            applyPermissions(msg.permissions);
            cb.current.onTask(msg.task);
            cb.current.onScene(msg.scene);
            setStatus("live");
          } else if (msg.type === "scene") {
            cb.current.onScene(msg.scene);
          } else if (msg.type === "task") {
            cb.current.onTask(msg.task);
          } else if (msg.type === "permissions") {
            applyPermissions(msg.permissions);
          } else if (msg.type === "roster") {
            setGuests(msg.guests);
          }
        });
        conn.on("close", () => {
          setStatus("idle");
          setError("Учитель завершив урок.");
          setRole(null);
        });
        conn.on("error", (err) => {
          setError(errorText(err));
          setStatus("error");
        });
      });
      peer.on("error", (err) => {
        setError(errorText(err));
        setStatus("error");
      });
    },
    [applyPermissions, destroy, send]
  );

  const pushScene = useCallback(
    (scene: SavedScene) => {
      sceneRef.current = scene;
      const r = roleRef.current;
      if (r === "host") broadcast({ type: "scene", scene });
      else if (r === "guest" && (permissionsRef.current.canDraw || permissionsRef.current.canCreate) && connRef.current) {
        send(connRef.current, { type: "scene", scene });
      }
    },
    [broadcast, send]
  );

  const pushTask = useCallback(
    (task: Task | null) => {
      taskRef.current = task;
      if (roleRef.current === "host") broadcast({ type: "task", task });
    },
    [broadcast]
  );

  const changePermissions = useCallback(
    (p: StudyPermissions) => {
      applyPermissions(p);
      if (roleRef.current === "host") broadcast({ type: "permissions", permissions: p });
    },
    [applyPermissions, broadcast]
  );

  useEffect(() => () => destroy(), [destroy]);

  return {
    role,
    status,
    error,
    sessionId,
    guests,
    hostName,
    myName,
    permissions,
    startHost,
    startGuest,
    leave,
    pushScene,
    pushTask,
    changePermissions,
  };
}

export type StudySession = ReturnType<typeof useStudySession>;
