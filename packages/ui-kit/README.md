# Remedage UI Kit

Shared visual tokens and React primitives for the MedDocs, PtManage, Scheduler,
and platform portal frontends. The palette, radius values, and component styles
are based on MedDocs so the applications share one consistent foundation.

## Tokens

Import `src/theme.css` from each frontend's global stylesheet (all four apps
already do). Tailwind-based apps should keep their `@theme inline` mappings in
their own global stylesheet; apps without Tailwind can use the CSS variables
directly.

Never hardcode palette hexes in app stylesheets — use the tokens
(`var(--primary)`, `bg-primary`, `text-muted-foreground`, etc.).

## Components

`src/components/` holds dependency-light React primitives (React only, plus the
local `cn` util — no `@base-ui`, `cva`, or `cn` package required):

- `button` — `Button` with `variant` (default, outline, secondary, ghost,
  destructive, link) and `size` options
- `card` — `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardAction`,
  `CardContent`, `CardFooter`
- `table` — `Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableHead`,
  `TableRow`, `TableCell`, `TableCaption`
- `aspect-ratio` — `AspectRatio`
- `alert-toast` — `AlertProvider` and `useAlert` for brief top dropdown
  success / error / info feedback shared by every frontend

`src/lib/cn.ts` exports the `cn` class-name joiner used by the components.

There is no npm workspace linking — import through a relative path from the
app, e.g. `import { Button } from "../../../packages/ui-kit/src/components/button"`,
or add a `@remedage/ui-kit` alias in the app's `vite.config.ts` and
`tsconfig` paths if a project prefers it.

Keep feature-specific layouts and interactions in their apps. Add a component
here only when at least two apps can use the same accessible behavior and API.
