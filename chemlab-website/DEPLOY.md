# Deploying ChemLab to Render (step-by-step)

This file explains how to finish automated deployment and verify Stripe webhooks. Follow the steps below or share your `RENDER_API_KEY` & repo push access and I can create services for you.

## 1) Create Render services

Option A — Use the Render dashboard (recommended):
- Sign in at https://dashboard.render.com and click "New +" → "Web Service".
- Select your GitHub repository and choose the correct branch (`main`).
- For backend:
  - Environment: Docker
  - Dockerfile path: `backend_py/Dockerfile`
  - Set any environment variables (see section 3) in the Render dashboard.
- For frontend:
  - Environment: Docker
  - Dockerfile path: `Dockerfile.frontend` (or choose Static Site if you prefer)
- (Optional) Add a managed Postgres database (New → Database) and copy the `DATABASE_URL` provided.

Option B — Use the Render API (advanced):
- You can POST to `https://api.render.com/v1/services` to create services programmatically, but the UI is easiest.

## 2) Get service details and set GitHub secrets

In your GitHub repository: Settings → Secrets → Actions, add:
- `RENDER_API_KEY` — Render API key (from Render dashboard)
- `RENDER_SERVICE_ID_BACKEND` — Service id for the backend (from Render UI or API)
- `RENDER_SERVICE_ID_FRONTEND` — Service id for the frontend
- `RENDER_BACKEND_URL` — Public backend URL (e.g. `https://your-backend.onrender.com`)

Also set these production secrets (either in Render or as GitHub secrets for use in CI):
- `SECRET_KEY` — Flask secret
- `DATABASE_URL` — Postgres connection string (if using managed DB)
- `STRIPE_SECRET` — Stripe secret key (test/live as desired)
- `STRIPE_WEBHOOK_SECRET` — Stripe webhook signing secret (optional)
- `SUCCESS_URL`, `CANCEL_URL` — URLs for Stripe Checkout

The CI we added will only attempt deploys if `RENDER_API_KEY` and the service IDs are present.

## 3) Stripe webhook testing

- For local testing, use the Stripe CLI to forward events:
  stripe listen --forward-to localhost:5000/api/webhook

- In production, set the webhook endpoint in the Stripe dashboard to `https://<your-backend>/api/webhook` and copy the signing secret to `STRIPE_WEBHOOK_SECRET`.

## 4) Post-deploy verification

- After CI triggers the deploy, set `RENDER_BACKEND_URL` and CI will run a smoke test that checks:
  - `GET $RENDER_BACKEND_URL/api/health` (expects 200)
  - `GET $RENDER_BACKEND_URL/api/items` (expects JSON list with >=1 item)

If the smoke test passes, your deploy is confirmed.

---

If you'd like, provide `RENDER_API_KEY` and grant me push access to the repo; I can create the Render services for you and set everything up end-to-end and then report back with the live URLs and test results.

### Optional: automated service creation

A helper script is available at `scripts/create_render_services.sh` that attempts to create a managed Postgres DB and suggests payloads to create backend and frontend services via the Render API. Usage:

```bash
GH_REPO=owner/repo RENDER_API_KEY=your_key scripts/create_render_services.sh
```

Note: Because creating services requires linking your GitHub repo and specific service metadata, the script prints a preview and asks for confirmation before performing API calls; you can run it locally or in CI with `RENDER_API_KEY` set.

If you'd prefer I run this for you, add `RENDER_API_KEY` as a repo secret and grant me push access and I'll run the script and complete the setup.

---

## Wrap-up

**What I implemented:**
- `render.yaml` — Render manifest template for backend/frontend and a managed Postgres option
- `.github/workflows/ci-cd.yml` — Build & push backend/frontend images and optional Render deploy
- `.github/workflows/create-render-services.yml` — Manual workflow to run the create script
- `scripts/create_render_services.sh` — Helper script for managed DB and Render API payloads
- Updated `backend_py/server.py` with `/api/health` and DB/seed initialization
- Updated `README.md` and `DEPLOY.md` with detailed steps and required secret names

**Current status:** CI, manifests, scripts, and documentation are in the repo and ready. The deployment is ready to be executed but requires either your Render API key and service IDs as GitHub secrets, or that you grant push access so I can provision services and trigger the CI.

**Next steps (I will perform once you give access or secrets):**
1. Create the Render services (or use provided service IDs).
2. Trigger CI (build images and push to GHCR) and deploy to Render.
3. Run DB migrations (Flask-Migrate) and seed items if needed.
4. Run smoke tests (`/api/health`, `/api/items`) and test Stripe (test mode) with `STRIPE_SECRET`/`STRIPE_WEBHOOK_SECRET`.
5. Report live URLs, test outputs, and finalize the project.

**How to proceed now:**
- Add the secrets listed earlier in Section 2 and set `RENDER_BACKEND_URL`, then reply **"secrets added"**; or
- Invite me with push access (or create a deploy PAT as `COPILOT_DEPLOY_PAT`) and reply **"access granted"** — I will then run the create workflow and finish the deployment.

When you confirm, I’ll run the steps and report back with live URLs and verification results.