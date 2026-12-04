import { useEffect, useState, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TopBar } from '@/components/shell/TopBar';
import { LoadingState } from '@/components/feedback/LoadingState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { PullToRefresh } from '@/components/ui/PullToRefresh';
import { DaySelectorStrip } from '../components/DaySelectorStrip';
import { AppointmentDayList } from '../components/AppointmentDayList';
import { ScheduleOfflineBanner } from '../components/ScheduleOfflineBanner';
import { FailedSyncBanner } from '@/features/execution/components/FailedSyncBanner';
import { ScheduleTabs } from '../components/ScheduleTabs';
import { ScheduleHistoryList } from '../components/ScheduleHistoryList';
import { InstallBannerNative } from '../components/InstallBannerNative';
import { InstallBannerIos } from '../components/InstallBannerIos';
import { BaseAddressBanner } from '@/components/feedback/BaseAddressBanner';
import { useInstallPrompt } from '@/app/useInstallPrompt';
import { useScheduleMonth } from '../hooks/useScheduleMonth';
import { useScheduleDay } from '../hooks/useScheduleDay';
import { useScheduleHistory, type HistoryPeriod } from '../hooks/useScheduleHistory';
import { todayInTzDateString, RentalTenantConfirmationStatus } from '@properfy/shared';
import { cn } from '@properfy/frontend-standards';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import { Card, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { useEffectiveTimezone } from '@/hooks/useEffectiveTimezone';
import { isScheduleRisk, formatScheduleDate } from '../lib/time-slot';

type Tab = 'upcoming' | 'history';

/** Sentinel selection for the leading "Overdue" slot (not a civil date). */
const OVERDUE_KEY = 'overdue';

export function SchedulePage() {
  const [searchParams] = useSearchParams();
  const timeZone = useEffectiveTimezone();
  const effectiveToday = useMemo(() => todayInTzDateString(timeZone), [timeZone]);
  // #17: selection is either the OVERDUE sentinel or a FUTURE civil date. A
  // ?date= deep link wins; otherwise the default (chosen once data arrives, in
  // the effect below) lands on Overdue when present, else the first future day.
  const [selected, setSelected] = useState<string>(() => searchParams.get('date') ?? OVERDUE_KEY);

  const [tab, setTab] = useState<Tab>('upcoming');
  const { isIosSafariEligible, canInstall } = useInstallPrompt();

  const { data, isLoading, isError, error, refetch } = useScheduleMonth();
  const today = data?.today ?? effectiveToday;
  // Jobs lists only FUTURE days: today's jobs live on the Today screen (#17),
  // past-due jobs get the dedicated "Overdue" slot below.
  const futureDays = useMemo(
    () => (data?.days ?? []).map((day) => day.date).filter((date) => date > today),
    [data?.days, today],
  );
  const overdueAppointments = useMemo(
    () => data?.overdueAppointments ?? [],
    [data?.overdueAppointments],
  );
  const hasOverdue = overdueAppointments.length > 0;
  const isOverdueView = selected === OVERDUE_KEY;
  const dayAppointments = useScheduleDay(data?.appointments, isOverdueView ? '' : selected);
  const listAppointments = isOverdueView ? overdueAppointments : dayAppointments;
  const [historyPeriod, setHistoryPeriod] = useState<HistoryPeriod>('24m');
  const history = useScheduleHistory(historyPeriod, tab === 'history');

  // Infinite scroll: fetch the next history page when the sentinel enters the viewport.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = history;
  const historySentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = historySentinelRef.current;
    if (tab !== 'history' || !el || !hasNextPage || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((observed) => {
      if (observed.some((e) => e.isIntersecting)) void fetchNextPage();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [tab, hasNextPage, fetchNextPage, history.items.length]);

  // Once data arrives, land on a valid selection: keep a deep-linked future day,
  // else Overdue when present, else the first future day.
  useEffect(() => {
    if (!data) return;
    const valid = selected === OVERDUE_KEY ? hasOverdue : futureDays.includes(selected);
    if (!valid) setSelected(hasOverdue ? OVERDUE_KEY : (futureDays[0] ?? OVERDUE_KEY));
  }, [data, selected, hasOverdue, futureDays]);

  const appointmentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const day of data?.days ?? []) {
      counts[day.date] = day.count;
    }
    return counts;
  }, [data?.days]);

  const urgentDays = useMemo(() => {
    const set = new Set<string>();
    for (const day of data?.days ?? []) {
      if (day.hasUrgent) set.add(day.date);
    }
    return set;
  }, [data?.days]);

  const dayCount = isOverdueView ? overdueAppointments.length : (appointmentCounts[selected] ?? 0);
  const dayLabel = isOverdueView ? 'Overdue' : formatScheduleDate(selected);

  const riskCount = useMemo(
    () => (isOverdueView ? 0 : dayAppointments.filter((apt) => isScheduleRisk(apt)).length),
    [dayAppointments, isOverdueView],
  );

  const confirmationCounts = useMemo(() => {
    let confirmed = 0;
    let awaiting = 0;
    if (isOverdueView) return { confirmed, awaiting };
    for (const apt of dayAppointments) {
      if (apt.rentalTenantConfirmation === RentalTenantConfirmationStatus.CONFIRMED) {
        confirmed += 1;
      } else if (
        apt.rentalTenantConfirmation === RentalTenantConfirmationStatus.PENDING ||
        apt.rentalTenantConfirmation === RentalTenantConfirmationStatus.NO_RESPONSE
      ) {
        awaiting += 1;
      }
    }
    return { confirmed, awaiting };
  }, [dayAppointments, isOverdueView]);

  return (
    <div className="w-full" data-testid="schedule-page">
      <TopBar title="Jobs" size="lg" />
      {/* Base-address prompt (contract 00.4), below the TopBar and above the install banners.
          Non-sticky; scrolls with content. The wrapper hides when the banner renders null
          so it never adds a gap. */}
      <div className="px-page-x pt-4 [&:empty]:hidden">
        <BaseAddressBanner />
      </div>
      <div className="px-page-x py-4">
        <Card>
          <div className="flex items-start justify-between gap-4">
            <CardTitle className="text-[20px] leading-tight">{dayLabel}</CardTitle>
            <span className="shrink-0 text-sm font-semibold text-muted-foreground">
              {dayCount === 0 ? 'No jobs' : `${dayCount} ${dayCount === 1 ? 'job' : 'jobs'}`}
            </span>
          </div>

          {(confirmationCounts.confirmed > 0 || confirmationCounts.awaiting > 0) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {confirmationCounts.confirmed > 0 && (
                <Badge tone="green">{confirmationCounts.confirmed} confirmed</Badge>
              )}
              {confirmationCounts.awaiting > 0 && (
                <Badge tone="amber">{confirmationCounts.awaiting} awaiting tenant</Badge>
              )}
            </div>
          )}

          <div className="mt-3">
            {isOverdueView ? (
              <p className="flex items-center gap-1.5 text-sm font-medium text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {dayCount === 1 ? 'This job is' : 'These jobs are'} past date — attend to{' '}
                {dayCount === 1 ? 'it' : 'them'} first.
              </p>
            ) : riskCount > 0 ? (
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <AlertTriangle className="h-4 w-4 shrink-0 text-pill-amber-foreground" />
                {riskCount} {riskCount === 1 ? 'requires' : 'require'} tenant confirmation.
              </p>
            ) : dayCount > 0 ? (
              <p className="text-sm text-muted-foreground">All clear — plan your route.</p>
            ) : (
              <p className="text-sm text-muted-foreground">No work scheduled for this day.</p>
            )}
          </div>
        </Card>
      </div>

      {isIosSafariEligible ? <InstallBannerIos /> : canInstall ? <InstallBannerNative /> : null}

      <div className="px-page-x">
        <FailedSyncBanner />
      </div>

      <ScheduleTabs value={tab} onChange={setTab} />

      {tab === 'upcoming' && (
        <>
          <DaySelectorStrip
            days={futureDays}
            selectedDate={isOverdueView ? '' : selected}
            onDaySelect={setSelected}
            appointmentCounts={appointmentCounts}
            urgentDays={urgentDays}
            overdue={hasOverdue ? { count: overdueAppointments.length } : null}
            overdueSelected={isOverdueView}
            onOverdueSelect={() => setSelected(OVERDUE_KEY)}
          />

          <div className="px-page-x pt-1">
            <ScheduleOfflineBanner />
          </div>

          <PullToRefresh onRefresh={refetch}>
            <div className="pb-6 pt-3">
              {isLoading && (
                <div className="px-page-x">
                  <LoadingState rows={4} variant="card" />
                </div>
              )}

              {isError && (
                <ErrorState
                  message="Failed to load schedule"
                  detail={error instanceof Error ? error.message : undefined}
                  onRetry={refetch}
                />
              )}

              {!isLoading && !isError && (
                <AppointmentDayList appointments={listAppointments} today={today} />
              )}
            </div>
          </PullToRefresh>
        </>
      )}

      {tab === 'history' && (
        <PullToRefresh onRefresh={history.refetch}>
          <div className="pb-6 pt-2">
            <div className="px-page-x pb-2">
              <div
                className="grid grid-cols-4 gap-1 rounded-full bg-muted p-1"
                role="tablist"
                aria-label="History period"
              >
                {(
                  [
                    { value: '30d', label: '30d' },
                    { value: '90d', label: '90d' },
                    { value: '12m', label: '12m' },
                    { value: '24m', label: '24m' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="tab"
                    aria-selected={historyPeriod === option.value}
                    onClick={() => setHistoryPeriod(option.value)}
                    className={cn(
                      'rounded-full py-1.5 text-sm font-semibold transition-colors',
                      historyPeriod === option.value
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground',
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            {history.isLoading && (
              <div className="px-page-x">
                <LoadingState rows={4} variant="card" />
              </div>
            )}
            {history.isError && (
              <ErrorState
                message="Failed to load history"
                detail={history.error instanceof Error ? history.error.message : undefined}
                onRetry={history.refetch}
              />
            )}
            {!history.isLoading && !history.isError && (
              <>
                <ScheduleHistoryList items={history.items} lastUpdatedAt={history.dataUpdatedAt} />
                <div ref={historySentinelRef} aria-hidden="true" />
                {isFetchingNextPage && (
                  <div className="px-page-x pt-2">
                    <LoadingState rows={1} variant="card" />
                  </div>
                )}
                {hasNextPage && !isFetchingNextPage && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      onClick={() => fetchNextPage()}
                      className="text-sm font-semibold text-primary"
                    >
                      Load more
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </PullToRefresh>
      )}
    </div>
  );
}
