import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import "./App.css";

type Msg = { user: string; text: string; system?: boolean };

export default function App() {
  const [username, setUsername] = useState("");
  const [room, setRoom] = useState("general");
  const [joined, setJoined] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const socketRef = useRef<Socket | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const socket = io("http://localhost:4000");
    socketRef.current = socket;

    socket.on("history", (list: Msg[]) => setMessages(list));
    socket.on("message", (m: Msg) => setMessages((prev) => [...prev, m]));
    socket.on("system", (t: string) =>
      setMessages((prev) => [...prev, { user: "", text: t, system: true }])
    );

    return () => {
      socket.disconnect();
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function join() {
  if (!username.trim() || !room.trim()) return;
  const socket = socketRef.current;
  if (!socket?.connected) {
    alert("Can't reach the server. Is it running on port 4000?");
    return;
  }
  socket.emit("join", room.trim(), username.trim());
  setJoined(true);
}

  function send() {
    if (!text.trim()) return;
    socketRef.current?.emit("message", text);
    setText("");
  }

  if (!joined) {
    return (
      <div className="join">
        <h2>Join a chat</h2>
        <input
          placeholder="Your name"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <input
          placeholder="Room"
          value={room}
          onChange={(e) => setRoom(e.target.value)}
        />
        <button onClick={join}>Join</button>
      </div>
    );
  }

  return (
    <div className="chat">
      <header># {room}</header>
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