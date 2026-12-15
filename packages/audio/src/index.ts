/**
 * @audacity-ui/audio
 * Audio playback and processing utilities for Audacity Design System
 */

export { AudioPlaybackManager, getAudioPlaybackManager, SPECTRUM_TAP_SIZE } from './AudioPlaybackManager';
export type { SpectrumTap, SpectrumTapSource } from './AudioPlaybackManager';
export * from './envelopeGain';
export * from './crossfadeGain';
export * from './regionMix';
export { disposeEndedSourcesPromptly, ENDED_SOURCE_DISPOSE_MS } from './endedSourceDisposal';
export * from './masterAutomation';
export * from './panAutomation';
