# minibar

Claude desktop mod: closing a split pane minimizes it. Its session becomes a chip in a row above the prompt of
every chat on screen that has the mod. The chip shows live status (🔵 working, 🟡 needs you, 🟢 finished, 🔴 failed;
idle keeps the light in the title). Click the chip to bring the pane back; × drops the chip.

Trigger: none to remember. Close a pane with its own close button.

Limits (app, not mod): mods cannot draw at the top of the window; the app chooses which column a restored pane
lands in; a mod cannot close a pane you arranged. Chips are noticed by a chat still on screen, within 4 seconds.

port: desktop app only; panes exist nowhere else.

Check: `claude plugin test <this folder>`.
