/**
 * Shared result types for the native capability layer. Every capability call
 * resolves (never throws for expected outcomes) to one of these, so screens can
 * render a fallback instead of branching on platform.
 */

/** Permission state, normalised across iOS, Android and the browser. */
export type PermissionOutcome =
  | 'granted'
  /** The user hasn't been asked yet (or the OS will ask again). */
  | 'prompt'
  /** The user said no this time; asking again may still be possible. */
  | 'denied'
  /** The user said no permanently (or a policy forbids it): only Settings can change it. */
  | 'blocked'
  /** This device/platform can't do it at all (or the capability isn't built yet). */
  | 'unsupported';

export type CapabilityResult<T> =
  | { status: 'ok'; value: T }
  | { status: 'cancelled' }
  | { status: 'denied' | 'blocked' | 'unsupported' }
  | { status: 'error'; message: string };

export const unsupported = { status: 'unsupported' } as const;
