import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { role: 'AM', name: 'Admin' } }),
}));

vi.mock('./SidebarItem', () => ({
  SidebarItem: ({ label }: { label: string }) => <div>{label}</div>,
}));
vi.mock('./SidebarSubmenu', () => ({
  SidebarSubmenu: ({ label }: { label: string }) => <div>{label}</div>,
}));
vi.mock('./SidebarCreateButton', () => ({
  SidebarCreateButton: () => <div>SidebarCreateButton</div>,
}));
vi.mock('./SidebarUser', () => ({
  SidebarUser: () => <div>SidebarUser</div>,
}));
vi.mock('./SidebarUserMenu', () => ({
  SidebarUserMenu: () => <div>SidebarUserMenu</div>,
}));

import { Sidebar, NAV_ITEMS, filterNavItems } from './Sidebar';

const DASHBOARD_GROUP = {
  icon: 'mdi-view-dashboard-outline',
  label: 'Dashboard',
  collapseIfSingle: true,
  submenu: [
    { icon: 'mdi-view-dashboard-outline', label: 'Overview', to: '/dashboard' },
    { icon: 'mdi-chart-line', label: 'Analytics', to: '/analytics', roles: ['AM', 'OP', 'CL_ADMIN', 'CL_USER'] },
    { icon: 'mdi-account-clock-outline', label: 'Workload', to: '/inspector-workload', roles: ['AM', 'OP'] },
  ],
};

function dashboardChildren(role: string, perms?: string[]) {
  const group = filterNavItems(NAV_ITEMS, role, perms).find((item) => item.label === 'Dashboard');
  return group?.submenu?.map((child) => child.to) ?? [];
}

function renderWithRouter(ui: React.ReactElement, initialEntries: string[] = ['/']) {
  return render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={initialEntries}>{ui}</MemoryRouter>);
}

describe('Sidebar', () => {
  it('renders sidebar element', () => {
    renderWithRouter(<Sidebar />);
    expect(screen.getByTestId('sidebar')).toBeInTheDocument();
  });

  it('uses bg-transparent on non-map routes (desktop)', () => {
    renderWithRouter(<Sidebar />, ['/appointments']);
    const sidebar = screen.getByTestId('sidebar');
    expect(sidebar.className).toContain('bg-transparent');
    expect(sidebar.className).not.toContain('bg-[#F5F5F5]');
  });

  it('uses bg-[#F5F5F5] on map routes (desktop)', () => {
    renderWithRouter(<Sidebar />, ['/service-regions/map']);
    const sidebar = screen.getByTestId('sidebar');
    expect(sidebar.className).toContain('bg-[#F5F5F5]');
    expect(sidebar.className).not.toContain('bg-transparent');
  });

  it('always uses bg-white on mobile regardless of route', () => {
    renderWithRouter(<Sidebar mobile />, ['/service-regions/map']);
    const sidebar = screen.getByTestId('sidebar');
    expect(sidebar.className).toContain('bg-white');
  });

  // The fixed desktop rail must clamp to the dynamic viewport (h-dvh), not the
  // static 100vh (h-screen): on mobile Safari / iPad 100vh overshoots the visible
  // viewport, pushing the bottom-pinned user/config cog off-screen. Matches the
  // h-dvh convention AppShell and MapScreenLayout already use.
  it('clamps the desktop rail to the dynamic viewport (h-dvh, not h-screen)', () => {
    renderWithRouter(<Sidebar />, ['/appointments']);
    const sidebar = screen.getByTestId('sidebar');
    expect(sidebar.className).toContain('h-dvh');
    expect(sidebar.className).not.toContain('h-screen');
  });
});

