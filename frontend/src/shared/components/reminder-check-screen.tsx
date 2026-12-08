import React from 'react';
import { Loader2 } from 'lucide-react';
import appLogo from '@/assets/logo.png';

/**
 * App only. Shown instead of any signed-in screen while the app can't confirm that this phone holds none of another
 * member's event reminders (use-auth.tsx, reminders.ts keepOnlyRemindersOf): the check is slow or the notification
 * plugin failed. Covers everything, public pages included. Says nothing about whose notifications or which events.
 */
export const ReminderCheckScreen: React.FC<{
  problem: 'slow' | 'failed';
  busy: boolean;
  onRetry: () => void;
  onSignOut: () => void;
}> = ({ problem, busy, onRetry, onSignOut }) => (
  <div
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="reminder-check-title"
    aria-describedby="reminder-check-body"
    className="fixed inset-0 z-[10000] flex flex-col items-center justify-center gap-6 bg-[#252423] px-8 text-center text-white"
    style={{ paddingTop: 'var(--app-inset-top, 0px)', paddingBottom: 'var(--app-inset-bottom, 0px)' }}
  >
    <img src={appLogo} alt="" className="w-16 h-16 rounded-2xl shadow-lg" />
    <div className="max-w-sm space-y-3">
      <h1 id="reminder-check-title" className="text-xl font-semibold">
        {problem === 'slow' ? 'Still getting ready' : 'The app couldn’t finish getting ready'}
      </h1>
      <p id="reminder-check-body" className="text-white/70">
        Ìlú Àṣẹ checks this phone’s notifications before it opens your account.{' '}
        {problem === 'slow' ? 'This is taking longer than usual.' : 'The check didn’t finish.'}
      </p>
    </div>
    <div className="flex w-full max-w-xs flex-col gap-3">
      <button
        type="button"
        onClick={onRetry}
        disabled={busy}
        className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 font-semibold text-[#252423] disabled:opacity-60"
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
        {busy ? 'Checking…' : 'Try again'}
      </button>
      <button type="button" onClick={onSignOut} className="rounded-xl px-5 py-3 font-semibold text-white/80 underline-offset-4 hover:underline">
        Sign out
      </button>
    </div>
  </div>
);

export default ReminderCheckScreen;
