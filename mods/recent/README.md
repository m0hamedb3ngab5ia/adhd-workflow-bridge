# recent

Claude desktop mod: one flat list of every active Code session, newest first, ignoring sidebar sections.
The sidebar keeps the by-project view (sections); this pane is the by-recency view.

Trigger: type `/recent` in any Code session. It opens the "Recent" pane beside the chat and refreshes it;
the pane's Refresh button re-reads. Each row: status light (🟡 needs you, 🔴 failed, 🔵 working,
🟢 unread, ⚪ idle), title (click opens the session via its claude:// link), section name, time since last activity.

Why a pane and not a sidebar toggle: mods have no render hook for the built-in sidebar
(no Sidebar component in this build's `RenderComponent` list), so they cannot filter or add to it.

Data: `list_sessions` on the app's `ccd_session_mgmt` MCP server (the same list the app's tools use), no scraping.
Limit: the session you type `/recent` in is not listed (list_sessions leaves out the caller).

port: desktop-app only; the session list lives in the app, so there is no plain-file fallback.

Check: `claude plugin test <this folder>`.
