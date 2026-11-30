# Realtime Chat App
**Live demo:** https://realtime-chat-client-qpf6.onrender.com
> Hosted on free tiers, so the first load after a quiet period can take up to a minute while the server wakes up.
Real-time chat with rooms, persistent history and JWT authentication.

![Chat app with rooms sidebar](docs/screenshot.png)

## Features
- Live messaging with Socket.io
- Sign up / log in (bcrypt password hashing, JWT)
- Socket connections authenticated at handshake
- Multiple rooms, message history saved in PostgreSQL
- Whole stack runs with one command via Docker Compose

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
The client logs in over REST and receives a JWT. It then opens a Socket.io connection with the token. The server verifies it before allowing any events, saves each message with Prisma, and broadcasts it to the room.