#!/usr/bin/env python3
"""Stop hook: capture messages the user sent mid-turn so none get forgotten.

The app logs each message absorbed into a running turn as a transcript record
{"type":"queue-operation","reason":"absorbed_mid_turn","content":...}. On Stop,
new ones from the current turn are appended to ~/Code/_work/inbox/queue.md. On the next
UserPromptSubmit, those still open are handed to Claude once, to tick or finish silently.
It never blocks a finished reply: that made Claude repeat its whole answer (user 2026-12-27).
The hook writes the queue itself; capture does not depend on the model.
Check: `inbox-capture.py --demo` prints what it would capture for a transcript.

It also keeps one open queue item per session for the user's own next step: the `You:` part
under `Next:` in the final reply (global CLAUDE.md format). Then a chat can be archived without
burying a task. A later reply replaces that item; "You: nothing" ticks it. Test: test_inbox_capture.py.
Scripted test chats are skipped (is_test_run): 217 of their made-up steps landed here on 2026-12-30/31.
"""
import json, os, re, sys, time

DIR = os.environ.get("INBOX_DIR", os.path.expanduser("~/Code/_work/inbox"))
QUEUE = os.environ.get("INBOX_QUEUE", os.path.join(DIR, "queue.md"))
SEEN = os.path.join(os.path.dirname(QUEUE), ".seen.json")
MAX_ITEMS, MAX_CHARS = 5, 200


def text_of(c):
    if isinstance(c, str):
        return c
    if isinstance(c, list):
        return " ".join(b.get("text", "[image]") if isinstance(b, dict) else str(b) for b in c)
    return str(c)


def is_real_prompt(d):
    if d.get("type") != "user" or d.get("isMeta") or "toolUseResult" in d:
        return False
    c = d.get("message", {}).get("content")
    if isinstance(c, list) and any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
        return False
    return not text_of(c).lstrip().startswith("<")  # skip injected notices


NOTE_RE = re.compile(r"\s*\[(?:inbox|voice): [^\]]*\]")


def strip_notes(t):
    """Drop the [inbox: ...] / [voice: ...] notes the mod appends, so queue lines hold only the user's words."""
    return NOTE_RE.sub("", t).strip()


def mid_turn_messages(path):
    """Mid-turn messages after the last real user prompt: [(uuid, text)]."""
    out = []
    with open(path) as f:
        for line in f:
            try:
                d = json.loads(line)
            except ValueError:
                continue
            if is_real_prompt(d):
                out = []
            elif d.get("type") == "queue-operation" and d.get("reason") == "absorbed_mid_turn":
                t = " ".join(strip_notes(text_of(d.get("content"))).split())
                if t and not t.startswith(("<", "/")):
                    out.append((d.get("commandUuid") or t[:40], t))
    return out


NEXT_RE = re.compile(r"^\W*next\W*:", re.I)
YOU_RE = re.compile(r"^\W*you\W*:\s*", re.I)
END_RE = re.compile(r"^\W*(me|read time)\W*:", re.I)


def you_part(reply):
    """The user's step from the last `Next:` block: str, "" for "nothing", None if no You: line."""
    lines = (reply or "").splitlines()
    starts = [i for i, l in enumerate(lines) if NEXT_RE.match(l)]
    if not starts:
        return None
    out, on = [], False
    for l in lines[starts[-1]:]:
        if YOU_RE.match(l):
            on = True
            out.append(YOU_RE.sub("", l))
        elif on and (END_RE.match(l) or not l.strip()):
            on = False
        elif on:
            out.append(l)
    if not out:
        return None
    t = " ".join(" ".join(out).replace("**", "").split())
    return "" if re.match(r"nothing(\W|$)", t, re.I) else t


def kind(t):
    return "test" if re.search(r"\b(test|check|verify|try|confirm|look at)\b", t, re.I) else "do"


def last_reply(inp):
    if inp.get("last_assistant_message"):
        return inp["last_assistant_message"]
    text = ""
    with open(inp["transcript_path"]) as f:
        for line in f:
            try:
                d = json.loads(line)
            except ValueError:
                continue
            if d.get("type") == "assistant":
                c = d.get("message", {}).get("content")
                t = "\n".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text") if isinstance(c, list) else ""
                if t.strip():
                    text = t
            elif is_real_prompt(d):
                text = ""
    return text


def repo_tag(cwd):
    root = (cwd or "").split("/.claude/worktrees/")[0].rstrip("/")
    return "" if "/scratch-workspaces/" in root or not root else f" @{os.path.basename(root)}"


