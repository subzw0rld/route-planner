import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('App Favicon Assets', () => {
  const appDir = __dirname;

  it('provides a theme-matched vector icon.svg', () => {
    const svgPath = path.join(appDir, 'icon.svg');
    expect(fs.existsSync(svgPath)).toBe(true);

    const svg = fs.readFileSync(svgPath, 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain('viewBox="0 0 64 64"');
    expect(svg).toContain('#0d9488');
    expect(svg).toContain('#14b8a6');
    expect(svg).toContain('#0284c7');
  });

  it('provides a valid multi-resolution favicon.ico', () => {
    const icoPath = path.join(appDir, 'favicon.ico');
    expect(fs.existsSync(icoPath)).toBe(true);

    const buf = fs.readFileSync(icoPath);
    expect(buf.length).toBeGreaterThan(64);
    // ICO magic header: 00 00 01 00
    expect(buf.subarray(0, 4)).toEqual(Buffer.from([0x00, 0x00, 0x01, 0x00]));
  });

  it('provides a valid PNG apple-icon.png', () => {
    const pngPath = path.join(appDir, 'apple-icon.png');
    expect(fs.existsSync(pngPath)).toBe(true);

    const buf = fs.readFileSync(pngPath);
    expect(buf.length).toBeGreaterThan(100);
    // PNG magic header: 89 50 4E 47
    expect(buf.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });
});
