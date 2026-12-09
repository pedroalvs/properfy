/**
 * Inspector notice constants shared by backend (validation + delivery) and the PWA
 * service worker (deep-link resolution). Platform-scoped feature (no tenant_id) — see
 * the multi-tenant exception in the F02-1 spec and CLAUDE.md §7 rule 1.
 */

/** System-generated notice types. F04 raises ROUTE_*; F03 raises COMPLETION_REMINDER; F08 raises PERFORMANCE_MESSAGE; the T-1 sweep raises APPOINTMENT_AUTO_REJECTED; the rental-tenant portal raises TENANT_CONFIRMED/TENANT_CANCELLED (C7 #35). */
export const SYSTEM_INSPECTOR_NOTICE_TYPES = [
  'ROUTE_PUBLISHED', // F04 – critical (D1)
  // F04 – critical (D1). No longer emitted (the operator recalculate route that raised it
  // was removed in PR-13); kept so historical `inspector_notices` rows with this
  // `audience.systemType` still parse through the AM/OP list/detail response schema.
  'ROUTE_CHANGED',
  'COMPLETION_REMINDER', // F03 – critical (D1)
  'PERFORMANCE_MESSAGE', // F08 – never critical (D1)
  'APPOINTMENT_AUTO_REJECTED', // T-1 unconfirmed sweep – not critical (in-app + push, no SMS blast)
  'TENANT_CONFIRMED', // C7 #35 – rental tenant confirmed; not critical (push + in-app only)
  'TENANT_CANCELLED', // C7 #35 – rental tenant declined/cancelled; not critical (push + in-app only)
  'INSPECTOR_DOCUMENT_APPROVED', // D-#27 – a submitted document was approved; not critical
  'INSPECTOR_DOCUMENT_REJECTED', // D-#27 – a submitted document was rejected (reason in body); not critical
  'INSPECTOR_DOCUMENT_EXPIRING', // D-#27 – a verified document expires within 30 days; not critical
] as const;

export type SystemInspectorNoticeType = (typeof SYSTEM_INSPECTOR_NOTICE_TYPES)[number];

/** Which system notice types are critical (drive the SMS fallback). Manual notices set `critical` explicitly. */
export const SYSTEM_NOTICE_CRITICALITY: Record<SystemInspectorNoticeType, boolean> = {
  ROUTE_PUBLISHED: true,
  ROUTE_CHANGED: true,
  COMPLETION_REMINDER: true,
  PERFORMANCE_MESSAGE: false,
  // Not critical: the daily T-1 sweep can reject several of one inspector's jobs at
  // once; a critical notice would fire one SMS per job (bounded by the daily cap).
  // The in-app Announcements entry + push are enough to end the silent removal.
  APPOINTMENT_AUTO_REJECTED: false,
  // Not critical (C7 #35): the rental tenant confirming/declining is a push-coverage
  // feature — the in-app Announcement + push are the point. Keeping these off the SMS
  // fallback avoids per-response SMS volume (the deliberate "notification volume" call).
  TENANT_CONFIRMED: false,
  TENANT_CANCELLED: false,
  // D-#27: document review outcomes + the 30-day expiry reminder are nudges; the
  // in-app Announcement + push carry them. Not critical (no SMS blast).
  INSPECTOR_DOCUMENT_APPROVED: false,
  INSPECTOR_DOCUMENT_REJECTED: false,
  INSPECTOR_DOCUMENT_EXPIRING: false,
};

export function isCriticalSystemNoticeType(type: SystemInspectorNoticeType): boolean {
  return SYSTEM_NOTICE_CRITICALITY[type];
}

/** Max characters for the fallback SMS body (before pipeline GSM/UCS2 segmentation). */
export const INSPECTOR_NOTICE_SMS_MAX_CHARS = 300;
/** Max characters of the notice body carried in the push payload. */
export const INSPECTOR_NOTICE_PUSH_BODY_MAX_CHARS = 180;

const SMS_TRUNCATION_SUFFIX = '… Open the Properfy app.';

