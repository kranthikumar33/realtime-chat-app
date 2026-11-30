import express from "express";
import http from "http";
import cors from "cors";
import path from "path";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import { PrismaClient } from "@prisma/client";

const secret = process.env.JWT_SECRET;
if (!secret) throw new Error("JWT_SECRET is missing in .env");
const JWT_SECRET: string = secret;

const prisma = new PrismaClient();
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));

function makeToken(user: { id: number; username: string }) {
  return jwt.sign({ userId: user.id, username: user.username }, JWT_SECRET, {
    expiresIn: "7d",
  });
}

// Sign up
app.post("/register", async (req, res) => {
  const { username, password } = req.body ?? {};
  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    username.trim().length < 3 ||
    password.length < 6
  ) {
    res.status(400).json({ error: "Username min 3 chars, password min 6 chars" });
    return;
  }
  const name = username.trim();
  const exists = await prisma.user.findUnique({ where: { username: name } });
  if (exists) {
    res.status(409).json({ error: "Username already taken" });
    return;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({ data: { username: name, passwordHash } });
  res.json({ token: makeToken(user), username: user.username });
});

// Log in
app.post("/login", async (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== "string" || typeof password !== "string") {
    res.status(400).json({ error: "Username and password required" });
    return;
  }
  const user = await prisma.user.findUnique({ where: { username: username.trim() } });
  const ok = user && (await bcrypt.compare(password, user.passwordHash));
  if (!user || !ok) {
    res.status(401).json({ error: "Wrong username or password" });
    return;
  }
  res.json({ token: makeToken(user), username: user.username });
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

async function roomNames() {
  const rooms = await prisma.room.findMany({ orderBy: { name: "asc" } });
  return rooms.map((r) => r.name);
}
// The gate: check the wristband before allowing any socket connection
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    const payload = jwt.verify(token, JWT_SECRET) as { userId: number; username: string };
    socket.data.userId = payload.userId;
    socket.data.username = payload.username;
    next();
  } catch {
    next(new Error("unauthorized"));
  }
});

io.on("connection", (socket) => {
  roomNames().then((names) => socket.emit("rooms", names));
  socket.on("join", async (roomName: string) => {
    if (typeof roomName !== "string" || !roomName.trim()) return;

    const room = await prisma.room.upsert({
      where: { name: roomName.trim() },
      update: {},
      create: { name: roomName.trim() },
    });

    socket.data.roomId = room.id;
    socket.data.roomName = room.name;
    if (socket.data.roomName) socket.leave(socket.data.roomName);
    socket.join(room.name);
    io.emit("rooms", await roomNames());

    const history = await prisma.message.findMany({
      where: { roomId: room.id },
      orderBy: { createdAt: "asc" },
      take: 50,
      include: { user: true },
    });
    socket.emit(
      "history",
      history.map((m) => ({ user: m.user.username, text: m.text }))
    );

    io.to(room.name).emit("system", `${socket.data.username} joined ${room.name}`);
  });

  socket.on("message", async (text: string) => {
    if (!socket.data.roomId || typeof text !== "string" || !text.trim()) return;

    await prisma.message.create({
      data: { text, userId: socket.data.userId, roomId: socket.data.roomId },
    });

    io.to(socket.data.roomName).emit("message", {
      user: socket.data.username,
      text,
    });
  });
});

const PORT = Number(process.env.PORT) || 4000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));