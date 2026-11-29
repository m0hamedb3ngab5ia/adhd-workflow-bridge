# ADHD workflow bridge for Claude Code

Brain-dump into one chat, often from your phone, and let Claude keep the chats small. Nothing here depends on you remembering a command.

## The problem it solves

- You dump everything (bugs, screenshots, ideas) into whatever chat is open, so that chat bloats.
- From your phone over Remote Control you can't easily open a new laptop session.
- You send a new ask while Claude is deep in a big change, and it gets forgotten.

## What it does

| Piece | Fires | Does |
|---|---|---|
| Arrival tag (mod `prompt.submit`) | when you send a message while a turn is running | adds a note so Claude decides right then: fold it into the current task, or spin it into its own session via `mcp__inbox__task`, and keep working |
| Capture hook (`hooks/inbox-capture.py`, Stop) | when Claude tries to end a turn | reads messages absorbed mid-turn from the transcript, writes them to the queue itself, and blocks the stop once until each is done, dispatched or reported as queued |
| Dispatch tool `mcp__inbox__task` (mod) | Claude calls it | writes the item to the queue first, then starts a new session (Remote Control follows) with a self-contained brief; screenshot paths (`~/.claude/uploads/...`) go in the brief |
| Rule (`claude/CLAUDE-snippet.md`) | every session | tells Claude to split multi-item dumps into one session each, and that anything built for you ships with its own trigger |
| Pending band (mod) | above the prompt | `Inbox: N pending` while anything is waiting |
| Voice notes (mod) | messages that ask for a draft, or contain your edit of one | point Claude at the `voice` skill; see below |
| `/task <text>` (mod) | optional | the same dispatch by hand, runs mid-turn without stopping the current work |

Queue: `~/Code/_work/inbox/queue.md`, one line per item: `- [ ]` pending, `- [~]` dispatched, `- [x]` done. Set `INBOX_DIR` to put it elsewhere.

## Install

Needs: macOS or Linux, `python3`, Claude Code with mods (plugins with a hooks module). Starting sessions and Remote Control need the Claude desktop app (Code tab).

```bash
git clone https://github.com/m0hamedb3ngab5ia/adhd-workflow-bridge ~/Code/adhd-workflow-bridge
~/Code/adhd-workflow-bridge/install.sh
```

The installer is idempotent. It backs up `~/.claude/settings.json`, adds the Stop hook pointing at the clone, links `inbox-report` into `~/.claude/bin`, installs the mod from the clone (user scope), appends the rule to `~/.claude/CLAUDE.md` once, and saves a baseline. Update with `git pull`, then `/reload-plugins` or a new session.

## Voice: Claude writes like you

Two learning loops, both automatic:

- **From your writing.** Put text you wrote yourself in `~/.claude/voice/samples/<genre>/` (`email`, `message`, `cover-letter`, `post`, ...). `voice-measure --save` computes per-genre numbers: sentence length, contractions, punctuation habits, bullets. The `voice` skill adds openers, closers, recurring words, things you never do, and 5 verbatim anchor sentences to `~/.claude/voice/style.md`. Genres stay separate, because people write emails and cover letters differently.
- **From your edits.** When you rewrite a Claude draft, the before/after pair is saved to `~/.claude/voice/edits/`. A change you make twice becomes a proposed rule, applied only after you approve it.

Triggers, so you never call it by name: the mod adds a `[voice: ...]` note when a message asks for something you will send as yourself (and says to re-learn first if samples or edits changed), or when it contains your own edit ("my version", "too formal", "what I actually sent"). Before showing a draft, Claude runs `voice-measure --check <genre> <file>`, which flags anything you never do (em-dashes, semicolons, exclamation marks, contractions in a genre where you use none) and sentence length outside ±30% of yours.

Samples and edits stay in `~/.claude/voice` and never go in this repo. The skill copies your style, never the facts in old samples.

## Is it working?

```bash
~/.claude/bin/inbox-report
```

It shows items by state and source (mid-turn capture or dispatch), items pending more than 2 days, how many mid-turn messages the mod tagged, and chat transcript sizes per repo against the baseline (the bloat number). `INBOX_REPOS=api,web` limits it to those repos, and `--push` sends a one-line summary to ntfy if `~/.claude/ntfy-notify.conf` holds a topic URL.

## Known limits

- The capture is reliable: the hook writes the queue, not the model. Acting on an item is still the model's judgment.
- Messages from other sessions are held until a turn ends, so they are never tagged as mid-turn. Only messages you type are.
- `arrivals.log` records the first 60 characters of every prompt while tagging is being verified. Delete it, or remove the logging lines in `mods/inbox/hooks/register.tsx`, once you trust it.

## License

MIT
