# Remedage project portal

The portal is a standalone React + TypeScript + Vite frontend. Its dependencies
and lockfile belong to this directory; it does not import UI components or
frontend packages from MedDocs, PtManage, or Scheduler. Shared design tokens can
be adopted later without coupling portal releases to another app's package tree.

## Structure

- `src/api/` contains the browser-to-platform API client and CSRF handling.
- `src/components/` contains the portal shell and small shared UI pieces.
- `src/features/auth/` contains portal sign-in UI.
- `src/features/dashboard/` contains hospital switching and service navigation.
- `src/features/admin/` contains hospital service setup, invitation, and service-role screens.
- `src/types/` contains platform API types.
- `src/styles/` contains portal-only styles and tokens.

## Commands

From this directory, run `npm ci`, `npm run dev`, `npm run lint`, or
`npm run build`. The repository launcher starts Vite with a dynamic loopback port
and sets `VITE_PLATFORM_API_URL` to the matching platform API. For production,
build to `dist/`; the platform API serves that build from `/`.

When Vite is running, the sign-in screen includes a local development session
button. It only works when the Platform API has `PLATFORM_ENV=development` and
`PLATFORM_DEV_AUTH_BYPASS=true`; the API also requires the request to come from
loopback. Production builds do not show the button.

The portal's hospital service setup asks for a hospital name, generates its URL
slug from that name, and lets the superadmin select which services are available
for staff role assignment. Staff role options are limited to the services
enabled for the selected hospital.
