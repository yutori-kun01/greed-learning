import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { stagingConfig } from './make-staging-config.mjs'

const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')
const ID = '11111111-2222-3333-4444-555555555555'

describe('stagingConfig', () => {
  it('points every resource at its staging twin', () => {
    const out = stagingConfig(toml, ID)
    expect(out).toContain('name = "greed-learning-staging"')
    expect(out).toContain('database_name = "greed-learning-staging-db"')
    expect(out).toContain(`database_id = "${ID}"`)
    expect(out).toContain('bucket_name = "greed-learning-staging-assets"')
    expect(out).not.toMatch(/database_id = "295a88a0/)
  })

  it('refuses a malformed database id', () => {
    expect(() => stagingConfig(toml, 'nope')).toThrow()
  })
})