describe('filterNavItems — collapseIfSingle', () => {
  // F1 — collapseIfSingle group with 3 visible children stays a group.
  it('F1: keeps a collapseIfSingle group when more than one child is visible', () => {
    const item = filterNavItems([DASHBOARD_GROUP], 'AM')[0]!;
    expect(item.submenu?.map((c) => c.to)).toEqual([
      '/dashboard',
      '/analytics',
      '/inspector-workload',
    ]);
  });

  // F2 — collapseIfSingle group with a single visible child collapses to a plain item.
  it('F2: collapses to a plain Dashboard item when only one child is visible', () => {
    const item = filterNavItems([DASHBOARD_GROUP], 'INSP')[0]!;
    expect(item).toEqual({
      icon: 'mdi-view-dashboard-outline',
      label: 'Dashboard',
      to: '/dashboard',
    });
    expect(item.submenu).toBeUndefined();
  });

  // F3 — a group WITHOUT the flag and one visible child stays a group (current behaviour).
  it('F3: a group without collapseIfSingle keeps a single visible child as a group', () => {
    const group = {
      icon: 'mdi-cog-outline',
      label: 'Configuration',
      roles: ['AM', 'OP'],
      submenu: [{ icon: 'mdi-x', label: 'Only', to: '/only', roles: ['AM'] }],
    };
    const item = filterNavItems([group], 'AM')[0]!;
    expect(item.submenu?.map((c) => c.to)).toEqual(['/only']);
  });

  // F4 — a group with zero visible children is dropped.
  it('F4: drops a group when no child is visible', () => {
    const group = {
      icon: 'mdi-cog-outline',
      label: 'Configuration',
      submenu: [{ icon: 'mdi-x', label: 'Only', to: '/only', roles: ['AM'] }],
    };
    expect(filterNavItems([group], 'INSP')).toEqual([]);
  });

  // F5 — two-arg call compiles (clUserPermissions optional) and AM sees both panel routes.
  it('F5: filterNavItems(NAV_ITEMS, "AM") exposes /analytics and /inspector-workload', () => {
    const children = dashboardChildren('AM');
    expect(children).toContain('/analytics');
    expect(children).toContain('/inspector-workload');
  });

  // F6 — CL_USER without flags sees /analytics but not /inspector-workload.
  it('F6: CL_USER sees /analytics but not /inspector-workload', () => {
    const children = dashboardChildren('CL_USER');
    expect(children).toContain('/analytics');
    expect(children).not.toContain('/inspector-workload');
  });

  // F7 (F05) — AM sees /live-day; CL_USER does not (presence only, never position/count).
  it('F7: filterNavItems exposes /live-day to AM but not CL_USER', () => {
    expect(dashboardChildren('AM')).toContain('/live-day');
    expect(dashboardChildren('CL_USER')).not.toContain('/live-day');
  });

  // F8 (F07) — AM/OP see /inspector-performance; CL_ADMIN does not (D4, presence only).
  it('F8: filterNavItems exposes /inspector-performance to OP but not CL_ADMIN', () => {
    expect(dashboardChildren('OP')).toContain('/inspector-performance');
    expect(dashboardChildren('CL_ADMIN')).not.toContain('/inspector-performance');
  });

  // F9 (F08) — AM/OP see /goals-rewards, after /inspector-performance; CL_* and INSP do not
  // (presence + relative order by `to`, never absolute index or count — DR6).
  it('F9: filterNavItems exposes /goals-rewards to AM/OP after inspector-performance, not to CL/INSP', () => {
    const am = dashboardChildren('AM');
    expect(am).toContain('/goals-rewards');
    expect(am.indexOf('/goals-rewards')).toBeGreaterThan(am.indexOf('/inspector-performance'));
    expect(dashboardChildren('OP')).toContain('/goals-rewards');
    expect(dashboardChildren('CL_ADMIN')).not.toContain('/goals-rewards');
    expect(dashboardChildren('CL_USER')).not.toContain('/goals-rewards');
    expect(dashboardChildren('INSP')).not.toContain('/goals-rewards');
  });
});

// The Appointments group gives /appointments and /service-groups a direct sidebar route.
// Children mirror their route AuthGuards; collapseIfSingle gives CL_* a plain Appointments link.
describe('filterNavItems — Appointments group', () => {
  const apptGroup = (role: string) =>
    filterNavItems(NAV_ITEMS, role).find((item) => item.label === 'Appointments');

  it.each(['AM', 'OP'])('%s sees Appointments + Service Groups + Awaiting sync children', (role) => {
    expect(apptGroup(role)?.submenu?.map((c) => c.to)).toEqual([
      '/appointments',
      '/service-groups',
      '/report-sync-pending',
    ]);
  });

  it.each(['CL_ADMIN', 'CL_USER'])('%s collapses to a plain Appointments link to /appointments', (role) => {
    const group = apptGroup(role)!;
    expect(group.submenu).toBeUndefined();
    expect(group.to).toBe('/appointments');
    expect(group.label).toBe('Appointments');
  });

  it('CL_* never see Service Groups (AM/OP-only child)', () => {
    expect(apptGroup('CL_ADMIN')?.submenu).toBeUndefined();
    expect(apptGroup('CL_USER')?.submenu).toBeUndefined();
  });

  it('INSP sees no Appointments group', () => {
    expect(apptGroup('INSP')).toBeUndefined();
  });

  // Presence + relative order by label (never absolute index or count): the group sits
  // immediately after Map.
  it('appears right after Map in the nav order', () => {
    const labels = filterNavItems(NAV_ITEMS, 'AM').map((item) => item.label);
    expect(labels).toContain('Appointments');
    expect(labels.indexOf('Appointments')).toBe(labels.indexOf('Map') + 1);
  });
});

// D-#27: the Inspector-documents review queue lives in the Users group, right after
// Inspectors (AM/OP only). Presence + relative order by label, never index/count.
describe('Sidebar — Inspector documents (D-#27)', () => {
  function usersSubmenu(role: 'AM' | 'OP' | 'CL_ADMIN' | 'CL_USER' | 'INSP') {
    const group = filterNavItems(NAV_ITEMS, role).find((item) => item.label === 'Users');
    return group?.submenu?.map((child) => child.label) ?? [];
  }

  it('shows "Inspector documents" right after "Inspectors" for AM and OP', () => {
    for (const role of ['AM', 'OP'] as const) {
      const labels = usersSubmenu(role);
      expect(labels).toContain('Inspector documents');
      expect(labels.indexOf('Inspector documents')).toBe(labels.indexOf('Inspectors') + 1);
    }
  });

  it('is hidden from agency roles (the Users group itself is AM/OP only)', () => {
    expect(usersSubmenu('CL_ADMIN')).not.toContain('Inspector documents');
    expect(usersSubmenu('CL_USER')).not.toContain('Inspector documents');
  });
});
