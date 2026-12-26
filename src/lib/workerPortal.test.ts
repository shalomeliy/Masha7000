import { describe, expect, it } from 'vitest'
import { portalCodeOf, portalUrl } from './workerPortal'

describe('worker portal link', () => {
  it('reads the code only from /w/<code>', () => {
    expect(portalCodeOf('/w/AbC123xyz_-9')).toBe('AbC123xyz_-9')
    expect(portalCodeOf('/w/AbC123xyz_-9/')).toBe('AbC123xyz_-9')
    for (const p of ['/w/', '/w/short', '/calendar/AbC123xyz_-9', '/w/AbC123xyz/extra', '/']) expect(portalCodeOf(p)).toBeNull()
  })

  it('builds the link the manager sends', () => {
    expect(portalUrl('AbC123xyz', 'https://app.test')).toBe('https://app.test/w/AbC123xyz')
  })
})
