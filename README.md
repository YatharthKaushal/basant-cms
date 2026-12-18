# Basant CMS

Content management for the Basant Autotech LLP website. This is the first phase: a small service with one button that
triggers a rebuild of the website through a synq deploy webhook, plus the read endpoint the website build will call.

## Run

```bash
cp .env.example .env   # fill in the values
npm start              # http://localhost:3000
npm test
```

## Endpoints

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `GET /` | HTTP Basic (`ADMIN_USER`, `ADMIN_PASSWORD`) | The page with the **Trigger website build** button |
| `POST /api/v1/deploy` | HTTP Basic | Calls the synq deploy webhook (10 s timeout, 60 s cooldown) |
| `GET /api/v1/health` | none | Which settings are configured (never their values) |
| `GET /api/v1/public/snapshot` | `Authorization: Bearer <CMS_READ_TOKEN>` | Published content for the website build |

Every response uses one shape: `{ ok: true, data, meta?, requestId }` or `{ ok: false, error: { code, message, fields?, details? }, requestId }`.

## Settings

See `.env.example`. Synq answers 404 to a webhook call without its secret, so both `DEPLOY_HOOK_URL` and
`DEPLOY_HOOK_SECRET` are required. Keep real values in the hosting settings, never in the repository.
