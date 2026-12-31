#!/usr/bin/env python3
"""Run: python3 hooks/test_inbox_capture.py  (prints ok)."""
import importlib.util, os

spec = importlib.util.spec_from_file_location("ic", os.path.join(os.path.dirname(__file__), "inbox-capture.py"))
ic = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ic)

R = """Did the thing.

Next:
- Me: commit it.
- You: say yes or no to the commit,
  and check the phone list.

Read time: ~20 s"""
assert ic.you_part(R) == "say yes or no to the commit, and check the phone list.", ic.you_part(R)
assert ic.you_part("Next:\n- Me: done\n- You: nothing.\n") == ""
assert ic.you_part("Next:\n- You: nothing. Your changes go in the next PR.\n") == ""
assert ic.you_part("**Next:**\n- **You:** merge PR 12\n") == "merge PR 12"
assert ic.you_part("no next block here\nYou: ignore") is None
assert ic.you_part("Next:\n- You: old\nmore\nNext:\n- You: new\n") == "new"  # last block wins

cwd = "/Users/x/Code/keel/.claude/worktrees/foo"
q = "- [ ] aaaa | t | inbox | /task | keep me\n"
q1 = ic.update_next(q, "sess1234abcd", "merge PR 12", cwd, "T1")
assert "keep me" in q1 and "| next sess1234 | do: merge PR 12 @keel" in q1, q1
q2 = ic.update_next(q1, "sess1234abcd", "test it on the phone", cwd, "T2")
assert q2.count("next sess1234") == 1 and "test: test it on the phone" in q2, q2
q3 = ic.update_next(q2, "sess1234abcd", "", cwd, "T3")
assert "- [ ] n" not in q3 and "- [x] nsess123" in q3, q3
assert ic.update_next(q, "other", "", cwd, "T") == q  # nothing open, nothing said
assert "@" not in ic.update_next("", "s", "x", "/a/scratch-workspaces/b/scratch-1", "T")
print("ok")

# mod notes appended to a mid-turn message are stripped before it reaches the queue
assert ic.strip_notes("fix the bug\n\n[inbox: this arrived mid-turn. Decide now (one line).]\n[voice: if this asks for text, follow the voice skill.]") == "fix the bug"
assert ic.strip_notes("keep [brackets] here") == "keep [brackets] here"
print("ok strip_notes")

# a finished reply is never blocked; what is left open is handed over once, at the start of the next turn
import json, subprocess, sys, tempfile
with tempfile.TemporaryDirectory() as t:
    log, env = os.path.join(t, "t.jsonl"), {**os.environ, "INBOX_DIR": t, "INBOX_QUEUE": os.path.join(t, "queue.md")}
    with open(log, "w") as f:
        f.write(json.dumps({"type": "user", "message": {"content": "do A"}}) + "\n")
        f.write(json.dumps({"type": "queue-operation", "reason": "absorbed_mid_turn", "commandUuid": "abcdef1234", "content": "also do B"}) + "\n")
        f.write(json.dumps({"type": "queue-operation", "reason": "absorbed_mid_turn", "commandUuid": "fedcba4321", "content": "and C"}) + "\n")

    def hook(event):
        r = subprocess.run([sys.executable, spec.origin], env=env, text=True, capture_output=True, check=True,
                           input=json.dumps({"hook_event_name": event, "session_id": "sess1234", "transcript_path": log, "last_assistant_message": "ok"}))
        return r.stdout
    assert hook("Stop") == ""
    q = open(env["INBOX_QUEUE"]).read()
    assert q.count("- [ ]") == 2
    open(env["INBOX_QUEUE"], "w").write(q.replace("- [ ] abcdef12", "- [x] abcdef12"))
    told = hook("UserPromptSubmit")
    assert "and C" in told and "also do B" not in told and "block" not in told
    assert hook("UserPromptSubmit") == "" and hook("Stop") == ""
print("ok no block")

# scripted test chats leave no to-do; a real chat that moved into its scratchpad still does
with tempfile.TemporaryDirectory() as t:
    def queued(start, saved=True):
        p, queue = os.path.join(t, "s.jsonl"), os.path.join(t, "queue.md")
        if os.path.exists(p):
            os.remove(p)
        if saved:
            with open(p, "w") as f:
                f.write('{"type": "summary"}\n' + json.dumps({"cwd": start}) + "\n" + json.dumps({"cwd": "/private/tmp/x/scratchpad"}) + "\n")
        open(queue, "w").close()
        subprocess.run([sys.executable, spec.origin], env={**os.environ, "INBOX_DIR": t, "INBOX_QUEUE": queue}, text=True, check=True,
                       input=json.dumps({"hook_event_name": "Stop", "session_id": "sess1234", "transcript_path": p,
                                         "cwd": "/private/tmp/x/scratchpad", "last_assistant_message": "Next:\n- You: merge PR 12\n"}))
        return "merge PR 12" in open(queue).read()
    assert queued("/Users/x/Code/keel") and queued("/tmp-tools")
    assert not queued("/private/tmp/claude-501/s/1/scratchpad/ab-pages") and not queued("/tmp")
    assert not queued("/Users/x/Code/repo", saved=False)
print("ok test chats")
