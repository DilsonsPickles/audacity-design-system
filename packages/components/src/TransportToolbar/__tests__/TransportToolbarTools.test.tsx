import React from 'react';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { TransportToolbar, TransportTools, useTransportTools, transportToolMeta, type TransportToolbarProps, type Workspace } from '../TransportToolbar';
import { ToolbarDock } from '../../ToolbarDock';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';

afterEach(cleanup);

const noop = () => {};
const propsFor = (workspace: Workspace, hiddenTools: string[]): TransportToolbarProps => ({
  activeMenuItem: 'project',
  workspace,
  hiddenTools,
  isPlaying: false,
  isRecording: false,
  onPlay: noop,
  onStop: noop,
  onRecord: noop,
  loopRegionEnabled: false,
  loopRegionStart: null,
  loopRegionEnd: null,
  setLoopRegionEnabled: noop,
  setLoopRegionStart: noop,
  setLoopRegionEnd: noop,
  timeSelection: null,
  bpm: 120,
  onBpmChange: noop,
  beatsPerMeasure: 4,
  envelopeMode: false,
  spectrogramMode: false,
  onToggleEnvelope: noop,
  onToggleSpectrogram: noop,
  onZoomIn: noop,
  onZoomOut: noop,
  onZoomToSelection: noop,
  onZoomToFitProject: noop,
  onZoomToggle: noop,
  currentTime: 0,
  timeCodeFormat: 'mm:ss+milliseconds',
  onTimeCodeChange: noop,
  onTimeCodeFormatChange: noop,
  onShareClick: noop,
  onExportAudioClick: noop,
  onExportLoopRegionClick: noop,
});

const renderToolbar = (workspace: Workspace, hiddenTools: string[], extra: Partial<TransportToolbarProps> = {}) => render(
  <ThemeProvider>
    <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
      <TransportToolbar {...propsFor(workspace, hiddenTools)} {...extra} />
    </AccessibilityProfileProvider>
  </ThemeProvider>,
);

describe('BPM is a Customise-toolbar tool in every workspace (2026-11-04)', () => {
  it.each(['classic', 'spectral-editing', 'modern', 'music'] as Workspace[])('%s: shown when its row is on', (workspace) => {
    const { container } = renderToolbar(workspace, []);
    expect(container.querySelector('[aria-label="Tempo options"]')).toBeTruthy();
  });

  it.each(['classic', 'music'] as Workspace[])('%s: gone when its row is off', (workspace) => {
    const { container } = renderToolbar(workspace, ['bpm']);
    expect(container.querySelector('[aria-label="Tempo options"]')).toBeNull();
  });
});

describe('time signature is a Customise-toolbar tool in every workspace (2026-11-04)', () => {
  it.each(['classic', 'spectral-editing', 'modern', 'music'] as Workspace[])('%s: shown when its row is on', (workspace) => {
    const { container } = renderToolbar(workspace, []);
    expect(container.querySelector('[aria-label="Time signature"]')).toBeTruthy();
  });

  it('gone when its row is off', () => {
    const { container } = renderToolbar('music', ['time-signature']);
    expect(container.querySelector('[aria-label="Time signature"]')).toBeNull();
  });
});

