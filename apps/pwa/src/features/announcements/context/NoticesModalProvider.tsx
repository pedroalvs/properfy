import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useAutoOpenNoticesOnUnread } from '../hooks/useAutoOpenNoticesOnUnread';

/**
 * App-wide state for the notices (Announcements) modal. Mounted once in
 * `PwaLayout` so the header bell (`NoticesBell`), the More-hub tile, the push
 * deep-link trampoline and the modal itself all drive ONE instance — mirroring
 * how `PushControlProvider` centralises push state.
 *
 * The inbox is a modal, not a screen: there is no `/profile/announcements` page
 * any more. `selectNotice(id)` switches the modal to the detail view (and opens
 * it if closed); `selectNotice(null)` returns to the list without closing.
 */
export interface NoticesModalValue {
  isOpen: boolean;
  /** The notice shown in the detail view, or `null` for the list view. */
  selectedNoticeId: string | null;
  /** Open on the list view (clears any selection). */
  openNotices: () => void;
  /** Close the modal (keeps the selection so the exit animation doesn't flash the list). */
  closeNotices: () => void;
  /** Show a notice's detail (opens the modal), or `null` to go back to the list. */
  selectNotice: (noticeId: string | null) => void;
}

const NoticesModalContext = createContext<NoticesModalValue | null>(null);

export function NoticesModalProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedNoticeId, setSelectedNoticeId] = useState<string | null>(null);

  const openNotices = useCallback(() => {
    setSelectedNoticeId(null);
    setIsOpen(true);
  }, []);

  const closeNotices = useCallback(() => {
    setIsOpen(false);
  }, []);

  const selectNotice = useCallback((noticeId: string | null) => {
    setSelectedNoticeId(noticeId);
    // Selecting a notice opens the modal; going back (null) leaves it as it is.
    if (noticeId) setIsOpen(true);
  }, []);

  // Auto-open once per launch when there are unread notices (see the hook's guards).
  // It only makes the modal VISIBLE — never clears the selection — so if a push
  // deep-link already chose a notice (the trampoline called selectNotice), auto-open
  // keeps that detail open instead of snapping back to the list.
  const ensureOpen = useCallback(() => setIsOpen(true), []);
  useAutoOpenNoticesOnUnread(ensureOpen);

  const value = useMemo<NoticesModalValue>(
    () => ({ isOpen, selectedNoticeId, openNotices, closeNotices, selectNotice }),
    [isOpen, selectedNoticeId, openNotices, closeNotices, selectNotice],
  );

  return <NoticesModalContext.Provider value={value}>{children}</NoticesModalContext.Provider>;
}

/** Read the notices-modal context. Throws when used outside {@link NoticesModalProvider}. */
export function useNoticesModal(): NoticesModalValue {
  const ctx = useContext(NoticesModalContext);
  if (!ctx) {
    throw new Error('useNoticesModal must be used within a NoticesModalProvider');
  }
  return ctx;
}

export { NoticesModalContext };
