# NyayaAI 7.0

NyayaAI is an Indian legal AI workspace for law students, advocates and practising lawyers.

## Files

| File | Purpose | Goes to |
|---|---|---|
| `index.html` | All screens | GitHub |
| `styles.css` | Navy and white theme, mobile first, print layout | GitHub |
| `data.js` | Templates, Act list, official sources, courts, policies | GitHub |
| `app.js` | App logic | GitHub |
| `worker.js` | Cloudflare Worker 11.0 | Cloudflare |
| `README.md` | This guide | GitHub |

No build step and no third-party libraries.

## Changes in this update (26 December 2026, second round)

- **Drafting:** three passes (draft, settling as a Senior Advocate, separate review notes).
- **Research:** 4 parts (law, case law, arguments and Bench questions, strategy), plus a list of official sources. **Case Analysis:** 5 parts.
- **Citation Checker:** always gives an answer. Without a database or web search it is labelled "AI answer from memory, not verified". The judgment upload and paste boxes are removed.
- **Bare Acts:** nine Acts, one official link each. The Act reader is removed.
- **Templates:** 142 formats grouped by court or subject. The search box and the daily court applications are removed.
- **Privacy and safety:** phone, email, Aadhaar, PAN, account and passport numbers are hidden before text is sent; content security policy; "Delete all NyayaAI data"; rewritten policies, contact and about pages.
- **Speed and reliability:** loading placeholders, delayed document search, "Show more", last-backup date, retry and model fallback, request IDs and logs without content.

No third-party scripts are loaded.

## 1. Publish the website (GitHub Pages)

1. **Back up first.** On GitHub open the branch menu, type `backup-old-site` and create it from `nyayaai-upgrade`.
2. Switch back to `nyayaai-upgrade`. Choose **Add file > Upload files** and upload `index.html`, `styles.css`, `data.js`, `app.js` and `README.md` together, in the repository root. Keep the names exactly as they are, in small letters.
3. Commit. If Pages is set to this branch, this publishes the site.
4. Check **Settings > Pages**: *Deploy from a branch*, `nyayaai-upgrade`, `/ (root)`.
5. Wait a few minutes, then reload `https://ravinder7018686-sudo.github.io/nyaya-ai/`.

The site still works with the earlier Worker, so you can do this before step 2. Drafting, research and analysis are better with Worker 11.0.

## 2. Deploy the Worker (Cloudflare)

1. Open `mute-glade-dd87nyayaai-api`, choose **Edit code**, and keep a copy of the present code.
2. Replace it with all of `worker.js` and press **Deploy**. To undo, use **Deployments > Rollback**.
3. Open `/api/health`: it should show `"version":"11.0"`.

### Secrets and variables (Settings > Variables and Secrets)

| Name | Type | Needed | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` | Secret | Yes | AI features |
| `GEMINI_MODEL_PRO` | Text | No, recommended | Stronger model for drafting, research, analysis and citations, for example `gemini-3.8-flash`. If it fails or is out of quota, the default model answers. |
| `ENABLE_WEB_SEARCH` | Text | No | `true` turns on live Google Search. **Costs money**, see below. |
| `INDIANKANOON_API_TOKEN` | Secret | No | Case database search |
| `GEMINI_MODEL` | Text | No | Default `gemini-3.5-flash-lite` |
| `ALLOWED_ORIGINS` | Text | No | Default: your GitHub Pages origin and `https://hoppscotch.io` |
| `TIMEOUT_MS` | Text | No | Default `90000` |

Never put a key in any GitHub file.

### Live web search (optional, paid)

On Google's pricing page, checked 26 December 2026, Search grounding for Gemini 3 models needs a billing account: 5,000 searches a month were free across Gemini 3 models, then USD 14 per 1,000. One request can run more than one search. Model token charges apply on a paid account. Prices can change. **Your Worker URL is public, so set a budget alert and a quota cap before turning this on.** Google's terms require the search suggestions to be shown with results; the app shows them and does not save the live results.

### Judgment database (optional, paid)

Register at `https://api.indiankanoon.org/`. Its pricing page, checked 25 December 2026, listed Rs 0.50 per search, Rs 500 free on signup, and up to Rs 10,000 a month free for verified non-commercial use. Prices can change. Its terms require attribution: the app shows "Powered by IKanoon" as text, but for direct display they ask for their logo above results, so add the official logo before public use.

**Your Worker URL is public.** Anyone who finds it can spend your AI quota or database balance. The origin check only restricts browsers. The built-in limit (30 requests a minute per address, per Cloudflare instance) is best effort. For a real limit add a Cloudflare Rate Limiting binding named `RATE_LIMITER`.

## 3. API endpoints

All errors look like `{"success":false,"error":"message","code":"CODE"}`.

### GET /api/health

```json
{"success":true,"status":"online","version":"11.0","model":"gemini-3.5-flash-lite",
 "features":{"ai":true,"context":true,"judgmentSearch":false,"webSearch":false,"proModel":null},"requestId":"1a2b3c4d"}
```

`ai: true` only means a key is present. Test `/api/ai` to confirm it works.

### POST /api/ai

Used by every AI feature. Research makes 4 calls (5 with web search), Case Analysis 5 (6), Drafting 3.

```json
{"task":"Legal Assistant","language":"Hindi","prompt":"Explain Article 21 of the Indian Constitution in simple Hindi.","context":""}
```

Response:

```json
{"success":true,"answer":"...","model":"gemini-3.5-flash-lite","truncated":false,"verified":false}
```

`prompt` is required. `language` is `English`, `Hindi` or `Hinglish`. Optional: `"quality":"high"` uses `GEMINI_MODEL_PRO`; `"web":true` uses Google Search and adds `sources` and `searchHtml` to the response.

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
| 503 | Secret not set or web search not enabled |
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

- **Worker: 53 of 53 passed**, run locally with the AI and database services **simulated**.
- **App: 120 of 120 checks passed** in headless Chromium at phone and desktop widths, also with simulated services.
- **Not tested:** your live Worker or site, real Gemini answers and their quality, real web search, the real Indian Kanoon API, or a physical Android phone.

## 6. Limits

- AI research, analysis, drafts and case notes are unverified. Check every provision and case before using it. No model guarantees the quality of a senior advocate.
- The app does not hold a database of all Indian law. It links to official sources; web search and the case database work only when you connect them.
- Hiding personal details does not hide names or addresses.
- Templates are starting points; have an advocate check them against current rules.
- Saved documents stay on one device and are not encrypted.
- On Gemini's free tier, Google may use what you submit and human reviewers may read it. Do not enter client-confidential information.
