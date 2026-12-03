import { describe, expect, it } from 'vitest'
import { mainScript } from './newVersion'

describe('new version check', () => {
  it("reads the main script's name from the served page", () => {
    expect(mainScript('<head><script type="module" crossorigin src="/assets/index-CU3lP_Ap.js"></script></head>')).toBe('/assets/index-CU3lP_Ap.js')
    expect(mainScript('<script src="/boot-watch.js"></script><script src="/assets/index-X.js" type="module"></script>')).toBe('/assets/index-X.js')
    expect(mainScript('<html>no app</html>')).toBeNull()
  })
})
