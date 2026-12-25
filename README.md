# NyayaAI 7.0

NyayaAI is an Indian legal AI workspace for law students, advocates and practising lawyers.

## Files

| File | Purpose | Goes to |
|---|---|---|
| `index.html` | All screens | GitHub |
| `styles.css` | Navy and white theme, mobile first, print layout | GitHub |
| `data.js` | Templates, Act list, hierarchy, courts, policies | GitHub |
| `app.js` | App logic | GitHub |
| `worker.js` | Cloudflare Worker 10.0 | Cloudflare |
| `README.md` | This guide | GitHub |

No build step and no third-party libraries.

## State of the repository before this update

- Branch `nyayaai-upgrade` held only `index.html` and a one-line `README.md`.
- The Worker V9.0 source was not in the repository. `worker.js` is a new implementation of the same request format the old page used, not an edit of V9.0.
- Data loss bug: saving a research memo, draft or moot output overwrote whichever document had last been saved or opened. Reproduced and fixed. Existing saved documents carry over.
- Follow-up questions had no memory (`context` was always empty).
- No Citation Checker, Legal Review, Privacy page or court hierarchy.

## 1. Publish the website (GitHub Pages)

1. **Back up first.** On GitHub open the branch menu, type `backup-old-site` and create it from `nyayaai-upgrade`.
2. Switch back to `nyayaai-upgrade`. Choose **Add file > Upload files** and upload `index.html`, `styles.css`, `data.js`, `app.js` and `README.md` together, in the repository root.
3. Commit. If Pages is set to this branch, this publishes the site.
4. Check **Settings > Pages**: *Deploy from a branch*, `nyayaai-upgrade`, `/ (root)`.
5. Wait a few minutes, then reload `https://ravinder7018686-sudo.github.io/nyaya-ai/`.

The new site is built to work with your current V9.0 Worker (`/api/health` and `/api/ai`), so you can do this before step 2.

## 2. Deploy the Worker (Cloudflare)

1. Open your current Worker, choose **Edit code**, and save a copy of the V9.0 code somewhere safe. If it does anything `worker.js` does not, compare before replacing it.
2. Recommended: create a second Worker (for example `nyayaai-api-v10`), paste `worker.js`, deploy, add the secret and run the tests below.
3. When it passes, paste `worker.js` into `mute-glade-dd87nyayaai-api` and deploy. To undo, use **Deployments > Rollback**.

### Secrets and variables (Settings > Variables and Secrets)

| Name | Type | Needed | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` | Secret | Yes | AI features. **Check what V9.0 calls its secret.** If the name differs, add it again under this name. |
| `INDIANKANOON_API_TOKEN` | Secret | No | Judgment search and citation checking |
| `GEMINI_MODEL` | Text | No | Default `gemini-3.5-flash-lite` |
| `ALLOWED_ORIGINS` | Text | No | Default: your GitHub Pages origin and `https://hoppscotch.io` |
| `TIMEOUT_MS` | Text | No | Default `55000` |

Never put a key in any GitHub file.

### Judgment database (optional, paid)

Register at `https://api.indiankanoon.org/`. Its pricing page, checked 25 December 2026, listed Rs 0.50 per search, Rs 500 free on signup, and up to Rs 10,000 a month free for verified non-commercial use. Prices can change. Its terms require attribution: the app shows "Powered by IKanoon" as text, but for direct display they ask for their logo above results, so add the official logo before public use.

**Your Worker URL is public.** Anyone who finds it can spend your AI quota or database balance. The origin check only restricts browsers. The built-in limit (30 requests a minute per address, per Cloudflare instance) is best effort. For a real limit add a Cloudflare Rate Limiting binding named `RATE_LIMITER`.

## 3. API endpoints

All errors look like `{"success":false,"error":"message","code":"CODE"}`.

### GET /api/health

```json
{"success":true,"status":"online","version":"10.0","model":"gemini-3.5-flash-lite",
 "features":{"ai":true,"context":true,"judgmentSearch":false}}
```

`ai: true` only means a key is present. Test `/api/ai` to confirm it works.

### POST /api/ai

Used by Assistant, Research, Drafting, Review, Moot Court and the editor tools.

```json
{"task":"Legal Assistant","language":"Hindi","prompt":"Explain Article 21 of the Indian Constitution in simple Hindi.","context":""}
```

Response:

```json
{"success":true,"answer":"...","model":"gemini-3.5-flash-lite","truncated":false,"verified":false}
```

`prompt` is required. `language` is `English`, `Hindi` or `Hinglish`.

### POST /api/judgments/search

```json
{"title":"Kesavananda Bharati","court":"sc","page":0}
```

Optional fields: `keywords`, `party`, `citation`, `caseNumber`, `date`, `dateFrom`, `dateTo` (dates `YYYY-MM-DD`). At least one of keywords, title, party, citation, caseNumber or date is needed. Court codes are listed in `worker.js` under `COURTS`.

