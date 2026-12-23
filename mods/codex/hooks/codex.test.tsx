import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'codex',
  component: 'Pane',
  requestId: 'codex',
  props: {
    title: 'Codex',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('/codex <model> <prompt> runs codex exec with that model and shows the answer', async ($, on) => {
  let argv: readonly string[] = []
  on('command.register', () => ({ value: { command: 'codex' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: '/home/me' }))
  on('session.cwd', () => ({ value: '/work' }))
  on('fs.read', (_, e: any) =>
    String(e.path).endsWith('models_cache.json')
      ? { value: JSON.stringify({ models: [{ slug: 'gpt-6-sol', visibility: 'list' }, { slug: 'hid', visibility: 'hide' }] }) }
      : { value: 'model = "gpt-5.6-sol"\n' },
  )
  on('process.spawn', async function* (_, e: any) {
    argv = e.argv
    yield { stream: 'stdout', text: 'pong\n' }
    return { value: { code: 0 } }
  })

  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })
  const r: any = await $.command.run({ command: 'codex', args: 'gpt-6-sol say pong' })
  expect(r.text).toContain('gpt-6-sol')
  await new Promise(res => setTimeout(res, 50))

  expect(argv).toEqual([
    'codex', 'exec', '--sandbox', 'workspace-write', '--skip-git-repo-check', '-C', '/work', '-m', 'gpt-6-sol', 'say pong',
  ])
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^pong$/ }))?.text).toBe('pong')
  expect((await ui.find({ type: 'Text', text: /done/ }))?.text).toContain('gpt-6-sol')
  await ui.unmount()
})
