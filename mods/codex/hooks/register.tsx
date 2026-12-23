import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { CodexRun } from '../types'

// Trigger: type `/codex [model] <prompt>` in the Code tab, or `/codex` alone to
// open the pane. Fallback without the mod (same call):
//   codex exec -m <model> --sandbox workspace-write --skip-git-repo-check -C <dir> "<prompt>" </dev/null
// port: wraps the OpenAI Codex CLI; to use a local model, point Codex at it
// (`codex --oss` / a model_provider in ~/.codex/config.toml), no mod change.

const PANE = 'codex'
const model = atom({ plugin: 'codex', key: 'model' } as const, '')
const models = atom({ plugin: 'codex', key: 'models' } as const, [] as string[])
const run = atom({ plugin: 'codex', key: 'run' } as const, null as CodexRun | null, {
  shape: 'run-1',
})

let stop = new AbortController()

async function loadModels($: EngineInterface) {
  const home = (await $.env.get('HOME')) ?? ''
  let list: string[] = []
  let fallback = ''
  try {
    const raw = JSON.parse(await $.fs.read(`${home}/.codex/models_cache.json`))
    const all = Array.isArray(raw) ? raw : raw.models
    list = all.filter((m: any) => m.visibility === 'list').map((m: any) => m.slug)
  } catch {}
  try {
    const cfg = await $.fs.read(`${home}/.codex/config.toml`)
    fallback = /^model\s*=\s*"([^"]+)"/m.exec(cfg)?.[1] ?? ''
  } catch {}
  if (fallback && !list.includes(fallback)) list = [fallback, ...list]
  await update($, models, () => list)
  await update($, model, cur => cur || fallback || list[0] || '')
}

async function ask($: EngineInterface, chosen: string, prompt: string) {
  stop.abort()
  stop = new AbortController()
  const signal = stop.signal
  await update($, run, () => ({ model: chosen, prompt, answer: '', status: 'running' }))
  const cwd = await $.session.cwd()
  const argv = ['codex', 'exec', '--sandbox', 'workspace-write', '--skip-git-repo-check', '-C', cwd]
  if (chosen) argv.push('-m', chosen)
  argv.push(prompt)
  let out = ''
  let err = ''
  try {
    const child = $.process.spawn({ argv, cwd, input: '' })
    for await (const piece of child) {
      // ponytail: Stop takes effect at the child's next output piece; spawn has no signal.
      if (signal.aborted) break
      if (piece.stream === 'stdout') out += piece.text
      else err += piece.text
      if (piece.stream === 'stdout') {
        await update($, run, r => (r ? { ...r, answer: out } : r))
      }
    }
    const end = await child.result
    if (signal.aborted) return
    const isOk = end.code === 0
    await update($, run, r =>
      r
        ? {
            ...r,
            status: isOk ? 'done' : 'failed',
            answer: isOk ? out.trim() : `${out}\n${err.split('\n').slice(-15).join('\n')}`.trim(),
          }
        : r,
    )
  } catch (x) {
    await update($, run, r => (r ? { ...r, status: 'failed', answer: String(x) } : r))
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'codex',
      description: 'Ask OpenAI Codex: /codex [model] <prompt> (opens a Codex pane)',
    })
    await loadModels($)
    return next(e)
  })

  on('command.run', { command: 'codex' }, async ($, e) => {
    await $.ui.open({ id: PANE, title: 'Codex' })
    const words = e.args.trim().split(/\s+/).filter(Boolean)
    const known = await read($, models)
    let chosen = await read($, model)
    if (words[0] && known.includes(words[0])) {
      chosen = words.shift()!
      await update($, model, () => chosen)
    }
    const prompt = words.join(' ')
    if (!prompt) return { text: `Codex pane opened (model ${chosen || 'default'}).` }
    void ask($, chosen, prompt)
    return { text: `Asking Codex ${chosen || 'default'}; answer shows in the Codex pane.` }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Select, Input, Button } = $.ui.resolve(e)
    const list = await read($, models)
    const chosen = await read($, model)
    const last = await read($, run)
    const options = (list.length ? list : [chosen || 'default']).map(m => ({ value: m, label: m }))

    return (
      <Box flexDirection="column" gap={1}>
        <Select
          key="model"
          label="Model"
          options={options}
          value={chosen || options[0]?.value}
          onSelect={v => void update($, model, () => v)}
        />
        <Input
          key="prompt"
          placeholder="Ask Codex (can edit files in this folder)"
          submitLabel="ask"
          rows={3}
          onSubmit={text => {
            if (text.trim()) void read($, model).then(m => ask($, m, text.trim()))
          }}
        />
        {last && (
          <Box flexDirection="column" gap={1}>
            <Box flexDirection="row" gap={1}>
              <Text dimColor>
                {last.model || 'default'} · {last.status}
              </Text>
              {last.status === 'running' && (
                <Button
                  onPress={() => {
                    stop.abort()
                    void update($, run, r => (r ? { ...r, status: 'failed', answer: 'Stopped.' } : r))
                  }}
                >
                  Stop
                </Button>
              )}
            </Box>
            <Text dimColor>› {last.prompt}</Text>
            <Text>{last.answer || (last.status === 'running' ? 'Working…' : '')}</Text>
          </Box>
        )}
      </Box>
    )
  })
}
