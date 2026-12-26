export type Chip = {
  id: string
  title: string
  state: string // needs_input | failed | working | unread | idle | ''
  col: number // where the pane was, 0-based
  row: number
}

declare module 'claude-code' {
  interface PluginState {
    minibar: { chips: Chip[]; error: string }
  }
}
