import { useContext, useMemo } from 'react';
import { CalendarClock, FileText, LogOut, Megaphone, Settings, Star, Trophy, User, Wallet } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useUnreadNoticeCount } from '@/features/announcements/hooks/useUnreadNoticeCount';
import { NoticesModalContext } from '@/features/announcements/context/NoticesModalProvider';
import { useInspectorProgram } from '@/features/challenges/hooks/useInspectorProgram';
import { formatBonus } from '@/features/challenges/lib/challenge-copy';
import { useEffectiveTimezone } from '@/hooks/useEffectiveTimezone';
import { MenuList, MenuRow } from '@/components/ui/MenuRow';
import { Badge } from '@/components/ui/Badge';
import { ProfileTile, type ProfileTileTone } from '../components/ProfileTile';
import { BaseAddressBanner } from '@/components/feedback/BaseAddressBanner';
import { useInspectorMe } from '../hooks/useInspectorMe';
import { useInspectorAvailabilityTemplate } from '../hooks/useInspectorAvailabilityTemplate';
import { getDocumentsStatus } from '../lib/documents-status';
import { summarizeAvailability } from '../lib/availability-summary';

export function ProfilePage() {
  const { user, logout } = useAuth();
  const timeZone = useEffectiveTimezone();
  const { data: inspectorMe } = useInspectorMe();
  const { data: availability } = useInspectorAvailabilityTemplate();
  const { count: unreadNotices } = useUnreadNoticeCount();
  // Tolerant read (like NoticesBell): the tile opens the app-wide modal when the
  // provider is present (always, in the app shell); harmless no-op in isolated tests.
  const noticesModal = useContext(NoticesModalContext);
  const { data: program } = useInspectorProgram();

  // Open bonus total across the inspector's current-period goals; falls back to a
  // neutral prompt while loading / on error (the tile never blocks the hub).
  const openCash = program?.summary.openCashTotal ?? 0;
  const challengesValue = openCash > 0 ? `Up to ${formatBonus(openCash)} in bonuses` : 'Goals and ranking';

  // useInspectorMe resolves to the `{ data: InspectorMe }` envelope.
  const inspector = inspectorMe?.data;

  const documents = useMemo(
    () => (inspector ? getDocumentsStatus(inspector, timeZone) : null),
    [inspector, timeZone],
  );
  // While the template is loading/errored/uncached, show a neutral label rather
  // than "Not set" (which would wrongly imply the inspector has no schedule).
  const availabilitySummary = useMemo(
    () => (availability ? summarizeAvailability(availability.template) : 'Working days'),
    [availability],
  );
  const rating = inspector?.rating;

  if (!user) return null;

  // A logged-in inspector is Active unless the account carries another status.
  const isActive = (user.status ?? 'ACTIVE') === 'ACTIVE';

  const documentsTone: ProfileTileTone = documents?.tone ?? 'default';
  const documentsValue = documents?.label ?? 'Insurance & police check';

  return (
    <div className="w-full pb-20">
      <div className="flex flex-col gap-4 p-4">
        {/* Identity header */}
        <section className="flex items-center gap-4 rounded-card border border-border bg-card p-4 shadow-sm">
          {user.inspectorPhotoUrl ? (
            <img
              src={user.inspectorPhotoUrl}
              alt={user.name}
              className="h-14 w-14 shrink-0 rounded-full object-cover"
            />
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xl font-bold text-primary">
              {user.name.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-extrabold tracking-tight text-foreground">{user.name}</h1>
            <p className="flex items-center gap-1.5 truncate text-sm text-muted-foreground">
              <span>Inspector</span>
              {rating?.average != null && (
                <span className="inline-flex items-center gap-0.5 font-semibold text-foreground">
                  <Star className="h-3.5 w-3.5 fill-current text-warning" aria-hidden="true" />
                  {rating.average.toFixed(1)}
                </span>
              )}
            </p>
          </div>
          {isActive && <Badge tone="green">Active</Badge>}
        </section>

        {/* Base-address prompt while the base has no coordinates (contract 00.4). */}
        <BaseAddressBanner />

        {/* Big tiles — glanceable, large touch targets for the field. */}
        <div className="grid grid-cols-2 gap-3">
          <ProfileTile
            icon={<Wallet className="h-6 w-6" aria-hidden="true" />}
            label="Earnings"
            value="Payments & invoices"
            to="/earnings"
          />
          <ProfileTile
            icon={<Trophy className="h-6 w-6" aria-hidden="true" />}
            label="Challenges"
            value={challengesValue}
            to="/profile/challenges"
            data-testid="profile-tile-challenges"
          />
          <ProfileTile
            icon={<CalendarClock className="h-6 w-6" aria-hidden="true" />}
            label="Availability"
            value={availabilitySummary}
            to="/profile/availability"
          />
          <ProfileTile
            icon={<FileText className="h-6 w-6" aria-hidden="true" />}
            label="Documents"
            value={documentsValue}
            tone={documentsTone}
            to="/profile/documents"
            data-testid="profile-tile-documents"
          />
          <ProfileTile
            icon={<User className="h-6 w-6" aria-hidden="true" />}
            label="My account"
            value="Details & security"
            to="/profile/account"
          />
          <ProfileTile
            icon={<Megaphone className="h-6 w-6" aria-hidden="true" />}
            label="Announcements"
            value={unreadNotices > 0 ? `${unreadNotices} unread` : 'No new announcements'}
            tone={unreadNotices > 0 ? 'warning' : 'default'}
            onClick={() => noticesModal?.openNotices()}
            className="col-span-2"
            data-testid="profile-tile-announcements"
          />
        </div>

        {/* App settings (design v3 places it in More; otherwise only reachable via My account) + Log out */}
        <MenuList className="mt-1">
          <MenuRow
            icon={<Settings className="h-5 w-5" aria-hidden="true" />}
            label="App settings"
            to="/profile/settings"
          />
          <MenuRow
            icon={<LogOut className="h-5 w-5" aria-hidden="true" />}
            label="Log out"
            onClick={() => logout()}
            trailing={<></>}
          />
        </MenuList>

        <p className="text-center text-xs text-muted-foreground">Properfy Inspector v{__APP_VERSION__}</p>
      </div>
    </div>
  );
}
