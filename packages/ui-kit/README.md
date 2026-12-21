# Remedage UI Kit

Shared visual tokens for the MedDocs, PtManage, and Scheduler frontends. The
palette and radius values are based on MedDocs so the applications can use one
consistent foundation without adding a runtime dependency.

Import `src/theme.css` from each frontend's global stylesheet. Tailwind-based
apps should keep their Tailwind `@theme` mappings in their own global stylesheet;
the Scheduler app can use the CSS variables directly.

Keep feature-specific layouts and interactions in their apps. Add a component
here only when at least two apps can use the same accessible behavior and API.
