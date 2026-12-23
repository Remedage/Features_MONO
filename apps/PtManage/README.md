# PtManage

PtManage is a React and TypeScript patient-management base application.

## Development

For the complete monorepo, run `node scripts/dev.mjs` from the repository root.
It finds open loopback ports, connects this frontend to its API, and prints the
selected URLs. To run only the frontend, Vite chooses an available port:

```bash
npm ci
npm run dev
```

Patient treatment summaries can be printed or saved as PDF through the browser,
or downloaded as a Word `.docx` file. The Word file is generated in the browser
from the authenticated summary response; the export does not add document
storage to the API.

Users sign in through the project portal. The PtManage API enforces hospital
and service access, and the app hides editing controls for read-only `admin`
accounts. Reusable hospital documentation flows come from MedDocs; each saved
patient document belongs to that patient's PtManage record.

## Verification

```bash
npm run typecheck
npm run lint
npm run build
```
