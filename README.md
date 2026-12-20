# BriefReady (team AskFirst)

Paste a client's project request. BriefReady separates what is **Confirmed** from what is **Unclear** or **Missing**, quotes the client's own words, drafts an editable brief and deliverables checklist (unknown details say "To be confirmed"), and suggests prioritised questions to send back.

## How it works
1. `index.html`, `style.css`, `app.js`: the page. The user pastes a request and reviews the result.
2. `api/analyze.js`: a serverless function that keeps the Gemini API key private and asks Gemini for structured JSON.
3. `api/_lib.js`: the **trust check**. Every Confirmed or Unclear item must include a quote that is found in the original request. Items whose quote is not found are removed and the page tells the user how many.
4. The brief is built in the browser from confirmed items only. The user can edit, copy and rebuild it.

## Run it
You need Node 18+ and a free Gemini API key from Google AI Studio.

```
npm i -g vercel
copy .env.example .env      (Windows; use cp on Mac/Linux) then paste your key into .env
vercel dev
```
Open the address it prints.

## Deploy (Vercel + GitHub)
1. Push this folder to a **public** GitHub repository. `.env` is ignored, so your key is never uploaded.
2. In Vercel choose **Add New > Project**, import the repository, then open **Settings > Environment Variables** and add `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`, default `gemini-3.8-flash`).
3. Redeploy, then test the live link in a private window.

## Tests
`npm test` runs checks for the quote verification and for the server function using a fake Gemini reply (no key needed).

## Responsible use
- Requests are sent to Google's Gemini API and are not stored by this site. On the free tier Google may use the content to improve its products, so use made-up or non-confidential requests.
- Pasted text is treated as data, never as instructions, and is always shown as plain text.
- The AI can miss or misread details. The user reviews and edits everything, and nothing is sent to a client automatically.
- A basic per-IP limit and a 4,000-character cap protect the free quota.

## Disclosure
Planned and written with help from Claude (Anthropic), then reviewed and tested by the team leader. Libraries: none at runtime. Fonts: IBM Plex Sans and Source Serif 4 from Google Fonts.

## Known limits
English-first; one request at a time; no accounts or saved history; free-tier Gemini limits can cause "busy" errors.
