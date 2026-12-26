import { describe, expect, it } from 'vitest'
import { ADMIN_ONLY_SETTINGS, canOpenSetting } from './settingsRoles'
import { isAdmin } from './google/auth'

describe('settings by role', () => {
  it('an admin opens everything; a regular manager misses only the admin-only screens', () => {
    for (const id of [...ADMIN_ONLY_SETTINGS, 'certifications', 'vehicles']) expect(canOpenSetting(id, true)).toBe(true)
    for (const id of ['access', 'api', 'backup', 'security', 'features', 'connection', 'pronunciations', 'claudeLog']) expect(canOpenSetting(id, false)).toBe(false)
    for (const id of ['certifications', 'shiftDefinitions', 'workKinds', 'departments', 'vehicles', 'dailyReport', 'language', 'account', 'guide', 'archive']) expect(canOpenSetting(id, false)).toBe(true)
  })

  it('no server answer, an older server or a signed-out dev run means admin; only an explicit false is regular', () => {
    expect(isAdmin(null)).toBe(true)
    expect(isAdmin({ email: 'a', isOwner: false, assistant: false })).toBe(true)
    expect(isAdmin({ email: 'a', isOwner: false, assistant: false, admin: false })).toBe(false)
  })
})
