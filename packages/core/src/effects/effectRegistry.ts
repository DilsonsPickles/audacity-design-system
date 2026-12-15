/**
 * Effect Registry
 * Central registry of all available audio effects in Audacity
 */

export type EffectCategory = 'Audacity';

export type EffectProvider = 'Audacity';

/**
 * A PARAMETER OF AN EFFECT (2026-12-15, "Now give me effect parameters"):
 * what an automation lane can be pointed at. A plain number between `min`
 * and `max`, drawn on a linear scale with `max` at the top.
 */
export interface EffectParameterDef {
  /** Unique on its effect */
  id: string;
  name: string;
  min: number;
  max: number;
  /** The value before anything is set or automated */
  default: number;
  /** 'dB', 'ms', 's', '%', or ':1' for a ratio */
  unit?: string;
  /** Decimal places when the value is written; 0 when absent */
  decimals?: number;
}

export interface EffectDefinition {
  id: string;
  name: string;
  category: EffectCategory;
  provider: EffectProvider;
  description?: string;
  version?: string;
  type?: 'Built-in' | 'VST' | 'AU' | 'LV2';
  /** What can be automated on it; none = nothing (the analyzer) */
  parameters?: EffectParameterDef[];
}

/*
 * The Compressor's and Limiter's lists and ranges are Audacity 3's
 * (threshold, make-up, knee, ratio, lookahead, attack, release), written
 * from memory and NOT checked against the build — except the Compressor's
 * ratio, capped at 20:1 here (a linear lane to 100:1 squeezes every useful
 * ratio into its bottom tenth). The Reverb's are the three this
 * prototype's Reverb dialog shows.
 */
const COMPRESSOR_PARAMETERS: EffectParameterDef[] = [
  { id: 'threshold', name: 'Threshold', min: -60, max: 0, default: -10, unit: 'dB', decimals: 1 },
  { id: 'makeup', name: 'Make-up gain', min: -30, max: 30, default: 0, unit: 'dB', decimals: 1 },
  { id: 'knee', name: 'Knee width', min: 0, max: 30, default: 5, unit: 'dB', decimals: 1 },
  { id: 'ratio', name: 'Ratio', min: 1, max: 20, default: 4, unit: ':1', decimals: 1 },
  { id: 'lookahead', name: 'Lookahead', min: 0, max: 1000, default: 1, unit: 'ms' },
  { id: 'attack', name: 'Attack', min: 0, max: 200, default: 30, unit: 'ms' },
  { id: 'release', name: 'Release', min: 0, max: 1000, default: 150, unit: 'ms' },
];

const LIMITER_PARAMETERS: EffectParameterDef[] = [
  { id: 'threshold', name: 'Threshold', min: -30, max: 0, default: -5, unit: 'dB', decimals: 1 },
  { id: 'makeup', name: 'Make-up target', min: -30, max: 0, default: -1, unit: 'dB', decimals: 1 },
  { id: 'knee', name: 'Knee width', min: 0, max: 10, default: 2, unit: 'dB', decimals: 1 },
  { id: 'lookahead', name: 'Lookahead', min: 0, max: 50, default: 1, unit: 'ms' },
  { id: 'release', name: 'Release', min: 0, max: 1000, default: 20, unit: 'ms' },
];

const REVERB_PARAMETERS: EffectParameterDef[] = [
  { id: 'decay', name: 'Decay', min: 0.1, max: 10, default: 1.5, unit: 's', decimals: 2 },
  { id: 'preDelay', name: 'Pre-delay', min: 0, max: 500, default: 10, unit: 'ms' },
  { id: 'wet', name: 'Wet/Dry', min: 0, max: 100, default: 100, unit: '%' },
];

/** A parameter's value as it is written: "-12.3 dB", "4.0:1", "30 ms", "50%" */
export function formatEffectParameter(param: EffectParameterDef, value: number): string {
  const text = value.toFixed(param.decimals ?? 0);
  if (!param.unit) return text;
  return param.unit === '%' || param.unit === ':1' ? `${text}${param.unit}` : `${text} ${param.unit}`;
}

/**
 * Registry of all available effects grouped by category
 */
export const EFFECT_REGISTRY: Record<EffectCategory, EffectDefinition[]> = {
  Audacity: [
    { id: 'compressor', name: 'Compressor', category: 'Audacity', provider: 'Audacity', description: 'Reduces "dynamic range", or differences between loud and quiet parts.', parameters: COMPRESSOR_PARAMETERS },
    { id: 'limiter', name: 'Limiter', category: 'Audacity', provider: 'Audacity', description: 'Limits the level of audio to a specified threshold.', parameters: LIMITER_PARAMETERS },
    { id: 'reverb', name: 'Reverb', category: 'Audacity', provider: 'Audacity', description: 'Adds reverberation to simulate room acoustics.', parameters: REVERB_PARAMETERS },
    { id: 'spectrum-analyzer', name: 'Spectrum analyzer', category: 'Audacity', provider: 'Audacity', description: 'Shows the live frequency spectrum of the audio passing through it. Changes nothing you hear.' },
  ],
};

/**
 * Get all effect categories
 */
export function getEffectCategories(): EffectCategory[] {
  return Object.keys(EFFECT_REGISTRY) as EffectCategory[];
}

/**
 * Get all effects in a specific category
 */
export function getEffectsByCategory(category: EffectCategory): EffectDefinition[] {
  return EFFECT_REGISTRY[category] || [];
}

/**
 * Get all effects as a flat list
 */
export function getAllEffects(): EffectDefinition[] {
  return Object.values(EFFECT_REGISTRY).flat();
}

/**
 * Find an effect by its name — what a track's effect slot keeps (its `id`
 * there is not the registry's on every path that adds one)
 */
export function getEffectByName(name: string): EffectDefinition | undefined {
  return getAllEffects().find((effect) => effect.name === name);
}

/**
 * Find an effect by ID
 */
export function getEffectById(id: string): EffectDefinition | undefined {
  return getAllEffects().find((effect) => effect.id === id);
}
