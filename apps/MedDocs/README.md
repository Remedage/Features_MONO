# MedDocs frontend

## Development

Copy `.env.example` to `.env.local` and set `VITE_GOOGLE_CLIENT_ID` to the Google OAuth web client ID. The client ID is public configuration; never put database credentials or private keys in frontend environment variables. Configure the same client ID as `GOOGLE_CLIENT_ID` in the backend.

The Google OAuth client must allow the frontend's JavaScript origin. For local development, use `http://localhost:5173` or `http://127.0.0.1:5173`.

```bash
npm install
npm run dev
```

Set `VITE_API_BASE_URL` when the backend is hosted somewhere other than `http://localhost:8000`.

## Template privacy

Custom template definitions are saved to the signed-in user's private account. The frontend sends section/field names, field types, and table column and optional row names only. Draft content, table cell values, and image uploads are not persisted. Google ID tokens are held in memory and must be renewed after a page refresh or token expiry.

The template library lets users **Customize** system templates into reusable structures. The **My templates** page lists saved private templates and opens document entry with the selected structure applied. The entry form shows all sections together on one page. Text, number, date, and time fields can be added to a template. Table rows can be added during customization or document entry, with optional row names. Image fields open the device's file picker; selected images remain session-only. Private templates can also be selected from the entry form after signing in.

The **Workflows** area lets signed-in users combine ordered system and private templates into reusable, owner-scoped workflows. **My workflows** lists saved workflows and opens the combined entry form; **Create workflow** builds a new one. A workflow stores only its name, description, order, and template references. **Use workflow** presents all selected template sections as one continuous entry form; entered values and selected images are not stored.

Clinical documents are not yet stored by the backend. Entry values and selected images remain in the current browser session and are cleared when leaving the page. Use synthetic data only; do not enter real patient information until secure storage and access controls are available.
