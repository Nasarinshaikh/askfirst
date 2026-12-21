# BriefReady: Ask before you build (team AskFirst)

**CodeWarriors India 2026 | Round 2: The Build**  
Team: **AskFirst** | Solo participant & Team Leader: **Nasarin Shaikh**

Paste a client's project request. BriefReady separates what is **Confirmed** from what is **Unclear** or **Missing**, quotes the client's own words, catches **conflicts**, offers **“Which did you mean?”** clarification choices, drafts an editable brief and deliverables checklist (unresolved details say "To be confirmed"), and suggests prioritised questions to send back.

When the client responds later, use the **Reply** step to check their message against the original request—BriefReady quotes their exact words and separates what is **Answered**, **Changed**, or **Added**. Nothing updates your brief until you approve each item.

## Three improvements delivered (from Round 1 plan)
| Improvement | What the user gets | How it is enforced |
| --- | --- | --- |
| **Conflict detection** | Contradictions caught before work starts | Both `quoteA` and `quoteB` are verified against the request and shown together in the Review step with one neutral question. |
| **“Which did you mean?” options** | Neutral choices for vague wording (e.g. “modern”, “ASAP”) | Clicking choice chips adds them to the client Questions list; the item stays **Unclear** until the client chooses. |
| **Reply and scope-change check** | Checks later client messages for **Answered**, **Changed**, or **Added** points | Every quote is verified against the reply text; each change starts as **pending** and updates the brief only when approved. |

## Architecture & key technical decisions
1. **Front end (`index.html`, `style.css`, `app.js`):** Zero-framework, 6-step workflow (`Request` → `Analysis` → `Review` → `Brief` → `Questions` → `Reply`). Pasted text is rendered as plain text with safe highlights, and the brief is built client-side from confirmed items (plus approved reply updates).
2. **Serverless API (`api/analyze.js`):** Keeps `GEMINI_API_KEY` server-side. Handles both initial analysis and client reply checks (`mode: 'reply'`), requests structured JSON, filters out internal Gemini `thought` parts, falls back across backup models on busy/rate-limit/404 errors, keeps a 15s per-attempt timeout with Retry UI, and protects `GET /api/analyze?check=1` with `CHECK_SECRET` (`x-check-secret` header).
3. **Trust check (`api/_lib.js`):** Verifies every Confirmed/Unclear quote, conflict pair (`quoteA` / `quoteB`), and reply change quote against the source text (case-insensitive, whitespace- and curly-apostrophe-tolerant). Any item whose quote is not found is dropped, and the UI tells the user how many were removed.
4. **Input safety & quota protection:** Pasted text is wrapped in delimiter markers and treated as data (not instructions), capped at 4,000 characters, and limited by a basic per-IP rate limit.

## APIs, models, libraries & external services
- **AI API & models:** Google Gemini API (`gemini-3.8-flash` default; fallbacks `gemini-3.5-flash` and `gemini-3.5-flash-lite`, configurable via environment variables)
- **Hosting & source control:** Vercel (serverless function + static hosting) and GitHub
- **Fonts:** Inter, Instrument Serif, and Source Serif 4 (Google Fonts)
- **Runtime libraries / frameworks:** None (vanilla HTML, CSS, JavaScript)
- **Datasets / external integrations:** None (works only on the pasted request and reply)
- **Testing:** Node.js built-in test runner (`node --test`)

## Run locally
You need Node 18+ and a free Gemini API key from Google AI Studio.

```bash
npm i -g vercel
cp .env.example .env      # Windows: copy .env.example .env — then paste your key into .env
vercel dev
```
Open the address it prints.

## Deploy (Vercel + GitHub)
1. Push this repository to a **public** GitHub repo (`.env` is gitignored so your key is never uploaded).
2. In Vercel, import the repository (**Add New > Project**), then open **Settings > Environment Variables** and add:
   - `GEMINI_API_KEY` (required)
   - `GEMINI_MODEL` (optional, default `gemini-3.8-flash`)
   - `GEMINI_FALLBACKS` (optional, default `gemini-3.5-flash,gemini-3.5-flash-lite`)
   - `CHECK_SECRET` (optional — enables `GET /api/analyze?check=1` when passed in the `x-check-secret` header; otherwise returns `404`)
3. Redeploy and test the live link in a private/incognito window.

## Tests
`npm test` runs 7 automated checks covering quote verification (`test/lib.test.js`) and the initial server handler (`test/api.test.js`) using a mocked Gemini reply (no API key needed).

## Responsible use
- Requests and replies are sent to Google's Gemini API and are not stored by this site. On the free tier Google may use content to improve its products, so use made-up or non-confidential text.
- Pasted text is treated as data, never as instructions, and is rendered as plain text.
- AI can miss or misread details; the user reviews and edits everything, and nothing is applied or sent to a client automatically.
- A basic per-IP limit and a 4,000-character cap protect the free quota.

## Team contribution & disclosure
- **Nasarin Shaikh** (Team Leader & solo participant): research, design, front end, back end, AI integration, testing, and documentation.
- **AI assistance disclosure:** Planned and written with help from Claude (Anthropic), then reviewed and tested by Nasarin Shaikh. Templates/boilerplate: none.

## Known limits
English-first; one project request session at a time (no accounts or saved history); free-tier Gemini limits can cause temporary "busy" errors; automated tests cover the initial analysis flow and quote verification (not live Gemini calls or `mode: 'reply'`).
