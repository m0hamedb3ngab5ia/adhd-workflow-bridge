export type RecentRow = {
  id: string
  title: string
  state: string // needs_input | failed | working | unread | idle | ''
  section: string // sidebar section name, '' when ungrouped
  at: string // lastActivityAt ISO
  link: string // claude:// deep link, '' when app links are off
}

declare module 'claude-code' {
  interface PluginState {
    recent: { rows: RecentRow[]; error: string }
  }
}
