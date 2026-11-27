/**
 * Capabilities designed in the audit but not built yet. Each resolves
 * 'unsupported' so screens render their fallback instead of pretending.
 *   uploads    — MD-03 (resumable direct-to-S3; needs a migration approval)
 *   files      — save/preview to device storage
 *   location   — DS-03 (when-in-use, coarse; P2)
 *   biometrics — DS-01 (opt-in app lock)
 */
import type { CapabilityResult } from './types';

const notYet = async <T>(): Promise<CapabilityResult<T>> => ({ status: 'unsupported' });

export const files = {
  saveToDevice: notYet<string>,
  preview: notYet<void>,
};
export const location = {
  currentCoarse: notYet<{ latitude: number; longitude: number }>,
};
export const biometrics = {
  isAvailable: async () => false,
  confirm: notYet<void>,
};