describe('the microphone button opens the Microphone level flyout (2026-11-04)', () => {
  it('a press opens it and asks the host to open the mic; a second press closes it', () => {
    const onMicrophoneLevelsOpen = vi.fn();
    const { container } = renderToolbar('classic', [], { onMicrophoneLevelsOpen });
    const button = container.querySelector('button[aria-label="Microphone level"]') as HTMLElement;
    fireEvent.click(button);
    expect(document.querySelector('.microphone-level-flyout')).toBeTruthy();
    expect(onMicrophoneLevelsOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(button);
    expect(document.querySelector('.microphone-level-flyout')).toBeNull();
  });
});

describe('a right-click on the microphone button is the recording meter\'s dock menu (2026-11-04)', () => {
  it('offers "Meter in flyout" / "Horizontal meter" / "Vertical meter", the current one checked, and reports the pick', () => {
    const onRecordingMeterOrientationChange = vi.fn();
    const { container } = renderToolbar('classic', [], { recordingMeterOrientation: 'flyout', onRecordingMeterOrientationChange });
    const button = container.querySelector('button[aria-label="Microphone level"]') as HTMLElement;
    fireEvent.contextMenu(button, { clientX: 300, clientY: 40 });
    // The press's flyout is not what opened
    expect(document.querySelector('.microphone-level-flyout')).toBeNull();
    const items = Array.from(document.querySelectorAll('[role="menuitem"], .context-menu-item'))
      .filter((el) => /Meter in flyout|Horizontal meter|Vertical meter/.test(el.textContent ?? ''));
    expect(items.length).toBe(3);
    const horizontal = items.find((el) => el.textContent?.includes('Horizontal meter')) as HTMLElement;
    fireEvent.click(horizontal);
    expect(onRecordingMeterOrientationChange).toHaveBeenCalledWith('horizontal');
  });
});

describe('opening one toolbar meter flyout closes the other (2026-11-09)', () => {
  it('opening the playback flyout closes the mic flyout, and vice versa', () => {
    const { container } = renderToolbar('classic', []);
    const micButton = container.querySelector('button[aria-label="Microphone level"]') as HTMLElement;
    const volButton = container.querySelector('button[aria-label="Playback volume settings"]') as HTMLElement;

    fireEvent.click(micButton);
    expect(document.querySelector('.microphone-level-flyout')).toBeTruthy();
    expect(document.querySelector('.playback-meter-flyout')).toBeNull();

    fireEvent.click(volButton);
    expect(document.querySelector('.microphone-level-flyout')).toBeNull();
    expect(document.querySelector('.playback-meter-flyout')).toBeTruthy();

    fireEvent.click(micButton);
    expect(document.querySelector('.playback-meter-flyout')).toBeNull();
    expect(document.querySelector('.microphone-level-flyout')).toBeTruthy();
  });
});

describe('the recording meter shows on the toolbar when horizontal (2026-11-09)', () => {
  it('renders the Microphone meter beside the button only when orientation is horizontal', () => {
    const flyoutToolbar = renderToolbar('classic', [], { recordingMeterOrientation: 'flyout' });
    expect(flyoutToolbar.container.querySelector('[aria-label="Microphone meter"]')).toBeNull();
    cleanup();
    const horizontalToolbar = renderToolbar('classic', [], { recordingMeterOrientation: 'horizontal' });
    expect(horizontalToolbar.container.querySelector('[aria-label="Microphone meter"]')).toBeTruthy();
  });

  it('hides with its button when the microphone-levels tool is off', () => {
    const { container } = renderToolbar('classic', ['microphone-levels'], { recordingMeterOrientation: 'horizontal' });
    expect(container.querySelector('button[aria-label="Microphone level"]')).toBeNull();
    expect(container.querySelector('[aria-label="Microphone meter"]')).toBeNull();
  });

  it('THE METERS FOLLOW THEIR DOCK (2026-11-10): shown on the bar, a meter in a side dock is the vertical meter as it was — its own button at its head', () => {
    // A side dock drawn from the same registry
    function LeftDock() {
      const { renderTool, toolMeta } = useTransportTools();
      return <ToolbarDock region="left" rows={[[{ id: 'meters', tools: ['microphone-levels', 'playback-meter'] }]]} renderTool={renderTool} toolMeta={toolMeta} />;
    }
    const renderLeft = (extra: Partial<TransportToolbarProps>) => render(
      <ThemeProvider>
        <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
          <TransportTools {...propsFor('classic', [])} {...extra}><LeftDock /></TransportTools>
        </AccessibilityProfileProvider>
      </ThemeProvider>,
    );
    // on the bar ('horizontal' or 'vertical' alike — the dock decides): the
    // whole MasterMeterVertical, whose head buttons are the meters' buttons
    for (const orientation of ['horizontal', 'vertical'] as const) {
      const { container } = renderLeft({ recordingMeterOrientation: orientation, meterOrientation: orientation });
      const dock = container.querySelector('[data-toolbar-dock="left"]')!;
      expect(dock.querySelectorAll('.master-meter-vertical')).toHaveLength(2);
      expect(dock.querySelector('[data-docked-meter="recording"] .master-meter-vertical button[aria-label="Microphone level"]')).toBeTruthy();
      expect(dock.querySelector('[data-docked-meter="playback"] .master-meter-vertical button[aria-label="Playback volume settings"]')).toBeTruthy();
      expect(dock.querySelector('.master-meter')).toBeNull();
      // a grown tool in a column: it fills the dock as the old docked column did
      expect(dock.querySelector('[data-toolbar-tool="playback-meter"]')!.classList.contains('toolbar-dock__tool--grow')).toBe(true);
      cleanup();
    }
    // in the flyout: the buttons alone
    const { container } = renderLeft({ recordingMeterOrientation: 'flyout', meterOrientation: 'flyout' });
    expect(container.querySelector('.master-meter-vertical')).toBeNull();
    expect(container.querySelector('button[aria-label="Microphone level"]')).toBeTruthy();
  });

  it('transportToolMeta: a meter on its bar stretches in a row and grows in a column; either way a side dock takes it', () => {
    expect(transportToolMeta('playback-meter', { meterOrientation: 'horizontal' }, 'horizontal')).toMatchObject({ vertical: true, stretch: true, minSize: 156 });
    expect(transportToolMeta('playback-meter', { meterOrientation: 'horizontal' }, 'vertical')).toMatchObject({ vertical: true, grow: true, minSize: 188 });
    expect(transportToolMeta('microphone-levels', { recordingMeterOrientation: 'flyout' }, 'vertical')).toEqual({ vertical: true });
  });
});

describe('the volume button opens the Playback meter flyout (2026-11-04)', () => {
  it('a press opens it in place of the old two-item menu; a position pick reports through onMeterOrientationChange', () => {
    const onMeterOrientationChange = vi.fn();
    const { container } = renderToolbar('classic', [], { meterOrientation: 'horizontal', onMeterOrientationChange });
    const button = container.querySelector('button[aria-label="Playback volume settings"]') as HTMLElement;
    fireEvent.click(button);
    const flyout = document.querySelector('.playback-meter-flyout') as HTMLElement;
    expect(flyout).toBeTruthy();
    expect(flyout.textContent).toContain('Meter style');
    const vertical = Array.from(flyout.querySelectorAll('input[type="radio"]'))
      .find((el) => el.closest('.labeled-radio')?.textContent?.includes('Side bar (vertical)')) as HTMLElement;
    fireEvent.click(vertical);
    expect(onMeterOrientationChange).toHaveBeenCalledWith('vertical');
  });
});

describe('THE TOOLBAR\'S MIC METER READS THE MIC ITSELF (2026-12-09)', () => {
  // The level was polled every frame at the top of TransportTools, whose
  // context every dock reads — so with the recording meter on a toolbar,
  // every toolbar re-rendered every frame, for as long as the app was open.
  for (const region of ['top', 'left'] as const) {
    it(`a reading re-draws the meter, not the docks (${region} dock)`, async () => {
      let db = -50;
      const getMicrophoneLevelDb = vi.fn(() => { db = db >= -10 ? -50 : db + 1; return db; });
      let dockRenders = 0;
      function Dock() {
        const { renderTool, toolMeta } = useTransportTools();
        dockRenders++;
        return <ToolbarDock region={region} rows={[[{ id: 'meters', tools: ['microphone-levels'] }]]} renderTool={renderTool} toolMeta={toolMeta} />;
      }
      const { container } = render(
        <ThemeProvider>
          <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
            <TransportTools {...propsFor('classic', [])} recordingMeterOrientation="horizontal" getMicrophoneLevelDb={getMicrophoneLevelDb}><Dock /></TransportTools>
          </AccessibilityProfileProvider>
        </ThemeProvider>,
      );
      const fill = () => container.querySelector<HTMLElement>(region === 'top' ? '.master-meter__fill' : '.master-meter-vertical__bar-fill');
      await act(async () => { await new Promise((r) => setTimeout(r, 80)); });
      const rendersBefore = dockRenders;
      const callsBefore = getMicrophoneLevelDb.mock.calls.length;
      const styleBefore = fill()?.getAttribute('style');
      await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
      // the mic was read, frame after frame, and the meter followed it …
      expect(getMicrophoneLevelDb.mock.calls.length).toBeGreaterThan(callsBefore + 3);
      expect(fill()?.getAttribute('style')).not.toBe(styleBefore);
      // … and no dock re-rendered for it
      expect(dockRenders).toBe(rendersBefore);
    });
  }
});
