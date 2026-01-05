# ChemLab Website (Static)

This is a simple static frontend scaffold for a ChemLab site with 5 labs and a Store.

Features:
- Pages: `index.html`, `lab1.html`..`lab5.html`, `store.html`
- Styling in `styles.css` with a high-end, tech-inspired dark theme and glassmorphism
- Simple front-end editing: click "Edit" to edit page content inline, then "Export HTML" to download the modified page.
- Search: use the search box in the hero to filter labs and store items
- Store: client-side cart with add/remove/quantity and a floating cart panel (now synced to backend)
- Backend: simple Express server at `backend/server.js` and a Python Flask server at `backend_py/server.py`. Both provide the same endpoints (`/api/items`, `/api/cart`, `/api/save-page`). The Python server can be run locally without Node.
- Modal details: clicking a lab opens a quick modal overlay
- Responsive nav: mobile toggle for smaller screens
- Assets: `logo.svg`, `favicon.svg` and decorative SVGs in the hero for a modern look

How to use:

```bash
cd /Users/macos/Desktop/coding/chemlab-website
# open index.html in a browser (double-click or use a static server)
open index.html
# or run a simple static server (Python 3)
python3 -m http.server 8000
# then visit http://localhost:8000 in your browser
```

Backend (Node/Express)

I added a simple backend scaffold at `backend/server.js`. It provides:
- `GET /api/items` - items list
- `GET /api/cart` - current server-side cart
- `POST /api/cart/add` - add item (body: {id,name,price,qty})
- `POST /api/cart/clear` - clear server-side cart
- `POST /api/save-page` - save posted HTML to the server

To run the backend (Node) follow previous instructions, or run the Python Flask backend (recommended here):

```bash
# Python Flask backend (already implemented)
cd /Users/macos/Desktop/coding/chemlab-website/backend_py
python3 -m pip install -r requirements.txt
python3 server.py
# open http://localhost:5000
```

Docker (local compose)

Copy `.env.example` to `.env` and fill the secrets (e.g. `SECRET_KEY`, `STRIPE_SECRET` if you want payments):

```bash
cp .env.example .env
# edit .env, then run
cd /Users/macos/Desktop/coding/chemlab-website
docker compose up --build
# frontend available at http://localhost:8080 (proxies /api to backend)
```

Stripe & Payments

- Set `STRIPE_SECRET` in `.env` for API calls. You can use Stripe test keys for development. The backend exposes `/api/create-checkout-session` to create a Checkout session and `/api/webhook` to receive events (configure your Stripe webhook to call `/api/webhook` and set `STRIPE_WEBHOOK_SECRET`).

Authentication

- Signup: `POST /api/signup` with `{email,password}`
- Login: `POST /api/login` with `{email,password}` returns JWT token (bearer). Use the token in `Authorization: Bearer <token>` for protected endpoints.

GitHub Actions

- On push to `main`, CI builds backend and frontend Docker images and pushes to GitHub Container Registry.

- Automated Deploy to Render (optional): You can have GitHub Actions deploy your app to Render automatically. Steps:
  1. Create two Render services (backend and frontend) using Docker (use `backend_py/Dockerfile` and `Dockerfile.frontend`). Optionally add a managed Postgres database.
  2. In your GitHub repository **Settings → Secrets → Actions**, add the following secrets:
     - `RENDER_API_KEY` — Render API key (used by the CI deploy action)
     - `RENDER_SERVICE_ID_BACKEND` — Render service id for the backend service
     - `RENDER_SERVICE_ID_FRONTEND` — Render service id for the frontend service
     - `RENDER_BACKEND_URL` — the public backend URL (e.g. `https://your-backend.onrender.com`) used by post-deploy smoke tests
     - `SECRET_KEY`, `DATABASE_URL`, `STRIPE_SECRET`, `STRIPE_WEBHOOK_SECRET`, `SUCCESS_URL`, `CANCEL_URL` — production env vars for your app
  3. Push to `main` and the CI will build images and trigger deploys to Render. If `RENDER_BACKEND_URL` is set the CI will run a smoke test that checks `/api/health` and `/api/items` to validate the deployment.

If you'd like, I can create the Render services for you if you provide your `RENDER_API_KEY` and allow me to manage service setup; otherwise I can prepare the manifest and PR and you can complete the final step in your Render dashboard.

If you do not have Node installed, install it first (Homebrew example):

```bash
brew install node
```

If you prefer a Python backend instead, I can convert the Express server to Flask/Starlette.

---

Publish frontend to GitHub Pages (static public URL)

A quick way to get a permanent, shareable URL for the frontend (static site only) is to use GitHub Pages. I added a workflow `.github/workflows/gh-pages.yml` which publishes the repository root to the `gh-pages` branch on every push to `main`.

- After pushing these changes, GitHub Actions will run and publish the site to:

  https://<github-username>.github.io/<repo-name>/

- The pharmacy page will then be available at:

  https://<github-username>.github.io/<repo-name>/pharmacy.html

Notes:
- This publishes the static frontend only (no server-side API). For full backend integration (store checkout, server-side cart), deploy the backend (Render or another host) and set `RENDER_BACKEND_URL` or update the frontend to call the public backend URL.
- If you want, I can also configure a custom domain for Pages or handle deploying the backend and wiring the frontend to it.

