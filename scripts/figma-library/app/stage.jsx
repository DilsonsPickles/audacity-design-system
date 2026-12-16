// Renders one component variant from source inside the running app, for parts whose states the app cannot show at once.
import React from 'react'; import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
import { lightTheme, darkTheme } from '@audacity-ui/tokens'; import * as C from '@audacity-ui/components';
const th = JSON.parse(localStorage.getItem('audacity-preferences') || '{}').theme === 'dark' ? darkTheme : lightTheme;
const host = document.createElement('div'); host.id = 'stage'; host.style.cssText = 'position:fixed;inset:0;z-index:99999;padding:40px;font-family:Inter,sans-serif;background:' + th.background.surface.default; let root; const no = () => {};
const wave = Array.from({ length: 4000 }, (_, i) => (i % 2 ? 1 : -1) * .75 * Math.pow(Math.abs(Math.sin(i / 4000 * Math.PI * 9)), 1.4) * (.75 + .25 * Math.sin(i * 1.7)));
const cap = s => s[0].toUpperCase() + s.slice(1), colours = ['Blue', 'Violet', 'Magenta', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Cyan', 'Classic'];
window.stage = {
  Clip: { w: 264, target: '.clip-display', axes: { Colour: colours, Selected: ['False', 'True'] }, expose: { text: 'Name' },
    el: a => <C.Clip color={a.Colour.toLowerCase()} selected={a.Selected === 'True'} handlesHidden name="Clip" width={264} height={114} variant="waveform" channelMode="mono" waveformData={wave} clipDuration={1} clipFullDuration={1} pixelsPerSecond={264} onMenuClick={no} /> },
  'Track header': { w: 267, target: '.track-control-panel', axes: { Type: ['Mono', 'Stereo', 'Label'], State: ['Idle', 'Hover', 'Selected'] }, expose: { text: 'Name' },
    el: a => <C.TrackControlPanel trackName="Track" trackType={a.Type.toLowerCase()} volume={75} pan={0} state={a.State === 'Idle' ? 'idle' : a.State === 'Hover' ? 'hover' : 'active'} trackColor={th.audio.clip.blue.header} trackHeight={114} onMenuClick={no} onEffectsClick={no} onAddLabelClick={no} onMuteToggle={no} onSoloToggle={no} /> },
  'Menu item': { w: 240, target: '.context-menu-item', menu: true, axes: { Type: ['Plain', 'Submenu'], State: ['Idle', 'Hover', 'Disabled'] }, expose: { text: 'Label', text2: 'Shortcut' },
    el: a => <C.ContextMenuItem label="Menu item" hasSubmenu={a.Type === 'Submenu'} shortcut={a.Type === 'Plain' ? '⌘X' : undefined} disabled={a.State === 'Disabled'} onClick={no} /> },
};
window.showStage = (n, a) => { const s = window.stage[n]; if (!root) { document.body.appendChild(host); root = createRoot(host); } host.style.display = 'block';
  const vars = { '--x': 0 };
  flushSync(() => root.render(<C.ThemeProvider theme={th} key={Math.random()}><C.AccessibilityProfileProvider initialProfileId="au4-tab-groups"><div style={{ width: s.w, position: 'relative', height: 114, ...(s.menu ? vars : {}) }}>{s.el(a)}</div></C.AccessibilityProfileProvider></C.ThemeProvider>)); };
window.hideStage = () => { host.style.display = 'none'; };
