import { useEffect, useRef, useState } from 'react';
import { AppWindow, Check, Copy, ExternalLink, Eye, EyeOff, KeyRound } from 'lucide-react';
import { cn, TIMING } from '@properfy/frontend-standards';
import type { AppointmentApp } from '@properfy/shared';
import { Card } from '@/components/ui/Card';
import { buttonVariants } from '@/components/ui/Button';

interface AppsSectionProps {
  apps: AppointmentApp[] | undefined;
}

/** Fixed-length dot mask shown in place of a credential until it is revealed. */
export const CREDENTIAL_MASK = '●●●●●●';
/** How long a revealed credential stays visible before it auto-hides. */
export const REVEAL_DURATION_MS = 10_000;
/** How long after a copy the clipboard is cleared (best-effort). */
export const CLIPBOARD_CLEAR_DELAY_MS = 20_000;

// A single shared timer so the most recent copy always gets the full delay: any
// new copy resets it, and only the last-copied value is targeted for clearing —
// a per-row timer would clobber a credential the inspector just copied from
// another row. Clearing is best-effort (`.catch`) — without focus/permission a
// delayed `writeText` may be rejected, which is fine.
let clipboardClearTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleClipboardClear() {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
  if (clipboardClearTimer) clearTimeout(clipboardClearTimer);
  clipboardClearTimer = setTimeout(() => {
    clipboardClearTimer = null;
    navigator.clipboard.writeText('').catch(() => {
      // Best-effort: a delayed clear without focus/permission is simply skipped.
    });
  }, CLIPBOARD_CLEAR_DELAY_MS);
}

/**
 * Masked credential row (username / password / instructions password). The value
 * is hidden behind {@link CREDENTIAL_MASK} by default; an eye toggle reveals it
 * for {@link REVEAL_DURATION_MS} then auto-hides (C3 #14). Copy stays available
 * and schedules a best-effort clipboard clear. **This is visual protection only**
 * — the plaintext still lives in the appointment-detail cache (see apps/pwa
 * CLAUDE.md §5); real protection would need backend scoping, which is out of
 * scope here.
 */
function CredentialRow({ label, value, testId }: { label: string; value: string; testId: string }) {
  const [copied, setCopied] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto-hide timer is cleared on unmount so a revealed value never lingers and
  // no timer fires after the row is gone.
  useEffect(() => {
    return () => {
      if (revealTimer.current) clearTimeout(revealTimer.current);
    };
  }, []);

  const toggleReveal = () => {
    if (revealTimer.current) {
      clearTimeout(revealTimer.current);
      revealTimer.current = null;
    }
    const next = !revealed;
    setRevealed(next);
    // Scheduling lives outside the state updater so a StrictMode double-invoke
    // can't leave an orphan timer; a user toggle always runs on a fresh render,
    // so reading `revealed` from the closure is correct here.
    if (next) {
      revealTimer.current = setTimeout(() => setRevealed(false), REVEAL_DURATION_MS);
    }
  };

  const copy = () => {
    const clipboard = navigator.clipboard;
    if (!clipboard?.writeText) return;
    clipboard
      .writeText(value)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), TIMING.flashMessage);
      })
      .catch(() => {
        // Clipboard unavailable (insecure context) — no-op.
      });
    scheduleClipboardClear();
  };

  return (
    <div className="flex min-h-touch w-full items-center justify-between gap-3 px-4 py-2.5" data-testid={testId}>
      <span className="flex min-w-0 flex-col">
        <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{label}</span>
        <span
          className="truncate font-mono text-sm text-foreground"
          data-testid={`${testId}-value`}
          aria-label={revealed ? undefined : `${label} hidden`}
        >
          {revealed ? value : CREDENTIAL_MASK}
        </span>
      </span>
      <span className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={toggleReveal}
          className="inline-flex h-11 w-11 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
          aria-label={revealed ? `Hide ${label}` : `Show ${label}`}
          aria-pressed={revealed}
          data-testid={`${testId}-reveal`}
        >
          {revealed ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={copy}
          className="inline-flex h-11 w-11 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
          aria-label={`Copy ${label}`}
          data-testid={`${testId}-copy`}
        >
          {copied ? (
            <Check className="h-4 w-4 text-success" aria-hidden="true" />
          ) : (
            <Copy className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </span>
    </div>
  );
}

/** External link action (open app / instructions), styled as the validated outlined button. */
function LinkRow({ label, url, testId }: { label: string; url: string; testId?: string }) {
  return (
    <div className="px-4 py-2.5">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className={cn(buttonVariants({ variant: 'outlined', block: true }))}
        data-testid={testId}
      >
        <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
        {label}
      </a>
    </div>
  );
}

/**
 * Notice that the app prompts for a rotating authentication code. There is no
 * value to copy — rendered as static text, not a tap row, so it cannot read as
 * a dead touch target.
 */
function AuthCodeNotice() {
  return (
    <p
      className="flex min-h-touch items-center gap-2 px-4 py-2.5 text-sm text-muted-foreground"
      data-testid="apps-section-auth-code-required"
    >
      <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
      Requires authentication code
    </p>
  );
}

function hasValue(value: string | null | undefined): value is string {
  return value != null && value.trim() !== '';
}

/**
 * App credentials the inspector needs on site (e.g. listing-platform logins).
 * Mirrors the contacts card styling. Credential values are **masked by default**
 * (eye toggle to reveal for a few seconds, copy stays available) — visual
 * protection only; the plaintext still lives in the appointment-detail cache
 * (C3 #14, see apps/pwa CLAUDE.md §4.4).
 */
export function AppsSection({ apps }: AppsSectionProps) {
  if (!apps || apps.length === 0) return null;

  return (
    <Card className="overflow-hidden p-0" data-testid="apps-section">
      <div className="px-4 pt-4 pb-2">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Apps</p>
      </div>
      <ul>
        {apps.map((app, idx) => (
          <li
            key={app.id}
            className={idx > 0 ? 'border-t border-border' : ''}
            data-testid="apps-section-item"
          >
            <div className="flex items-center gap-3 px-4 pt-3 pb-1">
              <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-btn bg-muted text-muted-foreground">
                <AppWindow className="h-5 w-5" aria-hidden="true" />
              </span>
              <p className="text-sm font-semibold text-foreground">{app.name}</p>
            </div>
            <div className="divide-y divide-border">
              <CredentialRow label="Username" value={app.username} testId="apps-section-username" />
              <CredentialRow label="Password" value={app.password} testId="apps-section-password" />
              {app.needsAuthCode && <AuthCodeNotice />}
              {hasValue(app.instructionsPassword) && (
                <CredentialRow
                  label="Instructions password"
                  value={app.instructionsPassword}
                  testId="apps-section-instructions-password"
                />
              )}
              {hasValue(app.appUrl) && (
                <LinkRow label="Open app" url={app.appUrl} testId="apps-section-open-app" />
              )}
              {hasValue(app.instructionsUrl) && (
                <LinkRow label="Instructions" url={app.instructionsUrl} testId="apps-section-instructions" />
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
