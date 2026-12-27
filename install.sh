#!/usr/bin/env bash
# Install the ADHD workflow bridge into ~/.claude. Safe to re-run (idempotent).
# Everything runs from this clone, so `git pull` updates it (then /reload-plugins in a session).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
C="$HOME/.claude"
mkdir -p "$C/bin" "${INBOX_DIR:-$HOME/Code/_work/inbox}"

# 1. Stop hook: capture messages sent mid-turn into the queue.
SETTINGS="$C/settings.json"
[ -f "$SETTINGS" ] || echo '{}' > "$SETTINGS"
cp "$SETTINGS" "$SETTINGS.bak-adhd-bridge"
python3 - "$SETTINGS" "$HERE/hooks/inbox-capture.py" "$HERE/bin/inbox-report" <<'EOF'
import json, sys
path, hook, report = sys.argv[1], sys.argv[2], sys.argv[3]
d = json.load(open(path))
cmd = f'python3 "{hook}"'
for event in ("Stop", "UserPromptSubmit"):  # save at the end of a turn, hand over what's still open at the start of the next
    ms = d.setdefault("hooks", {}).setdefault(event, [])
    for m in ms:  # drop older copies of this hook from any location
        m["hooks"] = [h for h in m.get("hooks", []) if "inbox-capture.py" not in h.get("command", "")]
    ms[:] = [m for m in ms if m.get("hooks")]
    ms.append({"hooks": [{"type": "command", "command": cmd}]})
# SessionStart: show up to 3 open items that are due or belong to this repo.
ss = d["hooks"].setdefault("SessionStart", [])
for m in ss:
    m["hooks"] = [h for h in m.get("hooks", []) if "inbox-report" not in h.get("command", "")]
ss[:] = [m for m in ss if m.get("hooks")]
ss.append({"hooks": [{"type": "command", "command": f'python3 "{report}" --surface'}]})
json.dump(d, open(path, "w"), indent=2)
print("Stop hook ->", hook)
EOF

# 2. Telemetry report on PATH-ish location, plus a daily 9:00 ntfy of dated items that are due.
ln -sf "$HERE/bin/inbox-report" "$C/bin/inbox-report"
CRON="0 9 * * * /usr/bin/python3 \"$HERE/bin/inbox-report\" --due --push >/dev/null 2>&1 # adhd-workflow-bridge"
{ crontab -l 2>/dev/null | grep -v "# adhd-workflow-bridge" || true; echo "$CRON"; } | crontab -
echo "Daily due-reminder cron installed (crontab -l)."

# 3. Mod: auto-tags mid-turn messages, mcp__inbox__task tool, optional /task, pending band.
claude plugin marketplace add "$HERE/mods" >/dev/null 2>&1 || true
claude plugin install inbox@adhd-workflow-bridge --scope user

# 4. Rule for Claude (only once).
if ! grep -q "Brain-dump inbox" "$C/CLAUDE.md" 2>/dev/null; then
  printf '\n%s\n' "$(cat "$HERE/claude/CLAUDE-snippet.md")" >> "$C/CLAUDE.md"
  echo "Appended rule to $C/CLAUDE.md"
fi

# 5. Voice: learn the user's writing style from samples and from their edits of drafts.
V="${VOICE_DIR:-$C/voice}"
mkdir -p "$V/samples" "$V/edits" "$C/skills"
[ -f "$V/style.md" ] || cp "$HERE/claude/voice-style-template.md" "$V/style.md"
ln -sfn "$HERE/skills/voice" "$C/skills/voice"
ln -sf "$HERE/bin/voice-measure" "$C/bin/voice-measure"
if ! grep -q "## Voice (write as the user)" "$C/CLAUDE.md" 2>/dev/null; then
  printf '\n%s\n' "$(cat "$HERE/claude/voice-snippet.md")" >> "$C/CLAUDE.md"
fi
echo "Voice: put your own writing in $V/samples/<genre>/ (email, message, cover-letter, ...)."

# 6. Baseline for the effectiveness report.
[ -f "${INBOX_DIR:-$HOME/Code/_work/inbox}/baseline.json" ] || "$HERE/bin/inbox-report" --baseline >/dev/null && echo "Baseline kept or saved. Check progress any time: ~/.claude/bin/inbox-report"
echo "Done. Start a new session (or run /reload-plugins) to load the mod."
