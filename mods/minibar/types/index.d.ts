export type Chip = {
  id: string
  title: string
  state: string // needs_input | failed | working | unread | idle | ''
  col: number // where the pane was, 0-based
  row: number
  isOpen: boolean // on screen now, opened from a chip here, so this chat may close it
}

declare module 'claude-code' {
  interface PluginState {
    minibar: { chips: Chip[]; opened: string[]; error: string }
  }
}
