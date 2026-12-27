// Tests for src/waits.ts: what a wait and a delivery look like.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { WITH_FRONT, frontWait, isDelivered, itemWait, look, sinceText, type Fronts } from './waits'

/** A timestamp of the contract for a local moment, so that no test depends on the zone it runs in. */
const stamp = (d: Date) => d.toISOString().replace(/\.\d+Z$/, 'Z')
const NOW = new Date(2026, 11, 26, 18, 0)
const TODAY = stamp(new Date(2026, 11, 26, 14, 20))
const LONG = 'a'.repeat(64)

const front = (id: string, title: string, state: string, more = {}) => ({ front: { id, title, state, ...more } })
const fronts: Fronts = [
  front('1-api', 'Billing API', 'running'),
  front('2-store', 'Store app', 'waiting', { waitsOn: 'the app store review' }),
  front('3-old', 'Old', 'waiting'),
  front(LONG, 'Long id', 'queued'),
]
const who = (waitsOn: string) => itemWait(fronts, { state: 'running', waitsOn }, '1-api')?.who

describe('sinceText', () => {
  it('is the time today, the day on another day, both local', () => {
    assert.equal(sinceText(TODAY, NOW), ' since 14:20')
    assert.equal(sinceText(stamp(new Date(2026, 11, 26, 0, 5)), NOW), ' since 00:05')
    assert.equal(sinceText(stamp(new Date(2026, 11, 24, 14, 20)), NOW), ' since Dec 24')
    assert.equal(sinceText(stamp(new Date(2025, 11, 26, 14, 20)), NOW), ' since Dec 26')
  })
  it('is empty with no real moment, and says a time to come as written', () => {
    for (const at of [undefined, '', 'soon', '2026-02-31T00:00:00Z']) assert.equal(sinceText(at, NOW), '')
    assert.equal(sinceText(stamp(new Date(2026, 11, 26, 23, 59)), NOW), ' since 23:59')
  })
})

describe('frontWait', () => {
  it('is only for a front that is waiting', () => {
    for (const state of ['queued', 'running', 'done', 'parked']) assert.equal(frontWait(fronts, { id: 'x', title: 'X', state, waitsOn: 'user' }), null, state)
  })
  it('is on the person when the file does not say on whom', () => {
    assert.deepEqual(frontWait(fronts, fronts[2].front), { yours: true, who: '', since: '' })
    assert.deepEqual(frontWait(fronts, fronts[1].front), { yours: false, who: 'for the app store review', since: '' })
  })
})

describe('itemWait', () => {
  it('says you, a front by its title, or a third party by its name', () => {
    assert.deepEqual(itemWait(fronts, { state: 'running', waitsOn: 'user' }, '1-api'), { yours: true, who: 'for you', since: '' })
    assert.deepEqual(itemWait(fronts, { state: 'queued', waitsOn: 'fronts/1-api' }, undefined), { yours: false, who: 'for Billing API', since: '' })
    assert.equal(who('CI'), 'for CI')
    assert.equal(who('fronts/9-gone'), 'for 9-gone')
    assert.equal(who(`fronts/${LONG}`), 'for Long id')
    assert.equal(who('fronts/'), 'for fronts/')
    assert.equal(who('fronts/Not an id'), 'for fronts/Not an id')
  })
  it('says since when', () => {
    const at = new Date(); at.setHours(14, 20, 0, 0)
    assert.equal(itemWait(fronts, { state: 'draft', waitsOn: 'user', waitsSince: stamp(at) }, '1-api')?.since, ' since 14:20')
  })
  it('cuts the name of a third party at 60 characters, never inside one', () => {
    assert.equal(who('x'.repeat(60)), `for ${'x'.repeat(60)}`)
    assert.equal(who('x'.repeat(61)), `for ${'x'.repeat(59)}\u2026`)
    assert.equal(who('\u{1f4e6}'.repeat(61)), `for ${'\u{1f4e6}'.repeat(59)}\u2026`)
  })
  it('a running item waits with a front that waits, on the same person', () => {
    assert.deepEqual(itemWait(fronts, { state: 'running' }, '2-store'), { yours: false, who: WITH_FRONT, since: '' })
    assert.deepEqual(itemWait(fronts, { state: 'running' }, '3-old'), { yours: true, who: WITH_FRONT, since: '' })
    assert.equal(itemWait(fronts, { state: 'running', waitsOn: 'CI' }, '2-store')?.who, 'for CI', 'its own key wins')
  })
  it('is null for what does not wait', () => {
    assert.equal(itemWait(fronts, { state: 'running' }, '1-api'), null)
    assert.equal(itemWait(fronts, { state: 'running' }, undefined), null)
    assert.equal(itemWait(fronts, { state: 'queued' }, '2-store'), null)
    assert.equal(itemWait(fronts, { state: 'draft' }, '2-store'), null)
    for (const state of ['done', 'dropped']) assert.equal(itemWait(fronts, { state, waitsOn: 'user' }, '2-store'), null, state)
  })
})

describe('isDelivered and look', () => {
  it('delivered is what is not finished yet', () => {
    for (const state of ['queued', 'running', 'draft']) assert.equal(isDelivered({ state, delivered: 'x' }), true, state)
    for (const state of ['done', 'dropped']) assert.equal(isDelivered({ state, delivered: 'x' }), false, state)
    assert.equal(isDelivered({ state: 'running' }), false)
  })
  it('the word is waiting, the mark says whether it is on the person', () => {
    assert.deepEqual(look('running', null), { word: 'running', mark: 'running' })
    assert.deepEqual(look('running', { yours: true, who: '', since: '' }), { word: 'waiting', mark: 'waiting' })
    assert.deepEqual(look('running', { yours: false, who: 'for CI', since: '' }), { word: 'waiting', mark: 'elsewhere' })
  })
})
