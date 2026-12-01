/**
 * Shown when a member opens the app and an event they asked to be reminded about is coming up or under way (NT-06).
 * An event notice, never a claim about what the phone did or didn't show (see lib/native/event-catch-up.ts).
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '@/lib/api';
import { useAuth } from '@/shared/hooks/use-auth';
import { isNativeApp, REMINDER_LEAD_MS, hasCatchUpCandidates, takeCatchUps, onAppResume, type CatchUp, type CatchUpRegistration } from '@/lib/native';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog';

const whenFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const EventCatchUpNotice: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const ownerId = isAuthenticated ? user?.id : undefined;
  const navigate = useNavigate();
  const [shown, setShown] = useState<{ ownerId: string; items: CatchUp[] } | null>(null);

  useEffect(() => {
    if (!isNativeApp || !ownerId) return;
    let current = true; // false once this member signed out, or another signed in, while a request was on its way
    const check = async () => {
      if (!hasCatchUpCandidates(ownerId)) return;
      let registrations: unknown;
      try {
        // Asked fresh each time, not from the query cache: they may have just left the event.
        registrations = (await api.get(`/events/user/${ownerId}/registrations`)).data;
      } catch {
        return; // offline or an error: nothing is known, so nothing is shown or forgotten
      }
      if (!current || !Array.isArray(registrations)) return;
      const items = takeCatchUps(ownerId, registrations as CatchUpRegistration[], REMINDER_LEAD_MS);
      if (items.length) setShown((s) => ({ ownerId, items: [...(s?.ownerId === ownerId ? s.items : []), ...items] }));
    };
    void check();
    const stop = onAppResume(() => void check());
    return () => {
      current = false;
      stop();
      setShown(null);
    };
  }, [ownerId]);

  const items = shown && shown.ownerId === ownerId ? shown.items : [];
  const close = () => setShown(null);
  const open = (slug: string) => {
    close();
    navigate(`/events/${slug}`);
  };
  if (!isNativeApp) return null;
  return (
    <Dialog open={items.length > 0} onOpenChange={(o) => !o && close()}>
      <DialogContent onClose={close}>
        <DialogHeader>
          <DialogTitle>{items.length > 1 ? 'Your events' : 'Your event'}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">You asked to be reminded about {items.length > 1 ? 'these events' : 'this event'}.</p>
        <ul className="divide-y divide-border">
          {items.map((e) => (
            <li key={e.eventId}>
              <button type="button" onClick={() => open(e.slug)} className="w-full min-h-[56px] py-2 text-left">
                <span className="block text-[15px] font-medium text-foreground">{e.title}</span>
                <span className="block text-sm text-muted-foreground">
                  {new Date(e.startDate).getTime() > Date.now() ? 'Starts' : 'Started'} {whenFmt.format(new Date(e.startDate))}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <button type="button" onClick={close} className="min-h-[44px] px-5 rounded-full bg-primary text-sm font-semibold text-primary-foreground">Close</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
