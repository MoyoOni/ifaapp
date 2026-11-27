/**
 * Data published to Home/Lock Screen widgets (audit WG-01). Widgets read a
 * small, NON-SENSITIVE snapshot from shared storage (iOS App Group / Android
 * DataStore). Never tokens, messages or personal spiritual content.
 *
 * The native bridge needs an App Group (paid Apple membership) and the widget
 * extensions (WG-02/WG-04), so publishing is 'unsupported' until then; the
 * payload rules are enforced now so nothing unsafe can be added later.
 */
import type { CapabilityResult } from './types';

export interface WidgetSnapshot {
  dailyWord?: { word: string; meaning: string; link: string };
  nextEvent?: { title: string; startsAt: string; link: string };
  communityActivityCount?: number;
  updatedAt: string;
}

const FORBIDDEN = /token|secret|password|session|auth|cookie|message|email|phone/i;

/** Throws if a key that could carry a credential or private data slipped into the snapshot. */
export function assertWidgetSafe(snapshot: WidgetSnapshot): void {
  const walk = (v: unknown, path: string) => {
    if (v && typeof v === 'object') {
      for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
        if (FORBIDDEN.test(k)) throw new Error(`Widget snapshot must not contain "${path}${k}"`);
        walk(child, `${path}${k}.`);
      }
    }
  };
  walk(snapshot, '');
}

export async function publishWidgetSnapshot(snapshot: WidgetSnapshot): Promise<CapabilityResult<void>> {
  assertWidgetSafe(snapshot);
  return { status: 'unsupported' }; // native bridge: WG-01 (blocked on App Group / extensions)
}
