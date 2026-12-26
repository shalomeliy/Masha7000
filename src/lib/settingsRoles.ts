// Roles: which settings only an admin sees (the owner, a customer team's owner, and the managers the owner
// did not mark regular). Everything not listed here is open to every manager. Change the split here, in one
// place. The server enforces what matters (api/_lib/routes/owner.ts); this hides the rest from the screen,
// the search and Shali's "open that screen".
export const ADMIN_ONLY_SETTINGS: readonly string[] = [
  'features', // which screens the team sees
  'access', // who may sign in, and their roles
  'security', // two-step codes and the security log
  'backup', // download and restore everything
  'connection', // the Google round trip check
  'api', // keys for other systems
  'pronunciations', // advanced voice assistant training
  'claudeLog', // what went to Claude
]

export const canOpenSetting = (id: string, admin: boolean) => admin || !ADMIN_ONLY_SETTINGS.includes(id)