/**
 * Builds the SMS body for a critical inspector notice:
 * `Properfy: <title>[.] <body>` with newlines/whitespace collapsed; truncated to
 * {@link INSPECTOR_NOTICE_SMS_MAX_CHARS} ending with the app hint when too long.
 */
export function buildInspectorNoticeSmsMessage(title: string, body: string): string {
  const normalize = (value: string): string => value.replace(/\s+/g, ' ').trim();
  const normalizedTitle = normalize(title);
  const normalizedBody = normalize(body);
  const needsSentenceStop = !/[.!?]$/.test(normalizedTitle);
  const head = `Properfy: ${normalizedTitle}${needsSentenceStop ? '.' : ''}`;
  const full = `${head} ${normalizedBody}`;
  if (full.length <= INSPECTOR_NOTICE_SMS_MAX_CHARS) {
    return full;
  }
  const budget = INSPECTOR_NOTICE_SMS_MAX_CHARS - SMS_TRUNCATION_SUFFIX.length;
  const truncated = full.slice(0, budget).trimEnd();
  return `${truncated}${SMS_TRUNCATION_SUFFIX}`;
}

/** Default in-app deep link for a notice (the inspector's announcement detail). */
export function inspectorNoticeDeepLink(noticeId: string): string {
  return `/profile/announcements/${noticeId}`;
}

/**
 * Allowlist of tap targets a system notice may deep-link to. `:id` is a lowercase UUID.
 * The backend validates `targetPath` against this list and the PWA service worker's
 * `resolveClickTarget` uses the same list. F04 added `/today` (route notices).
 */
export const INSPECTOR_NOTICE_TARGET_PATTERNS = [
  '/profile/announcements/:id', // default (id = noticeId)
  '/schedule/:id', // service detail on the schedule (id = appointmentId)
  '/today', // F04 route notices (ROUTE_PUBLISHED/ROUTE_CHANGED); exact static, no params
  '/profile/challenges', // F08 PERFORMANCE_MESSAGE notices; exact static, no params
] as const;

/** The Challenges screen path (F08), the deep-link target of PERFORMANCE_MESSAGE notices. */
export const INSPECTOR_CHALLENGES_PATH = '/profile/challenges';

