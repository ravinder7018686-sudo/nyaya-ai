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

## Changes in this update (26 December 2026)

- Back button on every screen except Home.
- Legal Research: prepared in 3 parts (law, case law and arguments, strategy), with a list of cases to verify.
- Legal Review replaced by **Full Case Analysis** in 4 parts. A failed part can be retried without redoing the rest.
- Legal Templates: 63 formats, including daily court applications and cheque-bounce papers.
- Drafting: fields that match the document type, a choice of format and language, affidavit and index options, and **Fill blanks** in the editor.
- Judgment Search and Indian Legal System removed.
- Citation Checker: one search box; judgment PDFs and text files open inside the app, with AI summary, save and print.
- Bare Acts: only the Constitution, BNS, BNSS, BSA, CPC 1908, Consumer Protection Act 2019, Advocates Act 1961, Contract Act 1872 and Negotiable Instruments Act 1881. Act PDFs can be added for section search.

The PDF reader (pdf.js 5.4.530) is downloaded from jsDelivr when first used.

## 1. Publish the website (GitHub Pages)

1. **Back up first.** On GitHub open the branch menu, type `backup-old-site` and create it from `nyayaai-upgrade`.
2. Switch back to `nyayaai-upgrade`. Choose **Add file > Upload files** and upload `index.html`, `styles.css`, `data.js`, `app.js` and `README.md` together, in the repository root. Keep the names exactly as they are, in small letters.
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

Used by Assistant, Research, Case Analysis, Drafting, Moot Court, case summaries and the editor tools. Research makes 3 calls and Case Analysis 4.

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

The database routes return `503 DATABASE_NOT_CONNECTED` without a token.

### POST /api/case

```json
{"id":12345}
```

`id` comes from a search result. Returns `text`, `truncated` and `source`. Needs the token. `/api/judgments/search` is now used only by Legal Research, when a database is connected.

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
| Case text | POST `/api/case` with an `id` from a search result | 200, or 503 without a token |

## 5. Actual test results (26 December 2026)

- **Worker: 40 of 40 passed**, run locally with the AI and database services **simulated**.
- **App: 110 of 110 checks passed** in headless Chromium at phone and desktop widths, also with simulated services. PDF reading was tested with small sample files and a local copy of pdf.js.
- **Not tested:** your live Worker or site, real Gemini answers and their quality, the real Indian Kanoon API, loading pdf.js from jsDelivr, large real judgment PDFs, or a physical Android phone.

## 6. Limits

- **Finding a case by name inside the app needs the Indian Kanoon token and the new Worker.** Without them, download the judgment PDF and open it in Citation Checker.
- Scanned (image) PDFs cannot be read.
- AI research and analysis are unverified. Check every case before citing it.
- Bare Act text is not built in; add the official PDF. Automatic section splitting can be wrong.
- Saved documents stay on one device. Large judgments can fill browser storage.
- Have an advocate check every template before filing.
- On Gemini's free tier, Google may use what you submit and human reviewers may read it. Do not enter client-confidential information.
