import { describe, expect, it } from 'vitest'
import { clientIp } from './http.js'

const req = (headers: Record<string, string>) => new Request('https://x.test/api/token', { headers })

describe('clientIp', () => {
  it('on Vercel trusts the headers Vercel sets', () => {
    expect(clientIp(req({ 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' }), {})).toBe('1.1.1.1')
    expect(clientIp(req({ 'x-forwarded-for': '2.2.2.2, 3.3.3.3' }), {})).toBe('2.2.2.2')
  })

  it('on Cloud Run takes only the address Google appended, so a forged header changes nothing', () => {
    const run = { K_SERVICE: 'masha7000' }
    expect(clientIp(req({ 'x-forwarded-for': '9.9.9.9' }), run)).toBe('9.9.9.9')
    expect(clientIp(req({ 'x-real-ip': '6.6.6.6', 'x-forwarded-for': '6.6.6.6, 9.9.9.9' }), run)).toBe('9.9.9.9')
    expect(clientIp(req({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8, 9.9.9.9' }), run)).toBe('9.9.9.9')
    expect(clientIp(req({}), run)).toBe('unknown')
  })
})