/** Lowercase UUID v1–5 matcher used for the `:id` segment of an allowlisted target path. */
export const INSPECTOR_NOTICE_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * L-F02-08: exact segment-by-segment match against {@link INSPECTOR_NOTICE_TARGET_PATTERNS}.
 * String 1–200 chars, starts with `/`, no `?`/`#`/`//`/`%`/`\`, no trailing `/`; literal
 * segments match case-sensitively; `:id` matches a lowercase UUID. Non-string ⇒ false (no throw).
 */
export function isAllowedInspectorNoticeTargetPath(path: unknown): boolean {
  if (typeof path !== 'string') return false;
  if (path.length < 1 || path.length > 200) return false;
  if (!path.startsWith('/')) return false;
  if (/[?#%\\]/.test(path)) return false;
  if (path.includes('//')) return false;
  if (path.endsWith('/')) return false;

  const segments = path.split('/');
  return INSPECTOR_NOTICE_TARGET_PATTERNS.some((pattern) => {
    const patternSegments = pattern.split('/');
    if (patternSegments.length !== segments.length) return false;
    return patternSegments.every((patternSegment, index) => {
      const segment = segments[index] ?? '';
      if (patternSegment === ':id') {
        return INSPECTOR_NOTICE_UUID_RE.test(segment);
      }
      return patternSegment === segment;
    });
  });
}

/** Returns `targetPath` when allowlisted, otherwise the default announcement deep link. */
export function resolveInspectorNoticeTargetPath(
  noticeId: string,
  targetPath?: string | null,
): string {
  if (targetPath && isAllowedInspectorNoticeTargetPath(targetPath)) {
    return targetPath;
  }
  return inspectorNoticeDeepLink(noticeId);
}

/**
 * Allowed Web Push service host suffixes. A subscription `endpoint` is a URL the delivery
 * job makes a server-side request to, so restricting it to the real browser push services
 * (plus rejecting IP literals) closes an SSRF vector where an inspector could point the
 * server at an internal host. Covers Chrome/Edge (FCM), Firefox, Safari/WebKit and WNS.
 * A leading '.' is an any-subdomain suffix; an entry without it is an exact host.
 */
export const PUSH_ENDPOINT_HOST_SUFFIXES = [
  'fcm.googleapis.com',
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
] as const;

/** True iff `raw` is an https URL whose host is an allowed push service (no IP literals). */
export function isAllowedPushEndpoint(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  // Reject IPv4 / IPv6 literals (url.hostname drops the brackets, leaving the colons).
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return false;
  return PUSH_ENDPOINT_HOST_SUFFIXES.some((suffix) =>
    suffix.startsWith('.') ? host === suffix.slice(1) || host.endsWith(suffix) : host === suffix,
  );
}

/**
 * L-F02-03: delivery-job `expireInMinutes` sized by recipient count
 * (2 subscriptions × 10 s timeout ÷ 10 parallel + 5 min slack), floored at 15.
 * 500 recipients ⇒ 22.
 */
export function getInspectorNoticeDeliverExpireMinutes(recipientCount: number): number {
  return Math.max(15, Math.ceil((recipientCount * 2 * 10) / 10 / 60) + 5);
}

/**
 * F03 completion reminder (03.16). The reminder (sent once a scheduled job's window
 * has closed without a check-out) is delivered through F02's
 * `PublishSystemInspectorNoticeUseCase`, whose idempotency is a `dedupeKey`. The key
 * is scoped to the appointment, its civil date (agency timezone) AND the inspector, so
 * a same-day re-offer to a different inspector still gets its own reminder (L-F03-03,
 * D22). F05 discovers these notices by matching on `COMPLETION_REMINDER_DEDUPE_PREFIX`.
 */
export const COMPLETION_REMINDER_DEDUPE_PREFIX = 'completion-reminder';

/**
 * Whether the inspector has checked in yet. Part of the dedupe key so the
 * "Check in" (NOT_STARTED) and "Check out" (IN_PROGRESS) reminders are DISTINCT
 * notices — otherwise, once the "Check in" notice exists, the publish dedupe would
 * suppress the "Check out" one and the reminder would never flip verbs (#25).
 */
export type CompletionReminderVariant = 'NOT_STARTED' | 'IN_PROGRESS';

export interface CompletionReminderDedupeKeyParts {
  appointmentId: string;
  /** Civil date (`YYYY-MM-DD`) of the job in the agency timezone. */
  civilDate: string;
  inspectorId: string;
  /** Execution phase; appended so NOT_STARTED and IN_PROGRESS are distinct keys (#25). */
  variant?: CompletionReminderVariant;
}

/**
 * `completion-reminder:{appointmentId}:{civilDate}:{inspectorId}[:{variant}]` (L-F03-03,
 * D22; variant added in #25). The appointment id stays at split index 1, so the Live
 * Day prefix parser and `COMPLETION_REMINDER_DEDUPE_PREFIX` matchers are unaffected.
 */
export function buildCompletionReminderDedupeKey({
  appointmentId,
  civilDate,
  inspectorId,
  variant,
}: CompletionReminderDedupeKeyParts): string {
  const base = `${COMPLETION_REMINDER_DEDUPE_PREFIX}:${appointmentId}:${civilDate}:${inspectorId}`;
  return variant ? `${base}:${variant}` : base;
}

/**
 * The dedupe-key prefix matching **every** completion reminder of one appointment
 * (all dates / inspectors / variants). Used to archive a job's reminders when it
 * leaves SCHEDULED or its inspector is reassigned, so no ghost reminder lingers (#25).
 */
export function buildCompletionReminderAppointmentPrefix(appointmentId: string): string {
  return `${COMPLETION_REMINDER_DEDUPE_PREFIX}:${appointmentId}:`;
}
