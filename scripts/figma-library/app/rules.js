// Which parts of the app become linked instances of library components. First match wins, outermost first.
window.RULES = (() => {
  const cp = e => { const i = [...e.querySelectorAll('.musescore-icon')].find(i => i.textContent.trim()); return i ? i.textContent.trim().codePointAt(0) : 0; };
  const icon = e => cp(e) ? [['Icon', '#' + cp(e)]] : [], off = e => e.disabled || e.getAttribute('aria-disabled') === 'true' ? 'Disabled' : 'Idle';
  const tint = (e, rgba) => { const i = [...e.querySelectorAll('.musescore-icon')].find(i => i.textContent.trim()); return i ? [['Icon', rgba(getComputedStyle(i).color)]] : null; };
  const txt = e => e.textContent.replace(/[-]/g, '').trim();
  return [
    { set: 'Title bar', sel: '.app-title-bar' }, { set: 'Window title bar', sel: '.application-header__windows-titlebar' }, { set: 'Menu bar', sel: '.application-header__windows-menubar' },
    { set: 'Main toolbar', sel: '.toolbar-dock--top .toolbar-dock__row:not([data-meter-row])' }, { set: 'Meter toolbar', sel: '[data-meter-row]' }, { set: 'Status bar', sel: '.toolbar-dock--bottom' },
    { set: 'Tracks panel header', sel: '.track-control-side-panel__header' }, { set: 'Timeline ruler', sel: 'canvas.timeline-ruler' }, { set: 'Playhead', sel: '.playhead-cursor', v: e => 'Marker=' + (e.querySelector('canvas') ? 'True' : 'False') },
    { own: 1, set: 'Vertical ruler', sel: '.vertical-ruler-panel__track', v: e => 'Selected=' + (e.className.includes('--selected') ? 'True' : 'False') },
    { set: 'Track header', sel: '.track-control-panel', v: e => `Type=Mono, State=${e.className.includes('--active') ? 'Selected' : 'Idle'}`, p: e => [['Name', e.querySelector('.track-control-panel__track-name-text').textContent]], o: (e, c) => [['track control panel colour edge', c(getComputedStyle(e.querySelector('.track-control-panel__colour-edge')).backgroundColor)]] },
    { set: 'Clip', sel: '.clip-display', v: e => `Colour=${(c => c[0].toUpperCase() + c.slice(1))(e.querySelector('.clip-header').className.match(/clip-header--(\w+)/)[1])}, Selected=${e.querySelector('.clip-header--selected') ? 'True' : 'False'}`, p: e => [['Name', e.querySelector('.clip-header__name').textContent]] },
    { set: 'Timecode', sel: '.timecode' }, { set: 'Play speed', sel: '.varispeed-timecode' }, { set: 'Playback meter', sel: '.master-meter' },
    { set: 'Project tab', sel: '.project-tab', v: e => 'Active=' + (e.className.includes('--active') ? 'True' : 'False'), p: e => [['Label', txt(e)]] },
    { set: 'TransportButton', sel: '.transport-button', v: e => 'State=' + off(e), p: icon, o: tint }, { set: 'ToolButton', sel: '.tool-button--default', v: e => 'State=' + off(e), p: icon },
    { set: 'ToggleToolButton', sel: '.toggle-tool-button', v: e => `Active=${e.className.includes('--on') ? 'True' : 'False'}, State=${off(e)}`, p: icon },
    { set: 'GhostButton / Label', sel: '.ghost-button--with-label,.ghost-button--compact:has(.ghost-button__label)', v: e => 'State=' + off(e), p: e => [['Label', txt(e)], ...icon(e)] },
    { set: 'GhostButton', sel: '.ghost-button', not: ':has(.ghost-button__label)', v: e => `Size=${{ 16: 'Tiny', 20: 'Small', 24: 'Compact', 28: 'Medium', 48: 'Large' }[Math.round(e.offsetHeight)]}, State=${off(e)}`, p: icon },
    { set: 'Pan knob', sel: '.track-control-panel__slot--pan .knob' }, { set: 'Slider', sel: '.slider' },
    { set: 'ToggleButton', sel: '.toggle-button', v: e => `Active=${e.className.includes('--active') || e.getAttribute('aria-pressed') === 'true' ? 'True' : 'False'}, Size=${Math.round(e.offsetHeight)}, State=${off(e)}`, p: e => [['Label', txt(e)]] },
    { set: 'Checkbox', sel: '.checkbox', v: e => `Checked=${e.className.includes('--checked') ? 'True' : 'False'}, State=${off(e)}` },
    // this one wears its own colour on the panel: an override named '' is the instance's own fill
    { set: 'Button', sel: '.track-control-side-panel__header .button', v: () => 'Variant=Secondary, Size=Default, State=Idle', p: e => [['Label', txt(e)], ['Show icon', true], ...icon(e)], o: (e, c) => [['', c(getComputedStyle(e).backgroundColor)]] },
    { set: 'Button', sel: '.button', v: e => `Variant=${e.className.includes('--primary') ? 'Primary' : 'Secondary'}, Size=${{ 24: 'Small', 28: 'Default', 40: 'Large' }[Math.round(e.offsetHeight)]}, State=${off(e)}`, p: e => [['Label', txt(e)], ...(cp(e) ? [['Show icon', true], ...icon(e)] : [])] },
  ];
})();
