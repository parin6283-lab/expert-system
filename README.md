# Santa Akter — WhatsApp QR Multi-Session Starter

Mobile-first dashboard for linking and managing **your own** WhatsApp Web sessions through the unofficial Baileys library.

## Included
- Mobile browser dashboard (Android Chrome supported).
- QR code display for each new session.
- Multiple independent session folders.
- Connected / QR-needed / disconnected status.
- Per-session logout and local credential deletion.
- Admin-key protected API and no-cache QR responses.
- Render Blueprint with a persistent disk mount.

## Requirements
- Node.js 20+
- A server reachable over HTTPS for production use.
- `ADMIN_SECRET_KEY` with at least 24 characters.

## Run locally
```bash
npm install
cp .env.example .env
# Set ADMIN_SECRET_KEY in .env
npm start
```
Open `http://localhost:3000`.

The app currently reads environment variables directly; for local use export them in your shell or use your preferred environment loader. Do not commit `.env`.

## Render
1. Push this folder to a GitHub repository.
2. Create a Render Blueprint from `render.yaml`.
3. Confirm the generated `ADMIN_SECRET_KEY` is available in the service environment.
4. Deploy and open the service URL.
5. Enter the Admin Key in the dashboard.

The included Blueprint uses a paid Starter web service and a persistent disk. A free ephemeral instance can lose WhatsApp credentials on restart/redeploy; do not use it for durable sessions.

## Important limitations
- Baileys is an unofficial, reverse-engineered WhatsApp Web client, not the official WhatsApp Business Platform API. WhatsApp protocol changes can break it and account restrictions are possible.
- The owner must scan the QR and approve linking in the official WhatsApp app. This does not bypass login, verification, or security approval.
- This manages WhatsApp Web sessions only; it does not remotely control the linked phone's operating system.
- Keep the dashboard private. Anyone with the Admin Key can view QR codes and log out sessions.
- Session credentials are stored under `AUTH_BASE_DIR`; protect the server and persistent disk. Never publish or share `auth_sessions`.
- This starter does not send messages, read chat history, place calls, or provide a native Android APK. It is a mobile browser web app.
- Test with a secondary account you own before relying on it.

## API
All `/api/*` routes require `x-admin-key: <ADMIN_SECRET_KEY>`.

- `GET /health`
- `GET /api/sessions`
- `POST /api/sessions` JSON: `{ "name": "Personal" }`
- `GET /api/sessions/:id/qr`
- `POST /api/sessions/:id/logout`
