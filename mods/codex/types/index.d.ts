export type CodexRun = {
  model: string
  prompt: string
  answer: string
  status: string // running | done | failed
}

declare module 'claude-code' {
  interface PluginState {
    codex: { model: string; models: string[]; run: Shaped<CodexRun | null> }
  }
}
