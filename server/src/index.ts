import express from "express";
import http from "http";
import cors from "cors";
import path from "path";
import { Server } from "socket.io";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const app = express();
app.use(cors());
app.use(express.static(path.join(__dirname, "../public")));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

io.on("connection", (socket) => {
  // Someone enters a room
  socket.on("join", async (roomName: string, username: string) => {
    if (!roomName?.trim() || !username?.trim()) return;
    const user = await prisma.user.upsert({
      where: { username },
      update: {},
      create: { username },
    });
    const room = await prisma.room.upsert({
      where: { name: roomName },
      update: {},
      create: { name: roomName },
    });

    socket.data.userId = user.id;
    socket.data.username = user.username;
    socket.data.roomId = room.id;
    socket.data.roomName = room.name;
    socket.join(room.name);

    // Send the last 50 old messages to this person only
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

    io.to(room.name).emit("system", `${user.username} joined ${room.name}`);
  });

  // Someone sends a message
  socket.on("message", async (text: string) => {
    if (!socket.data.roomId || typeof text !== "string" || !text.trim()) return;
    await prisma.message.create({
      data: {
        text,
        userId: socket.data.userId,
        roomId: socket.data.roomId,
      },
    });

    io.to(socket.data.roomName).emit("message", {
      user: socket.data.username,
      text,
    });
  });
});

server.listen(4000, () => console.log("Server running on http://localhost:4000"));