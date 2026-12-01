# Realtime Chat App
**Live demo:** https://realtime-chat-client-qpf6.onrender.com
> Hosted on free tiers, so the first load after a quiet period can take up to a minute while the server wakes up.
Real-time chat with rooms, persistent history and JWT authentication.

![Chat app with rooms sidebar](docs/screenshot.png)
![Unread badge on a private chat](docs/unread.png)

## Features
- Live messaging with Socket.io
- Sign up / log in (bcrypt password hashing, JWT)
- Socket connections authenticated at handshake
- Multiple rooms, message history saved in PostgreSQL
- Whole stack runs with one command via Docker Compose
- Private 1-to-1 chats between registered users, hidden from the public room list
- Unread message badges that are saved in the database, so they survive refreshes and logouts

## Tech stack
React + TypeScript (Vite) · Node.js + Express · Socket.io · PostgreSQL · Prisma · Docker

## Run it
1. Create `server/.env`:
   ```
   JWT_SECRET="any-long-random-string"
   DATABASE_URL="postgresql://chat:chat_dev_pw@localhost:5432/chatapp"
   ```
2. Start everything:
   ```
   docker compose up --build
   ```
3. Open http://localhost:5173

## How it works
The client logs in over REST and receives a JWT. It then opens a Socket.io connection with the token. The server verifies it before allowing any events, saves each message with Prisma, and broadcasts it to the room.Each user's socket joins a personal room (user:<id>), the server sends a notification there when a private message arrives, and a RoomRead table stores when each user last opened each chat.