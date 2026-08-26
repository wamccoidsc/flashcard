# Notecard Catalog

A study-set / flashcard app: sign in, build study sets of question → answer
notecards, then study them by flipping cards or by taking an auto-generated
multiple-choice quiz (1 correct answer + 3 generated wrong answers), with a
percentage score at the end.

Runs entirely as static files (HTML/CSS/JS) talking directly to your own
free Supabase project for auth + storage. No server to run.

## Files

```
index.html            the app shell
style.css              styling
app.js                  all app logic (auth, CRUD, study modes)
config.js               <-- put your Supabase URL + anon key here
supabase-schema.sql      run this in Supabase once, to create tables + security rules
```

## 1. Create a Supabase project

1. Go to https://supabase.com, sign in, and click **New project**.
2. Pick a name/password/region and wait for it to finish provisioning (~2 min).

## 2. Create the database tables

1. In your Supabase project, open **SQL Editor** (left sidebar) → **New query**.
2. Open `supabase-schema.sql` from this folder, copy all of it, paste it into the editor, and click **Run**.
3. This creates three tables — `study_sets`, `cards`, `quiz_attempts` — and turns on
   Row Level Security so each user can only ever see their own data.

## 3. Turn off email confirmation (optional, for faster testing)

By default Supabase requires users to confirm their email before they can sign in.
For quick local testing you can turn this off:

**Authentication → Providers → Email → toggle off "Confirm email"**, then save.

(Leave it on if you're deploying somewhere real — it's a good default.)

## 4. Connect the app to your project

1. In Supabase, go to **Project Settings → API**.
2. Copy the **Project URL** and the **anon public** key.
3. Open `config.js` in this folder and paste them in:

```js
const SUPABASE_URL = "https://xxxxxxxxxxxx.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJI...";
```

The anon key is safe to expose in client-side code — it can only do what the
Row Level Security policies in `supabase-schema.sql` allow.

## 5. Run it

Any static file server works. From this folder, for example:

```bash
python3 -m http.server 8080
```

Then open **http://localhost:8080** in your browser. Or just double-click
`index.html` — Supabase Auth works fine from a `file://` URL too, though a
local server is a bit more reliable.

To put it online for real, drag this folder into **Netlify Drop**
(https://app.netlify.com/drop), or push it to a **GitHub Pages** repo — both
are free and need no build step.

## How it works

- **Sign up / sign in** — handled by Supabase Auth (email + password). Sessions
  persist in the browser, so refreshing keeps you logged in.
- **Study sets** — each is a row in `study_sets`, scoped to your user id.
- **Notecards** — question/answer pairs in `cards`, linked to a set.
- **Flip study mode** — cards appear one at a time; click/tap to flip between
  question and answer, and step forward/back through the set.
- **Quiz mode** — for each card, the app builds 4 options: the real answer plus
  3 distractors. Distractors are pulled from other answers in the *same* study
  set first (since they're naturally topical), and if a set is too small to
  supply 3 unique ones, the app synthesizes plausible-looking wrong answers
  (e.g. offsetting a number, reordering words) from the correct answer itself.
  At the end you get a percentage score and a review of anything missed. Scores
  are saved to `quiz_attempts` so your dashboard shows your last score per set.

## Customizing

- Colors, fonts, and the flip-card animation all live in `style.css` under
  the `:root` variables at the top if you want to reskin it.
- Want a stricter quiz distractor strategy (e.g. only ever pulling from the
  same set, never synthesizing)? That logic is isolated in the
  `generateDistractors` / `synthesizeVariant` functions in `app.js`.
