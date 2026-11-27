/**
 * Mobile building blocks for the native app (audit §10.8, UX-03).
 * Brand tokens only (bg-card, text-foreground, primary…) — no new colours or
 * fonts; 44pt+ touch targets; works in dark mode.
 */
import React from 'react';
import { ChevronRight, AlertCircle, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { tapHaptic } from '@/lib/native';

export const HubPage: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={cn('mx-auto w-full max-w-2xl px-4 py-4 space-y-6', className)}>{children}</div>
);

export const SectionHeader: React.FC<{ title: string; action?: { label: string; to: string } }> = ({ title, action }) => (
  <div className="flex items-baseline justify-between px-1 mb-2">
    <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h2>
    {action && (
      <Link to={action.to} className="text-sm font-medium text-primary min-h-[44px] inline-flex items-center">
        {action.label}
      </Link>
    )}
  </div>
);

export const Card: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={cn('rounded-2xl bg-card border border-border shadow-sm overflow-hidden', className)}>{children}</div>
);

export interface ListRowProps {
  to: string;
  icon?: LucideIcon;
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
}

export const ListRow: React.FC<ListRowProps> = ({ to, icon: Icon, title, subtitle, trailing }) => (
  <Link
    to={to}
    onClick={() => tapHaptic()}
    className="flex items-center gap-3 px-4 min-h-[56px] py-2 active:bg-muted hover:bg-muted/60 transition-colors"
  >
    {Icon && (
      <span className="h-9 w-9 shrink-0 rounded-xl bg-primary/10 text-primary inline-flex items-center justify-center">
        <Icon size={20} aria-hidden="true" />
      </span>
    )}
    <span className="flex-1 min-w-0">
      <span className="block text-[15px] font-medium text-foreground truncate">{title}</span>
      {subtitle && <span className="block text-sm text-muted-foreground truncate">{subtitle}</span>}
    </span>
    {trailing}
    <ChevronRight size={18} className="text-muted-foreground shrink-0" aria-hidden="true" />
  </Link>
);

/** A card of rows separated by hairlines. */
export const ListGroup: React.FC<{ rows: ListRowProps[] }> = ({ rows }) => (
  <Card>
    <ul className="divide-y divide-border">
      {rows.map((r) => (
        <li key={r.to + r.title}>
          <ListRow {...r} />
        </li>
      ))}
    </ul>
  </Card>
);

export const EmptyState: React.FC<{ title: string; body?: string; action?: { label: string; to: string } }> = ({ title, body, action }) => (
  <Card className="p-6 text-center">
    <p className="font-medium text-foreground">{title}</p>
    {body && <p className="mt-1 text-sm text-muted-foreground">{body}</p>}
    {action && (
      <Link to={action.to} className="mt-4 inline-flex min-h-[44px] items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground">
        {action.label}
      </Link>
    )}
  </Card>
);

export const SkeletonRows: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <Card>
    <ul className="divide-y divide-border" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-3">
          <span className="h-9 w-9 rounded-xl bg-muted animate-pulse" />
          <span className="flex-1 space-y-2">
            <span className="block h-3 w-2/3 rounded bg-muted animate-pulse" />
            <span className="block h-3 w-1/3 rounded bg-muted animate-pulse" />
          </span>
        </li>
      ))}
    </ul>
  </Card>
);

/** Something failed to load: say so plainly and offer a retry (never a blank or fake section). */
export const ErrorState: React.FC<{ title?: string; onRetry?: () => void }> = ({ title = 'Couldn’t load this right now', onRetry }) => (
  <Card className="p-4 flex items-start gap-3" >
    <AlertCircle size={20} className="text-error shrink-0 mt-0.5" aria-hidden="true" />
    <div role="alert" className="flex-1">
      <p className="text-[15px] font-medium text-foreground">{title}</p>
      <p className="text-sm text-muted-foreground">Check your connection and try again.</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-2 min-h-[44px] px-4 rounded-full border border-border text-sm font-medium text-foreground active:bg-muted">
          Try again
        </button>
      )}
    </div>
  </Card>
);
