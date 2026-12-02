# Sentinix Finance: one-folder deployment (Hostinger)

```
sentinixfinancehostinger/
├── server.js          ← entry file (starts backend/src/server.js)
├── package.json       ← build + start scripts
├── .env.example       ← copy into Hostinger "Environment variables"
├── backend/           ← Express API under /api (also serves the website)
│   ├── src/  docs/
│   └── package.json
└── frontend/          ← React (Vite) app, built into frontend/dist
    ├── src/
    ├── .env.production  ← VITE_API_URL= (empty = same domain)
    └── package.json
```

One domain serves everything:
- https://yourdomain.com/      → app
- https://yourdomain.com/api   → API

Hostinger (Websites → Add Website → Node.js web app):
- Framework: Express / Other, Node 20 or 22
- Build command: `npm run build`
- Start command: `npm start`   Entry file: `server.js`
- Environment variables: every line of .env.example, filled in

Local test: fill backend/.env, then `npm run build` and `npm start` → http://localhost:4000
