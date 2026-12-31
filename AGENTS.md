# Inboxes

Multi-tenant mail client on top of Resend. `backend/` is Go, `frontend/` is Next.js; see `README.md` and `docs/`.

## Interface

- Ink `#dc1f3a` on `#0a0a0a`, or on paper `#f3f0ea` in the light theme. Flat plates: no radii, shadows, gradients or second brand colour.
- Faces: Anton for the poster, OpenMono Cond for titles, OpenMono for the rest. Message bodies and the editor use the system sans, on a white sheet when reading.
- The signature piece is the postmark with today's date (`components/postmark.tsx`): sign-in, empty folders, 404 and errors.
- One stamp per region: Compose in the sidebar, the main button in a form. What is in use carries the 3 px ink edge, never a second stamp. Deleting is never stamped.
- `app/blood.css` is the shared house theme and is not edited here. Product rules live in `app/inboxes.css`, colours in `tailwind.config.ts` as tokens; raw Tailwind colours are not used.

## Checks

- Backend: `go vet -tags integration ./...`, `go test ./... -race`, and `go test -tags integration ./internal/integration/...` with `TEST_DATABASE_URL` and `TEST_REDIS_URL` pointing at a throwaway database.
- Frontend: `npm test` and `npm run build`, which also checks types. CI runs all of them on every pull request.
- `frontend/e2e` needs a running backend and is not part of CI.
- Images come from `backend/Dockerfile` and `frontend/Dockerfile` through `docker-compose.yml`. Pushing to `master` does not deploy.
- A route, event or environment variable that changes is updated in `docs/` in the same pull request.
