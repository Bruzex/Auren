# Auren

**Auren** is a privacy-focused glassmorphism social chat and stories platform built with the MERN stack (`React + Vite + TypeScript`, `Node.js + Express`, `MongoDB + Mongoose`, and `Socket.IO`).

---

## Project Structure

```text
Auren/
├── Client/          <- Frontend application (React + Vite + TypeScript + Tailwind CSS)
│   ├── public/      <- Favicons and static media assets
│   ├── src/
│   │   ├── config/      <- Centralized environment-based API & Socket.IO configuration
│   │   ├── components/  <- Reusable UI, chat, stories, rooms, and layout components
│   │   ├── context/     <- AuthContext & Socket lifecycle synchronization
│   │   ├── pages/       <- Screens (Auth, Home, Chats, Search, Notifications, Profile, Rooms, CreateStory)
│   │   ├── services/    <- Typed REST API and Socket.IO client modules
│   │   ├── types/       <- Shared TypeScript domain interfaces
│   │   └── utils/       <- Helpers for room codes, time formatting, and user cache
│   ├── .env.example
│   ├── vercel.json
│   └── package.json
│
├── Server/          <- Backend service (Node.js + Express + TypeScript + Socket.IO + MongoDB)
│   ├── src/
│   │   ├── config/      <- Environment validation, MongoDB Atlas setup, Cloudinary
│   │   ├── controllers/ <- Auth, Users, Chats, Stories, Rooms, Notifications
│   │   ├── middleware/  <- JWT auth, Zod validation, Multer uploads, centralized error handler
│   │   ├── models/      <- Mongoose schemas and indexes
│   │   ├── routes/      <- Versioned REST routes under /api
│   │   ├── sockets/     <- Authenticated Socket.IO chat & anonymous room handlers
│   │   ├── utils/       <- JWT, crypto room codes, sanitization, logger
│   │   ├── scripts/     <- Seed script (npm run seed)
│   │   ├── app.ts
│   │   └── server.ts
│   ├── .env.example
│   └── package.json
└── render.yaml
```

> **Note on directory casing:** The repository folders are `Client` and `Server` (capitalized). Use exact casing when configuring Root Directory in Vercel (`Client`) and Render (`Server`).

---

## Local Development

### 1. Backend (`Server/`)

```bash
cd Server
cp .env.example .env
# Edit Server/.env with your local or Atlas MONGO_URI and a random JWT_SECRET
npm install
npm run dev
```

Runs at `http://localhost:5000` (Health check: `http://localhost:5000/api/health`).

### 2. Frontend (`Client/`)

```bash
cd Client
cp .env.example .env
# Defaults VITE_API_URL=http://localhost:5000 in development
npm install
npm run dev
```

Runs at `http://localhost:5173`.

---

## Production Deployment

### Backend on Render

- **Root Directory**: `Server`
- **Build Command**: `npm ci && npm run build`
- **Start Command**: `npm start`
- **Health Check Path**: `/api/health`
- **Required Environment Variables**:
  - `NODE_ENV=production`
  - `MONGO_URI=<your MongoDB Atlas SRV connection string>`
  - `JWT_SECRET=<random 32+ character secret>`
  - `JWT_EXPIRES_IN=7d`
  - `CLIENT_URL=https://your-frontend.vercel.app`
  - Optional: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (recommended for persistent uploaded avatars/stories/chat photos)

### Frontend on Vercel

- **Root Directory**: `Client`
- **Framework Preset**: `Vite`
- **Build Command**: `npm run build`
- **Output Directory**: `dist`
- **Required Environment Variables**:
  - `VITE_API_URL=https://your-backend.onrender.com`
  - `VITE_SOCKET_URL=https://your-backend.onrender.com`
