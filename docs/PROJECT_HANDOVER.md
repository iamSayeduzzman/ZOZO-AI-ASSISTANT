# ZOZO — Project Handover Document
**Last updated:** Phase 3 Audit (2026-11-26)

---

## Project Overview
ZOZO is a personal AI voice assistant frontend that communicates with a Python FastAPI
+ Google Gemini backend. The frontend is pure HTML5 / CSS3 / Vanilla JavaScript — no
frameworks, no build tools.

---

## Repository Structure

```
frontend/
├── index.html          ← Phase 1 (HTML structure)  — COMPLETE
├── style.css           ← Phase 2 (CSS design)       — COMPLETE
├── script.js           ← Phase 3 (JS / backend)     — COMPLETE
└── PROJECT_HANDOVER.md ← This file
```

---

## Phase Completion Status

| Phase | Description | Status |
|-------|-------------|--------|
| 1 | HTML structure — semantic markup, all IDs, ARIA | ✅ Complete |
| 2 | CSS design — dark theme, glassmorphism, orb animations, responsive | ✅ Complete |
| 3 | JavaScript — chat flow, fetch, health check, state machine | ✅ Complete (post-audit) |
| 4 | Voice recognition — Web Speech API, TTS | ⬜ Not started |

---

## How to Run Locally

### 1. Start the FastAPI backend
```bash
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```
Verify it is running:
```bash
curl http://127.0.0.1:8000/health
```

### 2. Add CORS middleware to FastAPI (REQUIRED for browser fetch)
```python
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5500", "http://127.0.0.1:5500"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)
```
> ⚠️ Without this, every fetch() call from the frontend will be blocked by the
> browser's CORS policy. The backend code itself does not need any other changes.

### 3. Serve the frontend (do NOT use file://)
```bash
# Python built-in server (zero install)
cd frontend
python -m http.server 5500
# Open: http://localhost:5500
```
Or:
```bash
npx serve frontend -l 5500
```

---

## Backend API Contract

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET  | `/health` | Connection check; must return HTTP 200 |
| POST | `/chat`   | Send a message, receive AI response |

### POST /chat
**Request:**
```json
{ "message": "Hello ZOZO" }
```
**Response (the `response` field is what the frontend renders):**
```json
{
  "assistant": "ZOZO",
  "question": "Hello ZOZO",
  "response": "Hello! How can I help you?"
}
```

---

## JavaScript Architecture (script.js)

### Key Constants
| Name | Purpose |
|------|---------|
| `CONFIG.API_BASE_URL` | Backend base URL — change here for deployment |
| `CONFIG.HEALTH_POLL_INTERVAL` | Milliseconds between health polls (default 30 000) |
| `CONFIG.MIN_TYPING_MS` | Minimum typing indicator display time (default 600 ms) |
| `CONFIG.MAX_CHARS` | Must match the HTML `maxlength` attribute (2000) |

### Application State Machine
```
Orb states:   idle ──→ thinking ──→ speaking ──→ idle
                              └──→ idle (on error)

Voice status: idle ──→ thinking ──→ speaking ──→ idle
                              └──→ idle (on error)

Mic stub:     idle ──→ listening ──→ idle (3 s timeout, Phase 4 will wire real API)
```

### JS-to-CSS State Class Map
| JS call | Class added to | CSS section |
|---------|---------------|-------------|
| `setOrbState('thinking')` | `#orbContainer` | Section 10 |
| `setOrbState('listening')` | `#orbContainer` | Section 10 |
| `setOrbState('speaking')` | `#orbContainer` | Section 10 |
| `setVoiceStatus('thinking')` | `#voiceStatus` | Section 18 |
| `setVoiceStatus('listening')` | `#voiceStatus` | Section 18 |
| `setVoiceStatus('speaking')` | `#voiceStatus` | Section 18 |
| `soundWave.classList.toggle('is-active')` | `#soundWave` | Section 19 |
| `setConnectionStatus('connected')` | `#connectionStatus` | Section 8 |
| `setConnectionStatus('error')` | `#connectionStatus` | Section 8 |
| `setInputLocked(true)` → `.is-loading` | `#sendBtn` | Section 30 |
| `flashInput()` → `.input-flash` | `#inputForm` (`.input-area`) | Section 30 |
| `micBtn.classList.add('is-listening')` | `#micBtn` | Section 22 |

---

## Phase 3 Audit Results

**Audit performed:** 2026-11-26
**Files audited:** index.html, style.css, script.js

### Bugs Fixed

#### 🔴 Critical — Bug 1: `flashInput()` animated wrong element
- **Problem:** `flashInput()` was adding class `input-flash` to `DOM.messageInput`
  (the `<textarea>`). The CSS keyframes animate `border-color`, which has no
  visible effect on a borderless textarea. Additionally the CSS selector
  `.input-area:has(.input-flash)` and `.input-flash` caused both the form
  container AND the textarea to animate simultaneously, producing a visual
  double-shake artefact.