Response: `status`, `source`, `searched`, `found`, `results[]` (`title`, `court`, `date`, `citation`, `snippet`, `url`, `status`).

- `FOUND IN DATABASE`: the record title contains every word of the title or party you entered.
- `POSSIBLE MATCH — REQUIRES REVIEW`: anything less certain.
- `NOT FOUND IN INDEXED DATABASE`: the search ran and returned nothing. It does not prove the judgment does not exist.

### POST /api/citation/check

```json
{"title":"Kesavananda Bharati","court":"sc","year":"1973","citation":"","caseNumber":"","date":""}
```

Needs a title, citation or case number. Returns `status` and `candidates[]`, each with a `checks` object showing what was confirmed, what did not match and what could not be checked.

Both database routes return `503 DATABASE_NOT_CONNECTED` without a token.

### Status codes

| Code | Meaning |
|---|---|
| 400 | Empty body, invalid JSON, missing or wrong field |
| 403 | Origin not allowed |
| 404 / 405 | Unknown route / wrong method |
| 413 | Too large |
| 422 | AI declined |
| 429 | Rate limit or AI quota |
| 502 | AI or database error |
| 503 | Secret not set |
| 504 | Timeout |

## 4. Hoppscotch tests

For each POST: choose **POST**, enter the full URL, open **Body**, set Content Type to **application/json**, paste the JSON, press **Send**. An "empty body" error means the Body tab was not filled.

Base URL: `https://mute-glade-dd87nyayaai-api.ravinder7018686.workers.dev` (or your test Worker).

| Test | Request | Expected |
|---|---|---|
| Health | GET `/api/health` | 200, `online` |
| AI | POST `/api/ai` with the example above | 200 with `answer` |
| Empty body | POST `/api/ai`, no body | 400 `EMPTY_BODY` |
| Invalid JSON | body `{oops` | 400 `INVALID_JSON` |
| Missing field | body `{"task":"x"}` | 400 `MISSING_FIELD` |
| Wrong method | GET `/api/ai` | 405 |
| Unknown route | GET `/api/nothing` | 404 |
| Blocked origin | add header `Origin: https://example.com` (needs a non-browser interceptor) | 403 |
| Search | POST `/api/judgments/search` with `{"keywords":"right to privacy","court":"sc"}` | 200, or 503 without a token |
| Citation | POST `/api/citation/check` with the example above | 200, or 503 without a token |

## 5. Actual test results (25 December 2026)

- **Worker: 36 of 36 passed**, run locally in Node with the AI and database services **simulated**.
- **App: 97 of 97 checks passed** in headless Chromium at 360, 390 and 1280 px wide, with a simulated AI and database behind the real `worker.js`.
- **Not tested:** your live Worker, your live site, real Gemini answers, the real Indian Kanoon API, external links, a physical Android phone, or the print dialog on Android.

## 6. Status report

**Working** (in local tests)
- Dashboard, menu, mobile and desktop layouts
- Editor: formatting, add and delete paragraph, versions, autosave, Print / PDF
- My Documents: open, rename, delete, search, backup and restore
- 29 templates, hierarchy, policies, privacy controls
- Adding your own Act text and searching its sections

**Working once your Worker answers** (tested with a simulated AI)
- Assistant with follow-ups and three languages, Research, Drafting, Rewrite / Improve / Translate, Legal Review, Moot Court and practice mode

**Requires external API**
- Judgment search results and citation confirmation (Indian Kanoon token). Its filter syntax follows the published documentation but has **not been tried against the live service**, so test a few known cases.

**Partially working**
- Bare Acts: 32 Acts listed, not a complete catalogue. Direct official links for 5; the rest go to India Code. Section reading needs you to add the text. Automatic section splitting can be wrong.
- State coverage: only a few Acts for Himachal Pradesh, Punjab, Haryana and Delhi.
- Manipur, Telangana and Tripura High Courts have no database filter.
- Research searches judgments only when you enter keywords, and never searches Acts.
- "Improve" or "Translate" on a whole document can lose bold and alignment. The earlier version is saved.

**Not implemented**
- Judgment PDF download inside the app (open the source page)
- Built-in Bare Act text, amendment tracking and verified current status
- State rules, and Acts of other States
- Own judgment index or scraping of court websites (court sites often use CAPTCHAs)
- Login and sync between devices

**Requires manual configuration**
- GitHub upload, Worker deployment, `GEMINI_API_KEY`, optional token and rate limit

## Before real use

- Have an advocate check every template and the hierarchy text. They are starting formats, not certified court forms.
- On Gemini's free tier, Google may use what you submit to improve its products and human reviewers may read it. Do not enter client-confidential information.
