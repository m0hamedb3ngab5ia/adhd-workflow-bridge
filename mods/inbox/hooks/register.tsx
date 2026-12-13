import type { Register } from 'claude-code'

// Shared with ~/.claude/hooks/inbox-capture.py (Stop hook that captures plain mid-turn messages).
// Set at session.start from $INBOX_DIR or ~/Code/_work/inbox (a reload re-runs session.start).
let DIR = ''
let QUEUE = ''
let HOME = ''

// Shell output "HOME\nDIR" → both absolute, or throw. A relative or empty path would put every write
// under the session's cwd: the stray `undefined/Code/_work/inbox/` copies came from `${undefined}/Code/...`.
export function inboxDirs(out: unknown): { home: string; dir: string } {
  const [home = '', dir = ''] = String(out ?? '').split('\n')
  if (!home.startsWith('/') || !dir.startsWith('/'))
    throw new Error(`inbox: home not resolved (HOME=${JSON.stringify(home)}, dir=${JSON.stringify(dir)}); queue writes are off`)
  return { home, dir }
}

async function readQueue($: any): Promise<string> {
  if (!QUEUE) return ''
  try {
    return (await $.fs.exists(QUEUE)) ? await $.fs.read(QUEUE) : ''
  } catch {
    return ''
  }
}

const pendingCount = (q: string) => q.split('\n').filter(l => l.startsWith('- [ ] ')).length

async function appendItem($: any, source: string, text: string): Promise<string> {
  const id = Math.random().toString(16).slice(2, 10)
  const d = new Date(); const stamp = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ')
  const where = (await $.session.cwd()).split('/').filter(Boolean).pop() ?? '?'
  if (!QUEUE) throw new Error('inbox: queue path not resolved; nothing written')
  const q = await readQueue($)
  const line = `- [ ] ${id} | ${stamp} | ${where} | ${source} | ${text.replace(/\s+/g, ' ').slice(0, 300)}`
  await $.fs.write(QUEUE, (q && !q.endsWith('\n') ? q + '\n' : q) + line + '\n')
  return id
}

async function dispatch($: any, raw: string): Promise<string> {
    const text = raw.trim()
    if (!text) return 'Usage: /task <what to do>'

    // Write first so a failed start never loses the item.
    let id: string
    try {
      id = await appendItem($, '/task', text)
    } catch (err: any) {
      return `Not queued: ${err?.message ?? err}`
    }

    // "↳ " marks a worker on the phone's session list; the type tag is dropped so the ~25 visible chars
    // carry the task. Same rule as ~/.claude/hooks/session-title-prefix.py (which may not see mod calls).
    const task = text.replace(/^\s*(do|test|wait|remind|idea)\s*:\s*/i, '')
    const title = '↳ ' + (task.length > 55 ? task.slice(0, 55) + '…' : task)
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

// Second brain: things to remember later (not separate work to start now) go to the queue with a type.
const REMEMBER = /\b(remember to|remind me|don'?t (let me )?forget|(need|have) to test|test (this|that|it) (later|tomorrow)|waiting (on|for)|blocked on|follow up|circle back|at some point|later i (want|need)|idea:|to-?do)\b/i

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
      stale = (await $.process.run([`${HOME}/.claude/bin/voice-measure`, '--stale'])).exitCode === 3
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
    // hookEnv() carries only CLAUDE_* names, not HOME or INBOX_DIR: ask a shell.
    const sh = await $.process.run(['/bin/sh', '-c', 'printf "%s\\n%s" "$HOME" "${INBOX_DIR:-$HOME/Code/_work/inbox}"'])
    try {
      ;({ home: HOME, dir: DIR } = inboxDirs(sh?.stdout))
      QUEUE = `${DIR}/queue.md`
    } catch (err: any) {
      // Fail loudly, never fall back to a relative path.
      HOME = DIR = QUEUE = ''
      $.ui.toast(String(err?.message ?? err))
    }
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
    await $.tool.register({
      name: 'remember',
      description: 'Save one thing the user wants remembered (not started now) to the inbox queue: a test to run, an approval or reply they wait on, a dated reminder, a follow-up, an idea, life admin. Text starts with a type: "do:", "test:", "wait:", "remind:" or "idea:"; add "@YYYY-MM-DD" when it has a date and "@<repo>" when it belongs to one. One call per item.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
      isDeferred: false,
    })
    return next(e)
  })

  on('command.run', { command: 'task' }, async ($, e) => ({ text: await dispatch($, e.args) }))

  // Same path as /task, callable by Claude (for testing and for dispatching from a chat).
  on('tool.run', { tool: 'mcp__inbox__task' } as any, async ($, e: any) => ({ result: await dispatch($, String(e.input?.text ?? e.text ?? '')) }))

  on('tool.run', { tool: 'mcp__inbox__remember' } as any, async ($, e: any) => {
    const text = String(e.input?.text ?? e.text ?? '').trim()
    if (!/^(do|test|wait|remind|idea):/i.test(text)) return { result: 'Start the text with do:, test:, wait:, remind: or idea:' }
    try {
      return { result: `Saved as ${await appendItem($, 'remember', text)} in ${QUEUE}` }
    } catch (err: any) {
      return { result: `Not saved: ${err?.message ?? err}` }
    }
  })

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
    if (REMEMBER.test(e.text))
      notes.push('[inbox: this holds something to remember (a test, approval, reminder, follow-up, idea). Save each with mcp__inbox__remember (type prefix, @date if dated), say so in one line, then carry on.]')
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
