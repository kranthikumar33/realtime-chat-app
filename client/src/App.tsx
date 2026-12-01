import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import "./App.css";

const API = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

type Msg = { user: string; text: string; system?: boolean };
type Person = { id: number; username: string };
type Target =
  | { type: "room"; name: string }
  | { type: "dm"; id: number; username: string };

function loadTarget(): Target | null {
  try {
    const raw = localStorage.getItem("target");
    return raw ? (JSON.parse(raw) as Target) : null;
  } catch {
    return null;
  }
}

function emitJoin(socket: Socket, t: Target) {
  if (t.type === "room") socket.emit("join", t.name);
  else socket.emit("joinDm", t.id);
}

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("token") ?? "");
  const [username, setUsername] = useState(
    localStorage.getItem("username") ?? "",
  );

  // login form
  const [formUser, setFormUser] = useState("");
  const [formPass, setFormPass] = useState("");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState("");

  // chat
  const [target, setTarget] = useState<Target | null>(loadTarget());
  const [rooms, setRooms] = useState<string[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [newRoom, setNewRoom] = useState("");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const socketRef = useRef<Socket | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [unread, setUnread] = useState<Record<number, number>>({});
  const targetRef = useRef<Target | null>(target);

  // Keep a copy of the current chat that the socket listeners can read
  useEffect(() => {
    targetRef.current = target;
  }, [target]);
  // Connect to the server whenever we have a token
  useEffect(() => {
    if (!token) return;
    const socket = io(API, { auth: { token } });
    socketRef.current = socket;

    socket.on("connect", () => {
      const saved = loadTarget();
      if (saved) emitJoin(socket, saved);
    });
    socket.on("connect_error", () => logout()); // bad or expired token
    socket.on("rooms", (list: string[]) => setRooms(list));
    socket.on("history", (list: Msg[]) => setMessages(list));
    socket.on("message", (m: Msg) => setMessages((prev) => [...prev, m]));
    socket.on("system", (t: string) =>
      setMessages((prev) => [...prev, { user: "", text: t, system: true }]),
    );
    socket.on("dmNotify", ({ fromId }: { fromId: number }) => {
      const t = targetRef.current;
      if (t?.type === "dm" && t.id === fromId) return; // already looking at it
      setUnread((prev) => ({ ...prev, [fromId]: (prev[fromId] ?? 0) + 1 }));
    });
    socket.on("unread", (counts: Record<number, number>) => {
      const next = { ...counts };
      const t = targetRef.current;
      if (t?.type === "dm") delete next[t.id]; // the chat I have open isn't unread
      setUnread(next);
    });
    return () => {
      socket.disconnect();
    };
  }, [token]);

  // Load the list of people, and refresh it every 10 seconds
  useEffect(() => {
    if (!token) return;
    const load = () =>
      fetch(`${API}/users`, { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => (r.ok ? r.json() : []))
        .then((list: Person[]) => setPeople(list))
        .catch(() => {});
    load();
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, [token]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function submitAuth() {
    setError("");
    try {
      const res = await fetch(`${API}/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: formUser, password: formPass }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Something went wrong");
        return;
      }
      localStorage.setItem("token", data.token);
      localStorage.setItem("username", data.username);
      setUsername(data.username);
      setToken(data.token);
      setFormPass("");
    } catch {
      setError(
        "Can't reach the server. It may be waking up, try again in a minute.",
      );
    }
  }

  function logout() {
    localStorage.removeItem("token");
    localStorage.removeItem("username");
    localStorage.removeItem("target");
    setToken("");
    setUsername("");
    setTarget(null);
    setMessages([]);
    setPeople([]);
    setUnread({});
  }

  function open(t: Target) {
    localStorage.setItem("target", JSON.stringify(t));
    setTarget(t);
    if (t.type === "dm") setUnread((prev) => ({ ...prev, [t.id]: 0 }));
    setMessages([]);
    if (socketRef.current) emitJoin(socketRef.current, t);
  }

  function send() {
    if (!text.trim()) return;
    socketRef.current?.emit("message", text);
    setText("");
  }

  // Screen 1: login / register
  if (!token) {
    return (
      <div className="join">
        <h2>{mode === "login" ? "Log in" : "Create account"}</h2>
        <input
          placeholder="Username"
          value={formUser}
          onChange={(e) => setFormUser(e.target.value)}
        />
        <input
          type="password"
          placeholder="Password"
          value={formPass}
          onChange={(e) => setFormPass(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submitAuth()}
        />
        {error && <div className="error">{error}</div>}
        <button onClick={submitAuth}>
          {mode === "login" ? "Log in" : "Sign up"}
        </button>
        <button
          className="link"
          onClick={() => {
            setError("");
            setMode(mode === "login" ? "register" : "login");
          }}
        >
          {mode === "login" ? "No account? Sign up" : "Have an account? Log in"}
        </button>
      </div>
    );
  }

  const title = !target
    ? ""
    : target.type === "room"
      ? `# ${target.name}`
      : `@ ${target.username}`;

  // Screen 2: sidebar + chat
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="me">
          <span>{username}</span>
          <button className="link" onClick={logout}>
            Log out
          </button>
        </div>

        <div className="section">Rooms</div>
        <div className="rooms">
          {rooms.map((r) => (
            <button
              key={r}
              className={
                target?.type === "room" && target.name === r
                  ? "room active"
                  : "room"
              }
              onClick={() => open({ type: "room", name: r })}
            >
              # {r}
            </button>
          ))}
        </div>
        <input
          className="newroom"
          placeholder="New room + Enter"
          value={newRoom}
          onChange={(e) => setNewRoom(e.target.value)}
          onKeyDown={(e) => {
            const name = newRoom.trim();
            if (e.key === "Enter" && name && !name.startsWith("dm:")) {
              open({ type: "room", name });
              setNewRoom("");
            }
          }}
        />

        <div className="section">People</div>
        <div className="rooms">
          {people.length === 0 && (
            <div className="hint">No other users yet</div>
          )}
          {people.map((p) => (
            <button
              key={p.id}
              className={
                target?.type === "dm" && target.id === p.id
                  ? "room active"
                  : "room"
              }
              onClick={() =>
                open({ type: "dm", id: p.id, username: p.username })
              }
            >
              @ {p.username}
              {(unread[p.id] ?? 0) > 0 && (
                <span className="badge">{unread[p.id]}</span>
              )}
            </button>
          ))}
        </div>
      </aside>

      <main className="chat">
        {!target ? (
          <div className="empty">Pick a room or a person on the left</div>
        ) : (
          <>
            <header>{title}</header>
            <div className="messages">
              {messages.map((m, i) =>
                m.system ? (
                  <div key={i} className="system">
                    {m.text}
                  </div>
                ) : (
                  <div
                    key={i}
                    className={m.user === username ? "msg mine" : "msg"}
                  >
                    <span className="who">{m.user}</span>
                    {m.text}
                  </div>
                ),
              )}
              <div ref={bottomRef} />
            </div>
            <div className="composer">
              <input
                placeholder="Type a message"
                maxLength={1000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && send()}
              />
              <button onClick={send}>Send</button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
