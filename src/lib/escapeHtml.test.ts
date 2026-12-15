import { describe, it, expect } from 'vitest'
import { escapeHtml } from './escapeHtml'

describe('escapeHtml', () => {
  it('neutralizes markup a member could put in their display name', () => {
    expect(escapeHtml('<a href="https://evil.example">Owner</a>')).toBe(
      '&lt;a href=&quot;https://evil.example&quot;&gt;Owner&lt;/a&gt;'
    )
  })
  it("escapes ampersands first and single quotes too", () => {
    expect(escapeHtml(`Tom & 'Jerry' &lt;`)).toBe('Tom &amp; &#39;Jerry&#39; &amp;lt;')
  })
  it('keeps a link usable inside href', () => {
    expect(escapeHtml('https://x.test/reset?token=a&callbackURL=%2F')).toBe('https://x.test/reset?token=a&amp;callbackURL=%2F')
  })
})
