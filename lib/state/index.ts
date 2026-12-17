// Pure state-core facade. Filesystem persistence lives in bin/adapters/state-store.

export {
  applyOutputStyle,
  DEFAULT_STATE,
  type FeynmanState,
  INTENSITIES,
  type Intensity,
  isIntensity,
  isOutputStyle,
  normalizeState,
  OUTPUT_STYLE_SUFFIX,
  OUTPUT_STYLES,
  type OutputStyle,
} from './model.ts';
export { assertTagPairs, readRulesForIntensity } from './rules.ts';
