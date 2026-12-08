import { describe, expect, it } from 'vitest';
import { SHORTCUT_ROWS } from '../shortcutsData';

describe('the Shortcuts list', () => {
  it('lists the analyzers, unbound as in Audacity 3 (the Plot spectrum spec, section 11)', () => {
    for (const action of ['Plot spectrum', 'Spectrum analyzer']) {
      const row = SHORTCUT_ROWS.find((r) => r.action === action);
      expect(row, action).toBeDefined();
      expect(row!.shortcut).toBe('');
    }
  });

  it('every row has its own id', () => {
    const ids = SHORTCUT_ROWS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
