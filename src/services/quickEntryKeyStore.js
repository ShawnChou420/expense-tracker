// One-time cleanup for versions which persisted a legacy shortcut credential in Web Storage.
// The native device key now never passes through the web app. Existing shortcuts remain valid.
export function forgetQuickEntryKey() {
  try {
    globalThis.localStorage?.removeItem('expense-tracker.quick-entry-key')
  } catch {
    // Some browsers deny Web Storage altogether.
  }
}

forgetQuickEntryKey()
