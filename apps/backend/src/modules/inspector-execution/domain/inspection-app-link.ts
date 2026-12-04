/**
 * Whether an agency has an external Inspection App link configured (#8).
 *
 * The link lives in `tenants.settings_json.inspectionAppLink` (`{ url, label }`), the
 * same shape the inspector appointment detail reads. A job can only be "awaiting sync"
 * when its agency has such a link — there is otherwise no external report to sync.
 */
export function hasInspectionAppLink(settingsJson: Record<string, unknown> | null | undefined): boolean {
  const link = settingsJson?.inspectionAppLink;
  return (
    !!link &&
    typeof link === 'object' &&
    typeof (link as Record<string, unknown>).url === 'string' &&
    ((link as Record<string, unknown>).url as string).length > 0
  );
}
