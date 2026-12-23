import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'recent',
  component: 'Pane',
  requestId: 'recent',
  props: {
    title: 'Recent',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const now = Date.now()
const iso = (minAgo: number) => new Date(now - minAgo * 60000).toISOString()
const SESSIONS = [
  { sessionId: 'b', title: 'Older', state: 'idle', lastActivityAt: iso(120), group: null, pinned: true, link: 'claude://x/b' },
  { sessionId: 'a', title: 'Newest', state: 'needs_input', lastActivityAt: iso(5), group: { id: 'g', name: 'CareerOs' }, link: 'claude://x/a' },
  { sessionId: 'z', title: 'Gone', state: 'idle', lastActivityAt: iso(1), isArchived: true },
]

test('/recent lists active sessions newest first with section and age', async ($, on) => {
  let call: any
  on('command.register', () => ({ value: { command: 'recent' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('mcp.call', (_, e: any) => {
    call = e
    return { value: { content: [{ type: 'text', text: JSON.stringify(SESSIONS) }] } }
  })

  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })
  const r: any = await $.command.run({ command: 'recent', args: '' })
  expect(r.text).toContain('2 sessions')
  expect(call.server).toBe('ccd_session_mgmt')
  expect(call.tool).toBe('list_sessions')

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const meta = await ui.findAll({ type: 'Text', text: / · / })
  expect(meta.map((t: any) => t.text)).toEqual(['CareerOs · 5m', 'Pinned · 2h'])
  await ui.unmount()
})
