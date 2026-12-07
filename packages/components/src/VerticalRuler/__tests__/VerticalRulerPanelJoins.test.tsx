import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { VerticalRulerPanel } from '../VerticalRulerPanel';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';

afterEach(cleanup);

describe('VerticalRulerPanel — a run of selected tracks wears ONE frame (2026-12-07)', () => {
  it('a row says which selected neighbours it joins, so the frame can leave those sides open', () => {
    const { container } = render(
      <ThemeProvider>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <VerticalRulerPanel
            tracks={[
              { id: 'a', height: 114, selected: true, selectionJoinsBelow: true },
              { id: 'b', height: 114, selected: true, selectionJoinsAbove: true },
              { id: 'c', height: 114 },
            ]}
            width={64}
          />
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    const rows = Array.from(container.querySelectorAll('.vertical-ruler-panel__track'));
    expect(rows).toHaveLength(3);
    expect(rows[0].classList.contains('vertical-ruler-panel__track--joins-below')).toBe(true);
    expect(rows[0].classList.contains('vertical-ruler-panel__track--joins-above')).toBe(false);
    expect(rows[1].classList.contains('vertical-ruler-panel__track--joins-above')).toBe(true);
    expect(rows[1].classList.contains('vertical-ruler-panel__track--joins-below')).toBe(false);
    expect(rows[2].className).not.toMatch(/--joins-/);
  });
});