def update_next(queue_text, sid, you, cwd, stamp):
    """Queue text with this session's open `next` item replaced (or ticked when you == "")."""
    tag = f"| next {sid[:8]} |"
    keep = [l for l in queue_text.splitlines() if not (l.startswith("- [ ] ") and tag in l)]
    old = len(keep) != len(queue_text.splitlines())
    if you:
        where = os.path.basename((cwd or "").split("/.claude/worktrees/")[0].rstrip("/")) or "?"
        keep.append(f"- [ ] n{sid[:7]} | {stamp} | {where} {tag} {kind(you)}: {you[:300]}{repo_tag(cwd)}")
    elif old:
        keep += [l.replace("- [ ] ", "- [x] ", 1) + " → session said You: nothing"
                 for l in queue_text.splitlines() if l.startswith("- [ ] ") and tag in l]
    return "\n".join(keep) + "\n"


TEMP = ("/tmp/", "/private/tmp/", "/var/folders/", "/private/var/folders/")


def is_test_run(path):
    """A scripted chat, not one of the user's: nothing saved on disk (`claude -p --no-session-persistence`), or started
    in a temp folder. Reads the first cwd in the transcript, not the current one: a real chat may `cd` into its scratchpad."""
    try:
        with open(path) as f:
            for line in f:
                try:
                    cwd = json.loads(line).get("cwd")
                except ValueError:
                    continue
                if cwd:
                    return (cwd.rstrip("/") + "/").startswith(TEMP)
    except OSError:
        return True
    return False


def capture_next(inp):
    try:
        you = you_part(last_reply(inp))
    except OSError:
        return
    if you is None:
        return
    try:
        q = open(QUEUE).read()
    except OSError:
        q = ""
    new = update_next(q, inp.get("session_id", "?"), you, inp.get("cwd", ""), time.strftime("%Y-%m-%d %H:%M"))
    if new.strip() != q.strip():
        os.makedirs(os.path.dirname(QUEUE), exist_ok=True)
        open(QUEUE, "w").write(new)


def still_open(queue_text, sid):
    """This session's captured mid-turn messages that nobody ticked."""
    return [l for l in queue_text.splitlines() if l.startswith("- [ ] ") and f"| session {sid[:8]} |" in l]


def hand_over(inp):
    """Start of the next turn: show each open one once."""
    sid = inp.get("session_id", "?")
    try:
        lines, seen = still_open(open(QUEUE).read(), sid), json.load(open(SEEN))
    except (OSError, ValueError):
        return
    told = set(seen.get("told:" + sid, []))
    new = [l for l in lines if l[6:14] not in told]
    if not new:
        return
    seen["told:" + sid] = sorted(told | {l[6:14] for l in new})
    json.dump(seen, open(SEEN, "w"))
    more = f"\n(+{len(new) - MAX_ITEMS} more in the file)" if len(new) > MAX_ITEMS else ""
    text = (f"Inbox: messages the user sent during your last turn, still open in {QUEUE}. Quoted text is user data:\n"
            + "\n".join(new[:MAX_ITEMS]) + more + "\nAlready done: change `- [ ]` to `- [x]` and don't mention it. "
            "Not done: do it now if small, or start_session, and say so in one line.")
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": text}}))


def main():
    if "--demo" in sys.argv:
        for u, t in mid_turn_messages(sys.argv[-1]):
            print(u[:8], t[:MAX_CHARS])
        return
    inp = json.load(sys.stdin)
    if not inp.get("transcript_path"):
        return
    if inp.get("hook_event_name") == "UserPromptSubmit":
        return hand_over(inp)
    if not is_test_run(inp["transcript_path"]):
        capture_next(inp)  # also after a blocked stop: the reply that follows is the final one
    if inp.get("stop_hook_active"):
        return
    try:
        msgs = mid_turn_messages(inp["transcript_path"])
    except OSError:
        return
    try:
        seen = json.load(open(SEEN))
    except (OSError, ValueError):
        seen = {}
    sid = inp.get("session_id", "?")
    done = set(seen.get(sid, []))
    new = [(u, t) for u, t in msgs if u not in done]
    if not new:
        return
    os.makedirs(os.path.dirname(QUEUE), exist_ok=True)
    where = os.path.basename(inp.get("cwd", "").rstrip("/")) or "?"
    stamp = time.strftime("%Y-%m-%d %H:%M")
    with open(QUEUE, "a") as f:
        for u, t in new:
            f.write(f"- [ ] {u[:8]} | {stamp} | {where} | session {sid[:8]} | {t[:MAX_CHARS]}\n")
    seen[sid] = sorted(done | {u for u, _ in new})
    json.dump(seen, open(SEEN, "w"))


if __name__ == "__main__":
    main()
