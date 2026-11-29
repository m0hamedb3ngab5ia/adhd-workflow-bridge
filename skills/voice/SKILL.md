---
name: voice
description: Write as the user, in their own voice. Use before drafting anything the user will send or post as themselves (email, DM, Slack or LinkedIn message, reply, post, cover letter, bio, comment), when the user edits or rewrites a draft you wrote (learn from the change), and when samples or edits are newer than the learned metrics. Not for your own reports to the user.
---

# voice

Voice dir `V` = `$VOICE_DIR` or `~/.claude/voice`:
- `V/style.md`: `## Rules` (the user edits) and `## Learned` (this skill writes).
- `V/samples/<genre>/`: text the user wrote themselves, one file each (`email`, `message`, `cover-letter`, `post`, ...).
- `V/edits/`: before/after pairs of your drafts the user changed.
- `V/metrics.json`: numbers from `voice-measure --save`. Numbers come from the script, never from you counting.

Two loops: learn from what the user writes (samples), and learn from how they fix what you write (edits).

## Draft (most common)

1. Pick the genre closest to the request. Read `V/style.md` and 1-2 samples of that genre in full.
2. Write the draft. Copy the style, never the facts: names, dates and claims come from the task, not from samples.
3. Save it to a temp file and run `voice-measure --check <genre> <file>`. Fix every drift line it prints (for example, contractions when the user never uses them) and re-check once.
4. Show the draft. If no genre has samples yet, say so in one line and follow `## Rules` only.

## Edit (the user changed your draft)

Fires when the user pastes their version, says what they sent instead, or asks for a wording change that is about voice rather than facts.

1. Save `V/edits/<YYYY-MM-DD>-<genre>-<slug>.md` with `## Before` (your draft, verbatim) and `## After` (their version, verbatim).
2. Name the differences in one line each: word swaps, cut sentences, tone, length, punctuation.
3. A difference seen in 2+ edit files is a pattern: propose it as a one-line change to `## Rules` and apply it only after the user says yes. A one-off stays in the edit file only.

## Learn (samples or edits changed: `voice-measure --stale` exits 3)

1. `voice-measure --save`, then read `V/metrics.json`.
2. Read every sample. Skip text quoted from other people; when a sample says which parts are the user's, measure only those.
3. Per genre, write into `## Learned` (replace that section only; never touch `## Rules`):
   - `learned_at`, sample files, and confidence (`low` under 3 samples, `medium` 3-5, `high` 6+). Flag a genre whose samples all come from one month, one audience, or one base text reused across files.
   - Metrics from `metrics.json`, with one plain line on what they mean ("long sentences, no contractions, no em-dashes").
   - Openers and closers: the pattern plus 1-2 verbatim examples each.
   - Transitions used 2+ times, with counts. Recurring vocabulary (15-25 words). How they attach numbers to actions.
   - Things they never do, only where the samples show it (no questions, no exclamation marks, never opens with "I am writing").
   - 5 anchor sentences, verbatim, with source file: open, a result with a number, a why, a transition, a close.
4. Fold in edit patterns already approved into `## Rules`, not `## Learned`.
5. Report in one line: genres, samples per genre, confidence, the biggest change since the last run.

Never put sample text or edits anywhere outside `V`. They are the user's private writing.
