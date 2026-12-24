import { describe, expect, it } from 'vitest'
import { checkRelease, planRelease } from '../scripts/release'

describe('checkRelease', () => {
  it('publishes a stable version as latest', () => {
    expect(checkRelease('0.2.0', '0.1.0')).toEqual({ version: '0.2.0', distTag: 'latest' })
    expect(checkRelease('1.0.0', null)).toEqual({ version: '1.0.0', distTag: 'latest' })
  })

  it('compares versions numerically, not as strings', () => {
    expect(checkRelease('0.10.0', '0.9.3').distTag).toBe('latest')
  })

  it('publishes prereleases under their identifier, never latest', () => {
    expect(checkRelease('0.2.0-beta.1', '0.1.0').distTag).toBe('beta')
    expect(checkRelease('1.0.0-RC.2', '0.1.0').distTag).toBe('rc')
    expect(checkRelease('1.0.0-0', '0.1.0').distTag).toBe('next')
  })

  it('rejects versions that are not semver', () => {
    for (const version of ['v0.2.0', '0.2', '01.2.3', '0.2.0+build.1', '0.2.0-', 'release-0.2.0', '0.2.0-beta..1']) {
      expect(() => checkRelease(version, null), version).toThrow()
    }
  })

  it('rejects a stable version that would move latest backwards or repeat it', () => {
    expect(() => checkRelease('0.1.0', '0.1.0')).toThrow(/latest/)
    expect(() => checkRelease('0.0.9', '0.1.0')).toThrow(/latest/)
  })
})

describe('planRelease', () => {
  const state = { version: '0.8.0', head: 'head', tagExists: false, publishedFrom: null, latest: '0.7.0' }

  it('publishes a version that npm does not have yet', () => {
    expect(planRelease(state)).toEqual({ action: 'publish', commit: 'head', distTag: 'latest' })
    expect(planRelease({ ...state, version: '0.8.0-beta.1' })).toEqual({ action: 'publish', commit: 'head', distTag: 'beta' })
  })

  it('does nothing when the version is already tagged', () => {
    expect(planRelease({ ...state, tagExists: true, publishedFrom: 'released', latest: '0.8.0' })).toEqual({ action: 'none' })
  })

  it('tags the commit npm was published from, not the current one, when only the tag is missing', () => {
    expect(planRelease({ ...state, publishedFrom: 'released', latest: '0.8.0' })).toEqual({ action: 'tag', commit: 'released' })
  })

  it('refuses to publish a version older than latest', () => {
    expect(() => planRelease({ ...state, version: '0.6.9' })).toThrow(/latest/)
  })
})
