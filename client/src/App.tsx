import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import "./App.css";

const API = "http://localhost:4000";

type Msg = { user: string; text: string; system?: boolean };

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("token") ?? "");
  const [username, setUsername] = useState(localStorage.getItem("username") ?? "");

  // login form
  const [formUser, setFormUser] = useState("");
  const [formPass, setFormPass] = useState("");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState("");

  // chat
  const [room, setRoom] = useState(localStorage.getItem("room") ?? "general");
  const [joined, setJoined] = useState(!!localStorage.getItem("room"));
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const socketRef = useRef<Socket | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Connect to the server whenever we have a token
  useEffect(() => {
    if (!token) return;
    const socket = io(API, { auth: { token } });
    socketRef.current = socket;
    socket.on("connect", () => {
  const saved = localStorage.getItem("room");
  if (saved) socket.emit("join", saved);
});
    socket.on("connect_error", () => logout()); // bad or expired token
    socket.on("history", (list: Msg[]) => setMessages(list));
    socket.on("message", (m: Msg) => setMessages((prev) => [...prev, m]));
    socket.on("system", (t: string) =>
      setMessages((prev) => [...prev, { user: "", text: t, system: true }])
    );

    return () => {
      socket.disconnect();
    };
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
      setError("Can't reach the server. Is it running on port 4000?");
    }
  }

  function logout() {
    localStorage.removeItem("token");
    localStorage.removeItem("username");
    setToken("");
    setUsername("");
    setJoined(false);
    setMessages([]);
    localStorage.removeItem("room");
  }

  function join() {
  if (!room.trim()) return;
  const name = room.trim();
  localStorage.setItem("room", name);
  setMessages([]);
  socketRef.current?.emit("join", name);
  setJoined(true);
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

  // Screen 2: pick a room
  if (!joined) {
    return (
      <div className="join">
        <h2>Hi, {username}</h2>
        <input
          placeholder="Room"
          value={room}
          onChange={(e) => setRoom(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && join()}
        />
        <button onClick={join}>Join room</button>
        <button className="link" onClick={logout}>Log out</button>
      </div>
    );
  }

  // Screen 3: the chat
  return (
    <div className="chat">
      <header>
        <span># {room}</span>
        <button className="link" onClick={logout}>Log out</button>
      </header>
      <div className="messages">
        {messages.map((m, i) =>
          m.system ? (
            <div key={i} className="system">{m.text}</div>
          ) : (
            <div key={i} className={m.user === username ? "msg mine" : "msg"}>
              <span className="who">{m.user}</span>
              {m.text}
            </div>
          )
        )}
        <div ref={bottomRef} />
      </div>
      <div className="composer">
        <input
          placeholder="Type a message"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
        />
        <button onClick={send}>Send</button>
      </div>
    </div>
  );
}