- **Fix:** `flashInput()` now adds `input-flash` to `DOM.inputForm` (which has
  class `input-area`). The CSS selector was simplified to `.input-area.input-flash`.
  Result: exactly one element shakes, the border-color is visible, the animation
  looks correct.
- **Files changed:** `script.js` (flashInput function), `style.css` (Section 30)

#### 🟡 Minor — Bug 2: Dead DOM cache entries
- **Problem:** `DOM.typingIndicator` and `DOM.voiceStatusIcon` were cached in the
  `DOM` object but never read by any function. The `typingIndicator` div in the HTML
  was also deleted at startup by `clearPlaceholderMessages()`, meaning the cache
  entry pointed to a detached node.
- **Fix:** Both entries removed from the `DOM` cache. The live typing indicator
  continues to work via `showTypingIndicator()` / `hideTypingIndicator()` which
  create and remove a `#liveTypingWrapper` node dynamically.
- **Files changed:** `script.js` (DOM references section)

#### 🟡 Minor — Bug 3: Orphaned `id="typingIndicator"` in HTML
- **Problem:** The third placeholder `<article>` in the HTML contained a
  `<div id="typingIndicator">`. Since JS removes all placeholder articles at boot
  and never uses this id, the markup was misleading dead code.
- **Fix:** Replaced the div with a plain HTML comment.
- **Files changed:** `index.html`

#### 🟡 Minor — Bug 4: Empty CSS stub rules (Section 23)
- **Problem:** Four CSS rules targeting `body.app-listening`, `body.app-speaking`,
  `body.app-thinking` had empty declaration blocks. JS never adds these classes to
  `document.body`; it adds state classes directly to `#orbContainer` and
  `#voiceStatus` instead.
- **Fix:** Empty rules removed and replaced with a clear explanatory comment.
- **Files changed:** `style.css` (Section 23)

#### ⚪ Cosmetic — Bug 5: Stale footer version text
- **Problem:** Footer read `"v1.0.0 • Phase 1"` even after Phases 2 and 3 were done.
- **Fix:** Updated to `"v1.0.0 • Phase 3 Complete"`.
- **Files changed:** `index.html`

### No Issues Found
- All JS DOM selectors resolve to correct HTML IDs ✅
- All JS-toggled CSS classes have matching CSS rules ✅
- Chat rendering pipeline (user bubble → typing indicator → AI bubble → error
  bubble) is structurally correct ✅
- Send flow guard (empty message, duplicate request, AbortController) is correct ✅
- Health check and connection badge wiring is correct ✅
- Responsive breakpoints (desktop / tablet / mobile) are complete ✅
- Accessibility: `focus-visible` outlines, `aria-live` regions, `aria-pressed`
  mic button, `prefers-reduced-motion` media query all present ✅

---

## CORS Configuration Summary

| Frontend origin | Backend origin | CORS needed |
|-----------------|---------------|-------------|
| `file://` (direct open) | any | ❌ fetch blocked — must use a server |
| `http://localhost:5500` | `http://127.0.0.1:8000` | ✅ Yes — add middleware |
| `http://127.0.0.1:8000` (same port) | `http://127.0.0.1:8000` | No |

The FastAPI CORS middleware snippet is in the "How to Run" section above.

---

## Phase 4 Preparation Notes

Phase 4 will add voice recognition. The mic button stub in `script.js` is already
wired to the orb/voice-status state machine and toggles `aria-pressed`. Phase 4
needs to:

1. Replace the stub in the `micBtn` click handler with a real `SpeechRecognition`
   instance.
2. On `result` event: populate `DOM.messageInput.value` and call `handleSend()`.
3. On `end` event: reset the mic button UI.
4. Add optional Text-to-Speech (`SpeechSynthesisUtterance`) for ZOZO's responses.
5. Handle browsers without `SpeechRecognition` support gracefully (Chrome/Edge
   support it; Firefox requires a flag).

No changes to `index.html` or `style.css` are required for Phase 4; all CSS state
classes for `is-listening` are already defined.

---

## Design Token Quick Reference

| Token | Value | Used for |
|-------|-------|---------|
| `--clr-purple` | `#7b2fff` | Primary accent |
| `--clr-blue` | `#2f8bff` | Secondary accent |
| `--clr-cyan` | `#00e5ff` | Listening / active state |
| `--clr-bg-base` | `#0a0a1a` | Page background |
| `--grad-primary` | purple → blue → cyan | Logo, headings |
| `--grad-orb` | radial purple → blue | Orb sphere |
| `--radius-xl` | `28px` | Cards, chat, input |
| `--radius-pill` | `999px` | Badges, voice-status |

---

*Document maintained by: ZOZO Project — Senior Frontend Developer*
