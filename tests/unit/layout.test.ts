// The layout model: which of the three layouts a viewport gets. The sizes are the ones the game is
// really shown at: phones, Reddit's desktop pop-up (about 717x640), a tablet, a laptop, full screen.
import { describe, expect, it } from 'vitest';
import { layoutMode, PHONE_MAX_WIDTH, uiScale, WIDE_MIN_HEIGHT, WIDE_MIN_WIDTH } from '../../src/client/layout';

describe('layoutMode', () => {
  it('gives a portrait phone the phone layout', () => {
    expect(layoutMode(390, 844)).toBe('phone');
    expect(layoutMode(360, 640)).toBe('phone');
    expect(layoutMode(430, 932)).toBe('phone');
  });

  it("gives Reddit's desktop pop-up the compact layout, not the wide one", () => {
    expect(layoutMode(717, 640)).toBe('compact');
    expect(layoutMode(700, 640)).toBe('compact');
    expect(layoutMode(999, 640)).toBe('compact');
  });

  it('gives a tablet and a phone on its side the compact layout', () => {
    expect(layoutMode(768, 1024)).toBe('compact');
    expect(layoutMode(844, 390)).toBe('compact');
    // Narrow but wider than tall: a phone column would be cut off at the foot.
    expect(layoutMode(640, 360)).toBe('compact');
  });

  it('gives a laptop and full screen the wide layout', () => {
    expect(layoutMode(1024, 768)).toBe('wide');
    expect(layoutMode(1280, 800)).toBe('wide');
    expect(layoutMode(1920, 1080)).toBe('wide');
  });

  it('keeps a wide but short window compact: side-by-side columns need the height', () => {
    expect(layoutMode(1280, 599)).toBe('compact');
    expect(layoutMode(1280, 600)).toBe('wide');
  });

  it('switches exactly at its named edges', () => {
    expect(layoutMode(PHONE_MAX_WIDTH - 1, 900)).toBe('phone');
    expect(layoutMode(PHONE_MAX_WIDTH, 900)).toBe('compact');
    expect(layoutMode(WIDE_MIN_WIDTH - 1, WIDE_MIN_HEIGHT)).toBe('compact');
    expect(layoutMode(WIDE_MIN_WIDTH, WIDE_MIN_HEIGHT)).toBe('wide');
  });
});

describe('uiScale', () => {
  it('keeps phones and the pop-up at their own size', () => {
    expect(uiScale(390, 844)).toBe(1);
    expect(uiScale(320, 480)).toBe(1);
    expect(uiScale(717, 640)).toBe(1);
    expect(uiScale(552, 512)).toBe(1);
  });

  it('enlarges a big window by its smaller side against the 717x640 pop-up', () => {
    expect(uiScale(1280, 800)).toBe(1.25);
    expect(uiScale(768, 1024)).toBe(1.071);
  });

  it('stops at 1.6, where full HD lands', () => {
    expect(uiScale(1920, 1080)).toBe(1.6);
    expect(uiScale(3840, 2160)).toBe(1.6);
  });
});
