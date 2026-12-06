# CCSCR Backend

Serverless-ready Node/Express backend for **Carmichael Collegiate (CCSCR)**.
Uses MongoDB (Mongoose) when configured, with a graceful in-memory fallback so
the app still runs locally without any external services.

## Stack

Node 24 · Express · Mongoose · jsonwebtoken · bcryptjs · multer (memory storage)
· Cloudinary · CORS · dotenv · Google tokeninfo · Google Gemini.

## Local run

```bash
cd ccscr-backend
npm install
cp .env.example .env   # then fill in the values you need
npm run dev            # or: npm start
```

The server listens on `PORT` (default `3000`). Health check:

```bash
curl http://localhost:3000/api/health
# { "ok": true, "service": "ccscr-backend", "time": "..." }
```

If `MONGODB_URI` is empty, data is kept in memory for the lifetime of the
process. If Cloudinary is not configured, uploaded files are stored as stubs
with an empty `url` instead of failing the request.

## Environment variables

All configuration comes from `process.env` — no secrets are hardcoded. See
`.env.example` for an empty template.

| Variable | Purpose |
| --- | --- |
| `PORT` | Local port (default `3000`). |
| `MONGODB_URI` | MongoDB connection string. Empty = in-memory fallback. |
| `JWT_SECRET` | Secret used to sign JWTs. Strongly required in production. |
| `ADMIN_EMAILS` | Comma-separated emails that receive the `admin` role. |
| `CLOUDINARY_URL` | Cloudinary connection URL (alternative to the three below). |
| `CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Individual Cloudinary credentials. |
| `GEMINI_API_KEY` | Google Gemini API key. |
| `GEMINI_MODEL` | Primary model (default `gemini-3-flash-preview`). |
| `GOOGLE_CLIENT_ID` | Expected `aud` for Google ID token verification. |
| `CORS_ORIGIN` | Comma-separated allowed origins. Empty = allow all. |

## API contract

All endpoints are under `/api`.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/health` | no | Service health. |
| POST | `/auth/register` | no | `{name,email,password}` → `{token,user}`. |
| POST | `/auth/login` | no | `{email,password}` → `{token,user}`. |
| POST | `/auth/google` | no | `{idToken}` → `{token,user}`. |
| GET | `/auth/me` | Bearer | → `{user}`. |
| GET | `/users` | Bearer | → `{users,count}`. |
| GET | `/posts` | Bearer | → `{posts}` (newest first, max 100). |
| POST | `/posts` | Bearer | multipart `text`,`file` → `{post}`. |
| POST | `/posts/:id/like` | Bearer | toggle like → `{post}`. |
| POST | `/posts/:id/reply` | Bearer | `{text}` → `{post}`. |
| POST | `/posts/:id/forward` | Bearer | `{text?,toUserId?}` → `{post}`. |
| DELETE | `/posts/:id` | Bearer | author/admin only → `{ok}`. |
| GET | `/messages?with=userId` | Bearer | → `{messages}`. |
| POST | `/messages` | Bearer | multipart `to`,`text`,`file` → `{message}`. |
| POST | `/ai/chat` | Bearer | `{message,history?}` → `{reply,route?}`. |

Send the JWT as `Authorization: Bearer <token>`. Errors always use
`{ "error": "message" }`.

User shape: `{id,name,email,avatar,role}`.
Post/message shape: `{id,author:{id,name,email,avatar},text,attachments,likes,likeCount,replies,forwards,createdAt}`;
messages additionally include `to`.

## Deploy to Vercel

1. Push this directory to a Git provider (or use `vercel` CLI).
2. Import the project in Vercel — it is detected as a Node project.
   `vercel.json` builds `api/index.js` with `@vercel/node` and rewrites
   `/api/(.*)` to that function (plus `/health` → `/api/health`).
3. Add the environment variables above in **Project Settings → Environment
   Variables** (at minimum `MONGODB_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, and
   your Cloudinary + Google settings).
4. Deploy. The Mongo connection promise is cached on the module scope, so warm
   invocations reuse the same connection.

## Notes

- Gemini navigation replies return strict JSON with a `route` drawn from
  `#/dashboard`, `#/notices`, `#/messages`, `#/people`, `#/profile`,
  `#/settings`, `#/`; plain answers return `{reply}` only.
- Uploaded non-image files use `resource_type: 'auto'` on Cloudinary.


<!-- redeploy 1796580738 -->
