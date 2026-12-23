# codex mod

Ask OpenAI Codex models from the Claude Code desktop app, with the answer in a pane beside the chat.

Trigger: type in the Code tab prompt
- `/codex` opens the Codex pane (model dropdown, prompt box, last answer).
- `/codex <prompt>` asks the selected model (default: `model` in `~/.codex/config.toml`).
- `/codex <model> <prompt>` picks the model too, e.g. `/codex gpt-6-sol explain hooks/`.

Models come from `~/.codex/models_cache.json` (the ones Codex lists) plus your config default.
Codex runs as `codex exec --sandbox workspace-write -C <session folder>`: it CAN edit files in the session folder.
Only the last answer is kept; Claude does not see it unless you paste it.

Limits: Codex cannot be added to the Code tab's model menu or become a session's main model (mods have no hook for either).

Fallback without the mod (same call):
`codex exec -m <model> --sandbox workspace-write --skip-git-repo-check -C <dir> "<prompt>" </dev/null`
