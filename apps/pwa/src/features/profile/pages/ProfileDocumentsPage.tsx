import { TopBar } from '@/components/shell/TopBar';
import { InspectorDocumentsSection } from '@/features/inspector-documents';
import { InspectorDetailsCard } from '../components/InspectorDetailsCard';

export function ProfileDocumentsPage() {
  return (
    <div className="w-full pb-20">
      <TopBar title="Documents" showBack backTo="/profile" backHideOnWide />

      <div className="flex flex-col gap-4 p-4 md:mx-auto md:max-w-lg">
        {/* Self-service submit / re-submit (D-#27, online-only). */}
        <InspectorDocumentsSection />
        {/* Read-only verified status + "managed by your operations team" — also the
            offline/unavailable fallback (FR-010). */}
        <InspectorDetailsCard />
      </div>
    </div>
  );
}
