import { expect, test } from 'claude-code/testing'

// The shell answers HOME and the inbox dir; the engine's fs records each write.
function engine(on: any, shellOut: string) {
  const writes: string[] = []
  const toasts: string[] = []
  on('process.run', () => ({ value: { exitCode: 0, stdout: shellOut, stderr: '' } }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ value: '' }))
  on('fs.write', (_: any, e: any) => { writes.push(e.path); return { value: undefined } })
  on('ui.toast', (_: any, e: any) => { toasts.push(String(e.text ?? e)); return { value: undefined } })
  on('command.register', () => ({ value: { command: 'task' } }))
  on('tool.register', () => ({ value: {} }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  return { writes, toasts }
}

const start = ($: any) => $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: false })

test('a resolved home writes to the absolute queue', async ($, on) => {
  const { writes } = engine(on, '/Users/u\n/Users/u/Code/_work/inbox')
  await start($)
  const r: any = await $.tool.call({ tool: 'mcp__inbox__remember', text: 'idea: x' } as any)
  expect(JSON.stringify(r)).toContain('Saved as')
  expect(writes).toEqual(['/Users/u/Code/_work/inbox/queue.md'])
})

test('an unset HOME writes nothing and says so', async ($, on) => {
  // `$HOME` empty: the old code built `${undefined}/Code/_work/inbox`, relative to the session cwd.
  const { writes, toasts } = engine(on, '\n/Code/_work/inbox')
  await start($)
  const r: any = await $.tool.call({ tool: 'mcp__inbox__remember', text: 'idea: x' } as any)
  await ($ as any).prompt.submit({ text: 'hello' })
  expect(JSON.stringify(r)).toContain('Not saved')
  expect(toasts.join()).toContain('home not resolved')
  expect(writes).toEqual([])
})
