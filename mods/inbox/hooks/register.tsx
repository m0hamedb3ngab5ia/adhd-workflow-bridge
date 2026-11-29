import type { Register } from 'claude-code'

// Shared with ~/.claude/hooks/inbox-capture.py (Stop hook that captures plain mid-turn messages).
// Set at session.start from $INBOX_DIR or ~/Code/_work/inbox (a reload re-runs session.start).
let DIR = ''
let QUEUE = ''

async function readQueue($: any): Promise<string> {
  try {
    return (await $.fs.exists(QUEUE)) ? await $.fs.read(QUEUE) : ''
  } catch {
    return ''
  }
}

const pendingCount = (q: string) => q.split('\n').filter(l => l.startsWith('- [ ] ')).length

async function dispatch($: any, raw: string): Promise<string> {
    const text = raw.trim()
    if (!text) return 'Usage: /task <what to do>'

    // Write first so a failed start never loses the item.
    const id = Math.random().toString(16).slice(2, 10)
    const d = new Date(); const stamp = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ')
    const where = (await $.session.cwd()).split('/').filter(Boolean).pop() ?? '?'
    const line = `- [ ] ${id} | ${stamp} | ${where} | /task | ${text.replace(/\s+/g, ' ').slice(0, 300)}`
    const q = await readQueue($)
    await $.fs.write(QUEUE, (q && !q.endsWith('\n') ? q + '\n' : q) + line + '\n')

    const title = text.length > 55 ? text.slice(0, 55) + '…' : text
    try {
      const r: any = await $.tool.call({
        tool: 'mcp__ccd_session__start_session',
        initiation: 'user_asked',
        context: 'fresh',
        title,
        prompt: `${text}\n\nWhen done, tick \`- [ ] ${id}\` to \`- [x]\` in \`${QUEUE}\`.`,
        background:
          'The user sent this with /task from another session (often from their phone over Remote Control) ' +
          'so it runs here instead of bloating that chat. Image paths under ~/.claude/uploads are their screenshots: Read them. ' +
          'Follow ~/.claude/CLAUDE.md and the repo CLAUDE.md.',
      } as any)
      if (r?.deny || r?.isError) throw new Error(r.deny ?? r.text ?? 'refused')
      await $.fs.write(QUEUE, (await readQueue($)).replace(`- [ ] ${id} |`, `- [~] ${id} |`))
      return `Started a session for: ${title} (queue id ${id})`
    } catch (err: any) {
      return `Queued as ${id}, but could not start a session: ${String(err?.message ?? err).slice(0, 200)}`
    }
  }

// Voice: the user never has to remember the `voice` skill. A note fires when a message asks for
// text the user will send as themselves, or carries their edit of a draft. False positives cost one line.
const DRAFT = /\b(draft|write|compose|reply|respond|answer|send|rewrite|word)\b[\s\S]{0,80}\b(e-?mails?|dms?|messages?|notes?|replies|reply|posts?|letters?|linkedin|slack|texts?|comments?|bio|tweets?|threads?|intro|follow-?up)\b/i
const NOT_PROSE = /\b(commit|pull request|PR description|docstring|readme|function|unit test|code comment|log message|error message)\b/i
const EDIT = /\b(my version|i (changed|edited|rewrote|tweaked|sent)( it)?|here'?s (how i|what i)|what i actually sent|sent this instead|too (formal|stiff|wordy|casual)|(doesn'?t|does not) sound like me|sound more like me|in my voice)\b/i

async function voiceNotes($: any, text: string): Promise<string[]> {
  const out: string[] = []
  if (EDIT.test(text)) out.push('[voice: this looks like the user editing a draft or its tone. Follow the voice skill, Edit section: save the before/after pair, name the differences.]')
  if (DRAFT.test(text) && !NOT_PROSE.test(text)) {
    let stale = false
    try {
      const env = await $.process.hookEnv()
      stale = (await $.process.run([`${env.HOME}/.claude/bin/voice-measure`, '--stale'])).exitCode === 3
    } catch {}
    out.push(
      '[voice: if this asks for text the user will send as themselves, follow the voice skill (Draft section: read ~/.claude/voice/style.md, check with voice-measure).' +
        (stale ? ' Samples or edits changed since the last learn: run its Learn section first.' : '') +
        ']',
    )
  }
  return out
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const env = await $.process.hookEnv()
    DIR = env.INBOX_DIR || `${env.HOME}/Code/_work/inbox`
    QUEUE = `${DIR}/queue.md`
    await $.command.register({
      name: 'task',
      description: 'Spin a task into its own new session without stopping this one',
      argumentHint: '<what to do; screenshot paths ok>',
      immediate: true,
    })
    await $.tool.register({
      name: 'task',
      description: 'Spin separate work (a new bug, screenshot, idea the user sent mid-task) into its own new session without stopping the current task. Queues it first. Input: a self-contained brief incl. image paths.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
      isDeferred: false,
    })
    return next(e)
  })

  on('command.run', { command: 'task' }, async ($, e) => ({ text: await dispatch($, e.args) }))

  // Same path as /task, callable by Claude (for testing and for dispatching from a chat).
  on('tool.run', { tool: 'mcp__inbox__task' } as any, async ($, e: any) => ({ result: await dispatch($, String(e.input?.text ?? e.text ?? '')) }))

  // Auto-triage: the user never has to remember /task. A message that lands in a running turn
  // gets a note so Claude decides on arrival (not at Stop) whether to spin it off.
  // ponytail: module variable resets on mod reload mid-turn (one message untagged); Stop hook is the backstop.
  let running = false
  on('turn.start', ($, e, next) => { running = true; return next(e) })
  on('turn.complete', ($, e, next) => { running = false; return next(e) })
  on('prompt.submit', async ($, e, next) => {
    const log = `${DIR}/arrivals.log`
    if (DIR) try {
      const prev = (await $.fs.exists(log)) ? await $.fs.read(log) : ''
      await $.fs.write(log, prev + `${new Date().toISOString()} running=${running} meta=${!!e.isMeta} cmd=${!!e.command} ${e.text.slice(0, 60).replace(/\s+/g, ' ')}\n`)
    } catch {}
    if (e.command || e.isMeta || e.text.trimStart().startsWith('<')) return next(e)
    const notes: string[] = []
    if (running)
      notes.push(
        '[inbox: this arrived mid-turn. Decide now, in one line to the user: if it corrects or adds to the current task, fold it in; ' +
          'if it is separate work (a new bug, screenshot, idea), call mcp__inbox__task with a self-contained brief (include any image paths) and keep going on the current task.]',
      )
    notes.push(...(await voiceNotes($, e.text)))
    return notes.length ? next({ ...e, text: `${e.text}\n\n${notes.join('\n')}` }) : next(e)
  })

  // Band above the prompt: pending inbox items, so nothing is out of sight.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const n = pendingCount(await readQueue($))
    if (n === 0) return next(e)
    const { Text } = $.ui.resolve(e)
    return <Text dimColor>Inbox: {n} pending in ~/Code/_work/inbox/queue.md</Text>
  })
}
