import { describe, it, expect } from 'vitest';
import { richToHtml, sanitizeRichHtml } from '../src/lib/richText.js';

describe('formatted text for circulars', () => {
  it('keeps formatting and removes anything that can run code', () => {
    const dirty =
      '<h3>Skills</h3><p onclick="steal()"><strong>Node</strong> and <em>SQL</em></p>' +
      '<ul><li>One</li></ul><script>alert(1)</script><img src=x onerror=alert(1)>' +
      '<a href="javascript:alert(1)">bad</a> <a href="https://saf.test/x" style="color:red">good</a>';
    const clean = sanitizeRichHtml(dirty);
    expect(clean).toContain('<strong>Node</strong>');
    expect(clean).toContain('<ul><li>One</li></ul>');
    expect(clean).not.toMatch(/script|onclick|onerror|<img|javascript:|style=/i);
    expect(clean).toContain('href="https://saf.test/x"');
    expect(clean).toContain('rel="noopener noreferrer nofollow"');
    expect(clean).toContain('target="_blank"');
  });

  it('older plain-text descriptions become a bullet list, with the text escaped', () => {
    expect(richToHtml('BSc in CSE\n\n  3 years of <b>Node</b> & more ')).toBe(
      '<ul><li>BSc in CSE</li><li>3 years of &lt;b&gt;Node&lt;/b&gt; &amp; more</li></ul>',
    );
    expect(richToHtml('')).toBe('');
    expect(richToHtml(null)).toBe('');
  });

  it('stored HTML is cleaned again on the way out', () => {
    expect(richToHtml('<p>Hi</p><script>x()</script>')).toBe('<p>Hi</p>');
  });
});
