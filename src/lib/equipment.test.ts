import { describe, expect, it } from 'vitest'
import { blankItem, cleanItem, EQUIPMENT_TYPES, filterItems, hasSamples, inspectionLate, itemError, normalizeEquipment, SAMPLE_COUNT, sampleItems, withoutSamples } from './equipment'
import { makeBackup, parseBackup } from './backup'

const TODAY = '2026-12-19'
const mine = { ...blankItem('mine-1'), name: 'מסור', type: 'tools' }

describe('equipment', () => {
  it('needs a name and a whole quantity of one or more', () => {
    expect(itemError({ ...mine, name: '' })).not.toBeNull()
    expect(itemError({ ...mine, quantity: 0 })).not.toBeNull()
    expect(itemError({ ...mine, quantity: 1.5 })).not.toBeNull()
    expect(itemError({ ...mine, quantity: NaN })).not.toBeNull()
    expect(itemError({ ...mine, lastCheck: '2026-02-31' })).not.toBeNull()
    expect(itemError(cleanItem({ ...mine, name: '  מסור  ' }))).toBeNull()
  })

  it('marks an inspection older than a year, or never done, as late', () => {
    expect(inspectionLate({ lastCheck: '2025-12-19' }, TODAY)).toBe(false)
    expect(inspectionLate({ lastCheck: '2025-12-18' }, TODAY)).toBe(true)
    expect(inspectionLate({ lastCheck: '' }, TODAY)).toBe(true)
  })

  it('has 20 example items of known types, and deleting them leaves the manager\'s own', () => {
    const samples = sampleItems(TODAY)
    expect(samples).toHaveLength(20)
    expect(SAMPLE_COUNT).toBe(20)
    expect(samples.every((s) => EQUIPMENT_TYPES.includes(s.type as never) && itemError(s) === null)).toBe(true)
    expect(new Set(samples.map((s) => s.id)).size).toBe(20)
    expect(samples.some((s) => inspectionLate(s, TODAY))).toBe(true) // so the late mark has something to show
    const all = [mine, ...samples]
    expect(hasSamples(all)).toBe(true)
    expect(withoutSamples(all)).toEqual([mine])
    expect(hasSamples(withoutSamples(all))).toBe(false)
  })

  it('searches name, model, place and type, and filters by type', () => {
    const list = sampleItems(TODAY)
    expect(filterItems(list, 'vertex', '').map((e) => e.model)).toEqual(['Petzl Vertex Vent'])
    expect(filterItems(list, '', 'helmet')).toHaveLength(2)
    expect(filterItems(list, 'ארון בטיחות', '').length).toBeGreaterThan(1)
    expect(filterItems(list, 'לא קיים', '')).toEqual([])
  })

  it('fills what an older file lacks', () => {
    expect(normalizeEquipment({ id: 'x' })).toMatchObject({ name: '', quantity: 1, condition: 'good', lastCheck: '' })
  })

  it('is part of the backup, and an old backup without it restores as empty', () => {
    const b = makeBackup({ equipment: [mine] })
    expect(parseBackup(JSON.stringify(b)).files.equipment).toEqual([mine])
    const old = JSON.parse(JSON.stringify(b)) as { files: Record<string, unknown> }
    delete old.files.equipment
    expect(parseBackup(JSON.stringify(old)).files.equipment).toEqual([])
  })
})
