import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect } from 'vitest';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';
import { PreferencesProvider, useAppearancePrefs } from '../../contexts/PreferencesContext';
import { EditingPage } from '../pages/EditingPage';
import { ShortcutsPage } from '../pages/ShortcutsPage';
import { PlaceholderPage } from '../pages/PlaceholderPage';
import { GeneralPage } from '../pages/GeneralPage';
import { AppearancePage } from '../pages/AppearancePage';
import { PluginsPage } from '../pages/PluginsPage';
import { CloudPage } from '../pages/CloudPage';
import { AudioSettingsPage } from '../pages/AudioSettingsPage';
import { PlaybackRecordingPage } from '../pages/PlaybackRecordingPage';
import { SpectralDisplayPage } from '../pages/SpectralDisplayPage';

afterEach(cleanup);

function Providers({ children }: { children: React.ReactNode }) {
  return (
    <PreferencesProvider>
      <ThemeProvider>
        <AccessibilityProfileProvider>{children}</AccessibilityProfileProvider>
      </ThemeProvider>
    </PreferencesProvider>
  );
}

describe('preferences pages render', () => {
  it('EditingPage renders', () => {
    const { container } = render(
      <Providers>
        <EditingPage />
      </Providers>
    );
    expect(container.querySelector('.preferences-page')).toBeTruthy();
  });

  it('ShortcutsPage renders', () => {
    const { container } = render(
      <Providers>
        <ShortcutsPage />
      </Providers>
    );
    expect(container.querySelector('.preferences-page')).toBeTruthy();
  });

  it('PlaceholderPage renders', () => {
    const { container } = render(
      <Providers>
        <PlaceholderPage title="Test Page" />
      </Providers>
    );
    expect(container.querySelector('.preferences-page')).toBeTruthy();
    expect(container.textContent).toContain('Test Page');
  });

  it('GeneralPage renders', () => {
    const { container } = render(
      <Providers>
        <GeneralPage />
      </Providers>
    );
    expect(container.querySelector('.preferences-page')).toBeTruthy();
  });

  it('AppearancePage renders', () => {
    const { container } = render(
      <Providers>
        <AppearancePage />
      </Providers>
    );
    expect(container.querySelector('.preferences-page')).toBeTruthy();
  });

  // 2026-12-16, "a ghost clip on each lane… Perhaps it can be a toggle in settings?"
  it('AppearancePage has the automation lanes\' ghost clips switch: on by default, and it turns the preference off', () => {
    const Reading = () => <span data-reading>{String(useAppearancePrefs().showLaneGhostClips)}</span>;
    const { container, getByLabelText } = render(
      <Providers>
        <AppearancePage />
        <Reading />
      </Providers>
    );
    const box = getByLabelText('Show clips behind automation lanes');
    expect(box.getAttribute('aria-checked')).toBe('true');
    expect(container.querySelector('[data-reading]')?.textContent).toBe('true');
    fireEvent.click(box);
    expect(container.querySelector('[data-reading]')?.textContent).toBe('false');
  });

  it('PluginsPage renders', () => {
    const { container } = render(
      <Providers>
        <PluginsPage />
      </Providers>
    );
    expect(container.querySelector('.preferences-page')).toBeTruthy();
  });

  it('CloudPage renders', () => {
    const { container } = render(
      <Providers>
        <CloudPage />
      </Providers>
    );
    expect(container.querySelector('.preferences-page')).toBeTruthy();
  });

  it('AudioSettingsPage renders', () => {
    const { container } = render(
      <Providers>
        <AudioSettingsPage />
      </Providers>
    );
    expect(container.querySelector('.preferences-page')).toBeTruthy();
  });

  it('PlaybackRecordingPage renders', () => {
    const { container } = render(
      <Providers>
        <PlaybackRecordingPage />
      </Providers>
    );
    expect(container.querySelector('.preferences-page')).toBeTruthy();
  });

  it('SpectralDisplayPage renders', () => {
    const { container } = render(
      <Providers>
        <SpectralDisplayPage />
      </Providers>
    );
    expect(container.querySelector('.preferences-page')).toBeTruthy();
  });
});
