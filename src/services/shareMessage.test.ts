import { describe, expect, it } from 'vitest'
import { shareMessage, type Plan } from './shareMessage'

const plan: Plan = {
  venueName: 'Chisel',
  when: '2026-08-01T19:00',
  attendees: 5,
  longestSec: 1560,
  link: 'https://example.com/#v=12.97,77.64,Chisel',
}

describe('shareMessage', () => {
  it('is three lines: where and when, what it costs, and one link', () => {
    expect(shareMessage(plan)).toBe([
      'Chisel, Saturday 1 August at 7:00 pm.',
      '5 of us, longest trip 26 min.',
      'https://example.com/#v=12.97,77.64,Chisel',
    ].join('\n'))
  })

  it('carries exactly one link, and it is the app', () => {
    const links = shareMessage(plan).match(/https?:\/\/\S+/g) ?? []
    expect(links).toEqual([plan.link])
    // The old message shipped a google.com/maps/dir URL per person.
    expect(shareMessage(plan)).not.toContain('google.com')
  })

  it('makes no claim about the driving until the routes have landed', () => {
    expect(shareMessage({ ...plan, longestSec: undefined })).toBe([
      'Chisel, Saturday 1 August at 7:00 pm.',
      '5 of us.',
      'https://example.com/#v=12.97,77.64,Chisel',
    ].join('\n'))
  })

  it('drops the time rather than printing a broken one', () => {
    expect(shareMessage({ ...plan, when: '2026-02-31T19:00' })).toContain('Chisel.\n')
    expect(shareMessage({ ...plan, when: '' })).not.toContain('undefined')
  })

  it('does not say five of us when there is one of you', () => {
    expect(shareMessage({ ...plan, attendees: 1 })).toContain('Just me, 26 min.')
    expect(shareMessage({ ...plan, attendees: 0 })).toBe(`Chisel, Saturday 1 August at 7:00 pm.\n${plan.link}`)
  })

  it('names a dropped pin something a person could read', () => {
    expect(shareMessage({ ...plan, venueName: '   ' })).toContain('the pin on the map,')
  })

  // Constraint, and the one place it can leave the site inside a paste. Written
  // as escapes so the repo-wide grep for the characters themselves stays empty.
  it('has no em dashes in it', () => {
    expect(shareMessage(plan)).not.toMatch(/[\u2014\u2013]/)
  })
})
