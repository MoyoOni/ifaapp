import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

// Full-screen fixed overlays inside a `space-y-*` stack inherited its margin-top and started 32px down, leaving an
// undimmed strip across the top of the page (forum tour, November 2026). index.css zeroes their margins; keep it.
describe('fixed full-screen overlays', () => {
  it('index.css removes margins from .fixed.inset-0 with enough priority to beat space-y-*', () => {
    const css = fs.readFileSync(path.join(__dirname, 'index.css'), 'utf8');
    expect(css).toMatch(/\.fixed\.inset-0\s*\{\s*margin:\s*0\s*!important;\s*\}/);
  });
});
