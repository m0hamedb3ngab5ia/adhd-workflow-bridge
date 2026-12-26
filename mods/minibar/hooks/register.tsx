import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Chip } from '../types'

// Closing a split pane minimizes it: its session becomes a chip above the prompt.
// The app lets a chat close only panes that chat opened, so a pane reopened from a chip
// gets a minimize button here; one the person arranged is closed by hand the first time.
// No tool places a pane in a chosen cell: the app picks it on restore.
// port: desktop app only; panes exist nowhere else.

type Pane = { id: string; col: number; row: number }

const POLL_MS = 4000
const KEY = 'minimized'
const chips = atom({ plugin: 'minibar', key: 'chips' } as const, [] as Chip[])
// Panes this chat opened from a chip: the only ones close_split takes from it.
const opened = atom({ plugin: 'minibar', key: 'opened' } as const, [] as string[])
const error = atom({ plugin: 'minibar', key: 'error' } as const, '')

const LIGHT: Record<string, string> = {
  needs_input: '🟡',
  failed: '🔴',
  working: '🔵',
  unread: '🟢',
}
const TITLE_LIGHT = /^(🟡|🔴|🟢|🔵)\s*/u

/** An idle session keeps the light its own title carries. */
export function chipLabel(c: Chip): string {
  const own = TITLE_LIGHT.exec(c.title)?.[1]
  const name = c.title.replace(TITLE_LIGHT, '')
  return `${LIGHT[c.state] ?? own ?? '⚪'} ${name.length > 24 ? `${name.slice(0, 23)}…` : name}`
}

/** Fewer panes = closed. Same count = the person switched a pane to another session. */
export function closedPanes(before: Pane[], now: Pane[]): Pane[] {
  if (now.length === 0 || now.length >= before.length) return []
  return before.filter(b => !now.some(n => n.id === b.id))
}

async function callApp($: EngineInterface, server: string, tool: string, args = {}): Promise<string> {
  const r = await $.mcp.call(server, tool, args)
  const text = r.content.map(c => (c.type === 'text' ? String(c.text) : '')).join('')
  if (r.isError) throw new Error(text)
  return text
}

async function edit($: EngineInterface, fn: (panes: Pane[]) => Pane[]): Promise<Pane[]> {
  // Several chats share this store: retry when another wrote in between.
  for (let i = 0; i < 5; i++) {
    const held = await $.store.get(KEY, { isVersioned: true })
    const was = (held.value ?? []) as Pane[]
    const next = fn(was)
    if (JSON.stringify(next) === JSON.stringify(was)) return was
    if ((await $.store.set(KEY, next, { ifVersion: held.version })).isSet) return next
  }
  throw new Error('minibar: store busy')
}

let before: Pane[] = []
let isBusy = false

async function refresh($: EngineInterface) {
  if (isBusy) return
  isBusy = true
  try {
    const layout = JSON.parse(await callApp($, 'ccd_window', 'get_window_layout'))
    // Off screen this chat draws nothing, and its next look would be stale.
    if (!layout.this_session?.on_screen) {
      before = []
      return
    }
    const now: Pane[] = (layout.main_window?.panes ?? [])
      .filter((p: any) => p.session_id)
      .map((p: any) => ({ id: p.session_id, col: p.col, row: p.row }))
    const closed = closedPanes(before, now)
    before = now
    const held = await edit($, was =>
      [...was.filter(w => !closed.some(c => c.id === w.id)), ...closed].filter(
        w => !now.some(n => n.id === w.id),
      ),
    )
    const mine = await read($, opened)
    const listed = [
      ...held.map(h => ({ ...h, isOpen: false })),
      ...now.filter(n => mine.includes(n.id)).map(n => ({ ...n, isOpen: true })),
    ]
    let next: Chip[] = []
    if (listed.length > 0) {
      const all: any[] = JSON.parse(
        await callApp($, 'ccd_session_mgmt', 'list_sessions', { limit: 500 }),
      )
      next = listed.flatMap(h => {
        const s = all.find(a => a.sessionId === h.id)
        return s ? [{ ...h, title: String(s.title ?? 'Untitled'), state: String(s.state ?? '') }] : []
      })
    }
    if (JSON.stringify(next) !== JSON.stringify(await read($, chips))) await update($, chips, () => next)
    if (await read($, error)) await update($, error, () => '')
  } catch (x) {
    const said = String(x instanceof Error ? x.message : x).slice(0, 200)
    if (said !== (await read($, error))) await update($, error, () => said)
  } finally {
    isBusy = false
  }
}

async function restore($: EngineInterface, c: Chip) {
  try {
    const said = await callApp($, 'ccd_window', 'open_session_in', { session_id: c.id, target: 'split' })
    await update($, opened, ids => [...ids.filter(id => id !== c.id), c.id])
    await refresh($)
    // The app answers a refusal as plain words too: still a chip = it did not open.
    if ((await read($, chips)).some(x => x.id === c.id && !x.isOpen)) $.ui.toast(said.slice(0, 200))
  } catch (x) {
    $.ui.toast(`Could not reopen: ${String(x instanceof Error ? x.message : x).slice(0, 160)}`)
  }
}

async function minimize($: EngineInterface, c: Chip) {
  try {
    const said = await callApp($, 'ccd_window', 'close_split', { session_id: c.id })
    await refresh($)
    if ((await read($, chips)).some(x => x.id === c.id && x.isOpen)) $.ui.toast(said.slice(0, 200))
  } catch (x) {
    // The app forgets who opened a pane on restart, and keeps one with unsaved work.
    $.ui.toast(`Close this pane by hand: ${String(x instanceof Error ? x.message : x).slice(0, 160)}`)
  }
}

async function dismiss($: EngineInterface, id: string) {
  await edit($, was => was.filter(w => w.id !== id))
  await update($, chips, list => list.filter(c => c.id !== id))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    $.clock.every(POLL_MS, () => void refresh($))
    return result
  })

  on('ui.render', { component: 'AbovePrompt', surface: 'desktop' }, async ($, e, next) => {
    const list = await read($, chips)
    const err = await read($, error)
    if (e.props.hasSurvey || (list.length === 0 && !err)) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    return (
      <Box flexWrap="wrap" gap="sm">
        {err ? <Text color="error">minibar: {err}</Text> : null}
        {list.some(c => !c.isOpen) ? <Text bold>Minimized:</Text> : null}
        {list.map(c =>
          c.isOpen ? (
            <Button key={`min-${c.id}`} label={`Minimize ${chipLabel(c)}`} onPress={() => minimize($, c)} />
          ) : (
            <Box key={c.id}>
              <Button key={`open-${c.id}`} variant="primary" label={chipLabel(c)} onPress={() => restore($, c)} />
              <Button key={`drop-${c.id}`} plain label="×" onPress={() => dismiss($, c.id)} />
            </Box>
          ),
        )}
      </Box>
    )
  })

  // First of the rows above the prompt, so other mods' rows do not bury the chips.
  on('ui.render', { component: 'AbovePromptList', surface: 'desktop' }, ($, e, next) => {
    const isMine = (r: { plugin: string }) => r.plugin === 'minibar'
    const rows = [...e.props.rows.filter(isMine), ...e.props.rows.filter(r => !isMine(r))]
    return next({ ...e, props: { ...e.props, rows } })
  })
}
