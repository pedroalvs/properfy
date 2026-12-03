/**
 * Tab-aware navigation for the SHARED appointment-detail route
 * (`/schedule/:appointmentId`, C4 #19).
 *
 * The detail is opened from several tabs (Today, Schedule, the route map). The
 * URL alone cannot say which tab the inspector came from, so the opener passes
 * the origin tab in React Router navigation `state` ({@link detailNavState}).
 * Two consumers read it back ({@link readDetailOrigin}): `BottomNavBar` lights
 * the correct tab, and `AppointmentDetailPage` picks the `useGoBack` fallback
 * ({@link originToPath}). When the state is absent — e.g. a cold load or a deep
 * link — both consumers fall back to the previous URL-based behaviour.
 *
 * This is deliberately the LIGHT option: no per-tab routes, the route stays
 * `/schedule/:appointmentId`, and only the nav state plus these two reads change.
 */

/** Bottom-nav tab a shared detail page was opened from. */
export type DetailOrigin = 'today' | 'schedule' | 'offers' | 'more';

/** Navigation `state` payload that remembers which tab opened the detail. */
export interface DetailNavState {
  from: DetailOrigin;
}

/** Logical parent path (tab root) for each origin — the `useGoBack` fallback. */
const ORIGIN_PATHS: Record<DetailOrigin, string> = {
  today: '/today',
  schedule: '/schedule',
  offers: '/marketplace',
  more: '/profile',
};

const ORIGINS = Object.keys(ORIGIN_PATHS) as DetailOrigin[];

/** Build the nav `state` for opening the shared detail from `origin`. */
export function detailNavState(origin: DetailOrigin): DetailNavState {
  return { from: origin };
}

/**
 * Read the origin tab from a location's `state`, or `null` when it is absent or
 * unrecognised (a deep link / cold load carries no state). Defensive: `state` is
 * `unknown` at runtime, so every shape but a known `{ from: DetailOrigin }` → null.
 */
export function readDetailOrigin(state: unknown): DetailOrigin | null {
  if (state && typeof state === 'object' && 'from' in state) {
    const from = (state as { from?: unknown }).from;
    if (typeof from === 'string' && (ORIGINS as string[]).includes(from)) {
      return from as DetailOrigin;
    }
  }
  return null;
}

/** Tab-root path for an origin (shared detail `useGoBack` fallback). */
export function originToPath(origin: DetailOrigin): string {
  return ORIGIN_PATHS[origin];
}
