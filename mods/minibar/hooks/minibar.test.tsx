import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'minibar',
  component: 'AbovePrompt',
  requestId: 'band',
  surface: 'desktop',
  props: {
    hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 20 }, view: {},
  },
} as any

test('a closed pane becomes a chip with live status, and a click reopens it', async ($, on) => {
  let panes = ['me', 'b', 'c']
  let state = 'working'
  const opened: any[] = []
  const clock = mock.clock(on)
  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('mcp.call', (_, e: any) => {
    let out: any
    if (e.tool === 'get_window_layout')
      out = {
        main_window: { panes: panes.map((id, col) => ({ session_id: id, col, row: 0 })) },
        this_session: { on_screen: true },
      }
    else if (e.tool === 'list_sessions') out = [{ sessionId: 'b', title: '🟡 Bee', state }, { sessionId: 'c', title: 'Sea', state }]
    else if (e.tool === 'close_split') { panes = panes.filter(p => p !== e.args.session_id); out = 'Closed' }
    else { opened.push(e.args); panes = [...panes, e.args.session_id]; out = 'Opened' }
    return { value: { isError: false, content: [{ type: 'text', text: JSON.stringify(out) }] } } as any
  })
  const tick = () => clock.advance(4000)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount(BAND)
  await tick()
  expect(await ui.find({ type: 'Button' })).toBe(undefined as any)

  panes = ['me', 'x', 'c'] // switched, not closed
  await tick()
  expect(await ui.find({ type: 'Button' })).toBe(undefined as any)

  panes = ['me', 'b', 'c']
  await tick()
  panes = ['me', 'c'] // closed b
  await tick()
  expect((await ui.find({ key: 'open-b' }))?.text).toBe('🔵 Bee')

  expect(await ui.find({ type: 'Text', text: /^Minimized:$/ })).toBeDefined()

  state = 'unread'
  await tick()
  expect((await ui.find({ key: 'open-b' }))?.text).toBe('🟢 Bee')

  await ui.press({ key: 'open-b' })
  expect(opened).toEqual([{ session_id: 'b', target: 'split' }])
  expect(await ui.find({ key: 'open-b' })).toBe(undefined as any)
  await ui.press({ key: 'min-b' }) // the pane this chat opened can be minimized here
  expect(panes).toEqual(['me', 'c'])
  expect((await ui.find({ key: 'open-b' }))?.text).toBe('🟢 Bee')
  expect(await ui.find({ key: 'min-b' })).toBe(undefined as any)
  await ui.unmount()
})
