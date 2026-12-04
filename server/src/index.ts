import express from "express";
import http from "http";
import cors from "cors";
import path from "path";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Server, Socket } from "socket.io";
import { PrismaClient } from "@prisma/client";

const secret = process.env.JWT_SECRET;
if (!secret) throw new Error("JWT_SECRET is missing in .env");
const JWT_SECRET: string = secret;
const CLIENT_URL = process.env.CLIENT_URL; // set on Render, left empty locally

const prisma = new PrismaClient();
const app = express();
app.use(cors(CLIENT_URL ? { origin: CLIENT_URL } : undefined));
app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));

type TokenPayload = { userId: number; username: string };

function makeToken(user: { id: number; username: string }) {
  return jwt.sign({ userId: user.id, username: user.username }, JWT_SECRET, {
    expiresIn: "7d",
  });
}

function readToken(token: unknown): TokenPayload | null {
  try {
    return jwt.verify(String(token), JWT_SECRET) as TokenPayload;
  } catch {
    return null;
  }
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
    res
      .status(400)
      .json({ error: "Username min 3 chars, password min 6 chars" });
    return;
  }
  const name = username.trim();
  const exists = await prisma.user.findUnique({ where: { username: name } });
  if (exists) {
    res.status(409).json({ error: "Username already taken" });
    return;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: { username: name, passwordHash },
  });
  res.json({ token: makeToken(user), username: user.username });
});

// Log in
app.post("/login", async (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== "string" || typeof password !== "string") {
    res.status(400).json({ error: "Username and password required" });
    return;
  }
  const user = await prisma.user.findUnique({
    where: { username: username.trim() },
  });
  const ok = user && (await bcrypt.compare(password, user.passwordHash));
  if (!user || !ok) {
    res.status(401).json({ error: "Wrong username or password" });
    return;
  }
  res.json({ token: makeToken(user), username: user.username });
});

// People you can message (everyone except you)
app.get("/users", async (req, res) => {
  const header = req.headers.authorization ?? "";
  const me = readToken(header.startsWith("Bearer ") ? header.slice(7) : "");
  if (!me) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  const users = await prisma.user.findMany({
    where: { id: { not: me.userId } },
    select: { id: true, username: true },
    orderBy: { username: "asc" },
  });
  res.json(users);
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: CLIENT_URL ?? "*" } });

// The gate: check the wristband before allowing any socket connection
io.use((socket, next) => {
  const payload = readToken(socket.handshake.auth?.token);
  if (!payload) return next(new Error("unauthorized"));
  socket.data.userId = payload.userId;
  socket.data.username = payload.username;
  next();
});

// Public rooms only: DM rooms are hidden from this list
async function roomNames() {
  const rooms = await prisma.room.findMany({
    where: { isDirect: false },
    orderBy: { name: "asc" },
  });
  return rooms.map((r) => r.name);
}

// Remember that this user has now read everything in this room
async function markRead(userId: number, roomId: number) {
  await prisma.roomRead.upsert({
    where: { userId_roomId: { userId, roomId } },
    update: { lastReadAt: new Date() },
    create: { userId, roomId },
  });
}

// For each person who sent me unread messages: how many
async function unreadCounts(userId: number) {
  const rooms = await prisma.room.findMany({
    where: {
      isDirect: true,
      OR: [
        { name: { startsWith: `dm:${userId}:` } },
        { name: { endsWith: `:${userId}` } },
      ],
    },
  });
  const result: Record<number, number> = {};
  for (const room of rooms) {
    const [, a, b] = room.name.split(":");
    const otherId = Number(a) === userId ? Number(b) : Number(a);
    const read = await prisma.roomRead.findUnique({
      where: { userId_roomId: { userId, roomId: room.id } },
    });
    const count = await prisma.message.count({
      where: {
        roomId: room.id,
        userId: { not: userId },
        ...(read ? { createdAt: { gt: read.lastReadAt } } : {}),
      },
    });
    if (count > 0) result[otherId] = count;
  }
  return result;
}

// Move a socket into a room (leaving the old one first) and send its history
async function enterRoom(
  socket: Socket,
  room: { id: number; name: string },
  announce: boolean,
) {
  if (socket.data.roomName) {
    // Leaving a private chat counts as having read it
    if (socket.data.roomName.startsWith("dm:")) {
      await markRead(socket.data.userId, socket.data.roomId);
    }
    socket.leave(socket.data.roomName);
  }
  socket.data.roomId = room.id;
  socket.data.roomName = room.name;
  socket.join(room.name);
  if (room.name.startsWith("dm:")) await markRead(socket.data.userId, room.id);

    const history = (
    await prisma.message.findMany({
      where: { roomId: room.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { user: true },
    })
  ).reverse();
  socket.emit(
    "history",
    history.map((m) => ({ user: m.user.username, text: m.text })),
  );

  if (announce) {
    io.to(room.name).emit(
      "system",
      `${socket.data.username} joined ${room.name}`,
    );
    io.emit("rooms", await roomNames());
  }
}

io.on("connection", (socket) => {
  socket.join(`user:${socket.data.userId}`);
  roomNames().then((names) => socket.emit("rooms", names));
  unreadCounts(socket.data.userId).then((counts) =>
    socket.emit("unread", counts),
  );

  socket.on("disconnect", async () => {
    if (socket.data.roomName?.startsWith("dm:")) {
      await markRead(socket.data.userId, socket.data.roomId);
    }
  });

  // Public room
  socket.on("join", async (roomName: string) => {
    if (typeof roomName !== "string") return;
    const name = roomName.trim();
    if (!name || name.startsWith("dm:") || name.startsWith("user:")) return; // DM rooms can't be joined by name

    const room = await prisma.room.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    await enterRoom(socket, room, true);
  });

  // Private 1-to-1 chat: the room name is built from verified IDs
  socket.on("joinDm", async (otherId: number) => {
    if (!Number.isInteger(otherId) || otherId === socket.data.userId) return;
    const other = await prisma.user.findUnique({ where: { id: otherId } });
    if (!other) return;

    const [a, b] = [socket.data.userId as number, otherId].sort(
      (x, y) => x - y,
    );
    const name = `dm:${a}:${b}`;
    const room = await prisma.room.upsert({
      where: { name },
      update: {},
      create: { name, isDirect: true },
    });
    await enterRoom(socket, room, false);
  });

  socket.on("message", async (text: string) => {
    if (!socket.data.roomId || typeof text !== "string" || !text.trim()) return;
    if (text.length > 1000) return; // ignore huge messages
    await prisma.message.create({
      data: { text, userId: socket.data.userId, roomId: socket.data.roomId },
    });

    io.to(socket.data.roomName).emit("message", {
      user: socket.data.username,
      text,
    });
    // Tell the other person about the new private message
    if (socket.data.roomName.startsWith("dm:")) {
      const [, a, b] = socket.data.roomName.split(":");
      const otherId = Number(a) === socket.data.userId ? Number(b) : Number(a);
      io.to(`user:${otherId}`).emit("dmNotify", { fromId: socket.data.userId });
    }
  });
});

const PORT = Number(process.env.PORT) || 4000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
