import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { RecentRow } from '../types'

// Trigger: type `/recent` in any Code session; it opens the "Recent" pane and
// refreshes it. The pane's Refresh button re-reads. Mods cannot change the
// built-in sidebar (no Sidebar render component), so this is a pane beside the chat.
// Data: the same `list_sessions` tool the app exposes (ccd_session_mgmt server).
// port: plain-file fallback is none; the session list lives only in the desktop app.

const PANE = 'recent'
const rows = atom({ plugin: 'recent', key: 'rows' } as const, [] as RecentRow[])
const error = atom({ plugin: 'recent', key: 'error' } as const, '')

const LIGHT: Record<string, string> = {
  needs_input: '🟡',
  failed: '🔴',
  working: '🔵',
  unread: '🟢',
  idle: '⚪',
}

export function toRows(raw: any[]): RecentRow[] {
  return raw
    .filter(s => !s.isArchived)
    .map(s => ({
      id: String(s.sessionId),
      title: String(s.title ?? '(untitled)'),
      state: String(s.state ?? ''),
      section: s.group?.name ? String(s.group.name) : s.pinned ? 'Pinned' : '',
      at: String(s.lastActivityAt ?? ''),
      link: String(s.link ?? ''),
    }))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
}

export function ago(iso: string, now = Date.now()): string {
  const m = Math.round((now - Date.parse(iso)) / 60000)
  if (!Number.isFinite(m)) return ''
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  if (m < 48 * 60) return `${Math.round(m / 60)}h`
  return `${Math.round(m / 1440)}d`
}

async function refresh($: EngineInterface) {
  try {
    const r: any = await $.mcp.call('ccd_session_mgmt', 'list_sessions', { limit: 500 })
    const text = (r.content ?? []).find((c: any) => c.type === 'text')?.text ?? '[]'
    if (r.isError) throw new Error(text)
    await update($, rows, () => toRows(JSON.parse(text)))
    await update($, error, () => '')
  } catch (x) {
    await update($, error, () => String(x instanceof Error ? x.message : x).slice(0, 300))
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'recent',
      description: 'Show every active session newest-first, ignoring sidebar sections',
    })
    return next(e)
  })

  on('command.run', { command: 'recent' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Recent' })
    await refresh($)
    const err = await read($, error)
    if (err) return { text: `Recent pane opened; list failed: ${err}` }
    return { text: `Recent pane opened (${(await read($, rows)).length} sessions).` }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Link } = $.ui.resolve(e)
    const list = await read($, rows)
    const err = await read($, error)
    const now = Date.now()
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1}>
          <Text dimColor>{list.length} sessions, newest first (this one not listed)</Text>
          <Button onPress={() => void refresh($)}>Refresh</Button>
        </Box>
        {err ? <Text color="error">{err}</Text> : null}
        {list.map(s => (
          <Box key={s.id} flexDirection="row" gap={1}>
            <Text>{LIGHT[s.state] ?? '·'}</Text>
            <Box flexDirection="column" flexGrow={1}>
              {s.link ? <Link href={s.link} label={s.title} /> : <Text>{s.title}</Text>}
              <Text dimColor>
                {s.section || 'No section'} · {ago(s.at, now)}
              </Text>
            </Box>
          </Box>
        ))}
      </Box>
    )
  })
}
