import { S3Client } from '@aws-sdk/client-s3';
import { prisma } from '../shared/infrastructure/prisma';
import { PLATFORM_TIMEZONE, buildProperfyLogoUrl } from '@properfy/shared';
import type { Logger } from '../shared/infrastructure/logger';
import { metrics } from '../shared/infrastructure/metrics';
import { getEnv } from './env';

// Auth module
import { PrismaUserRepository } from '../modules/auth/infrastructure/prisma-user.repository';
import { PrismaSessionRepository } from '../modules/auth/infrastructure/prisma-session.repository';
import { JwtService } from '../modules/auth/application/services/jwt.service';
import { TotpService } from '../modules/auth/application/services/totp.service';
import { LoginUseCase } from '../modules/auth/application/use-cases/login.use-case';
import { RefreshTokenUseCase } from '../modules/auth/application/use-cases/refresh-token.use-case';
import { LogoutUseCase } from '../modules/auth/application/use-cases/logout.use-case';
import { GetMeUseCase } from '../modules/auth/application/use-cases/get-me.use-case';
import { UpdateMyTimezoneUseCase } from '../modules/auth/application/use-cases/update-my-timezone.use-case';
import { ChangePasswordUseCase } from '../modules/auth/application/use-cases/change-password.use-case';
import { RevokeSessionUseCase } from '../modules/auth/application/use-cases/revoke-session.use-case';
import { ListSessionsUseCase } from '../modules/auth/application/use-cases/list-sessions.use-case';
import { SetupTotpUseCase } from '../modules/auth/application/use-cases/setup-totp.use-case';
import { ConfirmTotpUseCase } from '../modules/auth/application/use-cases/confirm-totp.use-case';
import { DisableTotpUseCase } from '../modules/auth/application/use-cases/disable-totp.use-case';
import { TotpEncryptionService } from '../modules/auth/infrastructure/totp-encryption.service';
import { SessionTrustService } from '../modules/auth/application/services/session-trust.service';
import { StubGeoIpService } from '../shared/infrastructure/geoip.service';
import { RequestPasswordResetUseCase } from '../modules/auth/application/use-cases/request-password-reset.use-case';
import { ConsumePasswordResetUseCase } from '../modules/auth/application/use-cases/consume-password-reset.use-case';
import { PrismaPasswordResetTokenRepository } from '../modules/auth/infrastructure/prisma-password-reset-token.repository';
import { PrismaPasswordHistoryRepository } from '../modules/auth/infrastructure/prisma-password-history.repository';
import type { AuthRouteContainer } from '../modules/auth/interfaces/auth.routes';

// Domain event bus
import { DomainEventBus } from '../shared/application/events/domain-event-bus';

// Tenant module
import { PrismaTenantRepository } from '../modules/tenant/infrastructure/prisma-tenant.repository';
import { PrismaBranchRepository } from '../modules/tenant/infrastructure/prisma-branch.repository';
import { PrismaAppointmentChecker } from '../modules/tenant/infrastructure/prisma-appointment-checker';
import { CreateTenantUseCase } from '../modules/tenant/application/use-cases/create-tenant.use-case';
import { GetTenantUseCase } from '../modules/tenant/application/use-cases/get-tenant.use-case';
import { ListTenantsUseCase } from '../modules/tenant/application/use-cases/list-tenants.use-case';
import { UpdateTenantUseCase } from '../modules/tenant/application/use-cases/update-tenant.use-case';
import { ActivateTenantUseCase } from '../modules/tenant/application/use-cases/activate-tenant.use-case';
import { DeactivateTenantUseCase } from '../modules/tenant/application/use-cases/deactivate-tenant.use-case';
import { CreateBranchUseCase } from '../modules/tenant/application/use-cases/create-branch.use-case';
import { GetBranchUseCase } from '../modules/tenant/application/use-cases/get-branch.use-case';
import { ListBranchesUseCase } from '../modules/tenant/application/use-cases/list-branches.use-case';
import { UpdateBranchUseCase } from '../modules/tenant/application/use-cases/update-branch.use-case';
import { DeactivateBranchUseCase } from '../modules/tenant/application/use-cases/deactivate-branch.use-case';
import { ActivateBranchUseCase } from '../modules/tenant/application/use-cases/activate-branch.use-case';
import type { TenantRouteContainer } from '../modules/tenant/interfaces/tenant.routes';

// User module
import { PrismaUserManagementRepository } from '../modules/user/infrastructure/prisma-user-management.repository';
import { CreateUserUseCase } from '../modules/user/application/use-cases/create-user.use-case';
import { GetUserUseCase } from '../modules/user/application/use-cases/get-user.use-case';
import { ListUsersUseCase } from '../modules/user/application/use-cases/list-users.use-case';
import { UpdateUserUseCase } from '../modules/user/application/use-cases/update-user.use-case';
import { DeactivateUserUseCase } from '../modules/user/application/use-cases/deactivate-user.use-case';
import { ReactivateUserUseCase } from '../modules/user/application/use-cases/reactivate-user.use-case';
import { UnlockUserUseCase } from '../modules/user/application/use-cases/unlock-user.use-case';
import { ResetUserPasswordUseCase } from '../modules/user/application/use-cases/reset-user-password.use-case';
import { ResetUserTotpUseCase } from '../modules/user/application/use-cases/reset-user-totp.use-case';
import type { UserRouteContainer } from '../modules/user/interfaces/user.routes';

// Property module
import { PrismaPropertyRepository } from '../modules/property/infrastructure/prisma-property.repository';
import { CreatePropertyUseCase } from '../modules/property/application/use-cases/create-property.use-case';
import { GetPropertyUseCase } from '../modules/property/application/use-cases/get-property.use-case';
import { ListPropertiesUseCase } from '../modules/property/application/use-cases/list-properties.use-case';
import { GetPropertySummaryUseCase } from '../modules/property/application/use-cases/get-property-summary.use-case';
import { UpdatePropertyUseCase } from '../modules/property/application/use-cases/update-property.use-case';
import { DeletePropertyUseCase } from '../modules/property/application/use-cases/delete-property.use-case';
import { GeocodePropertyUseCase } from '../modules/property/application/use-cases/geocode-property.use-case';
import { SearchAddressesUseCase } from '../modules/property/application/use-cases/search-addresses.use-case';
import { CachedAddressLookupService } from '../modules/property/infrastructure/cached-address-lookup.service';
import { GeocodeWorker } from '../modules/property/infrastructure/workers/geocode.worker';
import { GeocodeRetryWorker } from '../modules/property/infrastructure/workers/geocode-retry.worker';
import type { PropertyRouteContainer } from '../modules/property/interfaces/property.routes';

// Service type module
import { PrismaServiceTypeRepository } from '../modules/service-type/infrastructure/prisma-service-type.repository';
import { CreateServiceTypeUseCase } from '../modules/service-type/application/use-cases/create-service-type.use-case';
import { GetServiceTypeUseCase } from '../modules/service-type/application/use-cases/get-service-type.use-case';
import { ListServiceTypesUseCase } from '../modules/service-type/application/use-cases/list-service-types.use-case';
import { UpdateServiceTypeUseCase } from '../modules/service-type/application/use-cases/update-service-type.use-case';
import type { ServiceTypeRouteContainer } from '../modules/service-type/interfaces/service-type.routes';

// Pricing rule module
import { PrismaPricingRuleRepository } from '../modules/pricing-rule/infrastructure/prisma-pricing-rule.repository';
import { CreatePricingRuleUseCase } from '../modules/pricing-rule/application/use-cases/create-pricing-rule.use-case';
import { ListPricingRulesUseCase } from '../modules/pricing-rule/application/use-cases/list-pricing-rules.use-case';
import { UpdatePricingRuleUseCase } from '../modules/pricing-rule/application/use-cases/update-pricing-rule.use-case';
import type { PricingRuleRouteContainer } from '../modules/pricing-rule/interfaces/pricing-rule.routes';

// Inspector module
import { PrismaInspectorRepository } from '../modules/inspector/infrastructure/prisma-inspector.repository';
import { PrismaAvailabilitySlotRepository } from '../modules/inspector/infrastructure/prisma-availability-slot.repository';
import { CreateInspectorUseCase } from '../modules/inspector/application/use-cases/create-inspector.use-case';
import { GetInspectorUseCase } from '../modules/inspector/application/use-cases/get-inspector.use-case';
import { ListInspectorsUseCase } from '../modules/inspector/application/use-cases/list-inspectors.use-case';
import { UpdateInspectorUseCase } from '../modules/inspector/application/use-cases/update-inspector.use-case';
import { CreateAvailabilitySlotUseCase } from '../modules/inspector/application/use-cases/create-availability-slot.use-case';
import { ListAvailabilitySlotsUseCase } from '../modules/inspector/application/use-cases/list-availability-slots.use-case';
import { UpdateAvailabilitySlotUseCase } from '../modules/inspector/application/use-cases/update-availability-slot.use-case';
import { LinkInspectorToUserUseCase } from '../modules/inspector/application/use-cases/link-inspector-to-user.use-case';
import { DeactivateInspectorUseCase } from '../modules/inspector/application/use-cases/deactivate-inspector.use-case';
import { ResetInspectorPasswordUseCase } from '../modules/inspector/application/use-cases/reset-inspector-password.use-case';
import { GetInspectorAlertThresholdsUseCase } from '../modules/inspector/application/use-cases/get-inspector-alert-thresholds.use-case';
import { UpdateInspectorAlertThresholdsUseCase } from '../modules/inspector/application/use-cases/update-inspector-alert-thresholds.use-case';
import { GenerateInspectorPhotoUploadUrlUseCase } from '../modules/inspector/application/use-cases/generate-inspector-photo-upload-url.use-case';
import { ConfirmInspectorPhotoUploadUseCase } from '../modules/inspector/application/use-cases/confirm-inspector-photo-upload.use-case';
import { UpdateInspectorSelfProfileUseCase } from '../modules/inspector/application/use-cases/update-inspector-self-profile.use-case';
import { RecordInspectorAppStateUseCase } from '../modules/inspector/application/use-cases/record-inspector-app-state.use-case';
import { GenerateInspectorDocumentUploadUrlUseCase } from '../modules/inspector/application/use-cases/generate-inspector-document-upload-url.use-case';
import { ConfirmInspectorDocumentUploadUseCase } from '../modules/inspector/application/use-cases/confirm-inspector-document-upload.use-case';
import { GetInspectorDocumentDownloadUrlUseCase } from '../modules/inspector/application/use-cases/get-inspector-document-download-url.use-case';
import { GetInspectorAvailabilityTemplateUseCase } from '../modules/inspector/application/use-cases/get-inspector-availability-template.use-case';
import { UpdateInspectorAvailabilityTemplateUseCase } from '../modules/inspector/application/use-cases/update-inspector-availability-template.use-case';
import { RegenerateInspectorAvailabilitySlotsUseCase } from '../modules/inspector/application/use-cases/regenerate-inspector-availability-slots.use-case';
import { GetInspectorAvailabilityTemplateForOperatorUseCase } from '../modules/inspector/application/use-cases/get-inspector-availability-template-for-operator.use-case';
import { PrismaInspectorAppointmentChecker } from '../modules/inspector/infrastructure/prisma-inspector-appointment-checker';
import type { InspectorRouteContainer } from '../modules/inspector/interfaces/inspector.routes';
import { SystemClock } from '../shared/domain/clock';
import type { InspectorNoticeRouteContainer } from '../modules/inspector-notice/interfaces/inspector-notice.routes';
import { PrismaInspectorNoticeRepository } from '../modules/inspector-notice/infrastructure/prisma-inspector-notice.repository';
import { PrismaInspectorDirectoryRepository } from '../modules/inspector-notice/infrastructure/prisma-inspector-directory.repository';
import { PrismaPushSubscriptionRepository } from '../modules/inspector-notice/infrastructure/prisma-push-subscription.repository';
import { WebPushSender } from '../modules/inspector-notice/infrastructure/web-push.sender';
import { DisabledPushSender } from '../modules/inspector-notice/infrastructure/disabled-push.sender';
import { ResolveNoticeRecipientsService } from '../modules/inspector-notice/application/services/resolve-notice-recipients';
import { PublishInspectorNoticeUseCase } from '../modules/inspector-notice/application/use-cases/publish-inspector-notice.use-case';
import { ArchiveInspectorNoticeUseCase } from '../modules/inspector-notice/application/use-cases/archive-inspector-notice.use-case';
import { ListInspectorNoticesUseCase } from '../modules/inspector-notice/application/use-cases/list-inspector-notices.use-case';
import { GetInspectorNoticeUseCase } from '../modules/inspector-notice/application/use-cases/get-inspector-notice.use-case';
import { ListMyInspectorNoticesUseCase } from '../modules/inspector-notice/application/use-cases/list-my-inspector-notices.use-case';
import { GetMyInspectorNoticeUseCase } from '../modules/inspector-notice/application/use-cases/get-my-inspector-notice.use-case';
import { MarkInspectorNoticeReadUseCase } from '../modules/inspector-notice/application/use-cases/mark-inspector-notice-read.use-case';
import { MarkAllMyInspectorNoticesReadUseCase } from '../modules/inspector-notice/application/use-cases/mark-all-my-inspector-notices-read.use-case';
import { CountMyUnreadInspectorNoticesUseCase } from '../modules/inspector-notice/application/use-cases/count-my-unread-inspector-notices.use-case';
import { GetPushConfigUseCase } from '../modules/inspector-notice/application/use-cases/get-push-config.use-case';
import { UpsertPushSubscriptionUseCase } from '../modules/inspector-notice/application/use-cases/upsert-push-subscription.use-case';
import { UnsubscribePushSubscriptionUseCase } from '../modules/inspector-notice/application/use-cases/unsubscribe-push-subscription.use-case';
import { PublishSystemInspectorNoticeUseCase } from '../modules/inspector-notice/application/use-cases/publish-system-inspector-notice.use-case';
import { HasRecentSystemInspectorNoticeUseCase } from '../modules/inspector-notice/application/use-cases/has-recent-system-inspector-notice.use-case';
import { DeliverInspectorNoticeUseCase } from '../modules/inspector-notice/application/use-cases/deliver-inspector-notice.use-case';
import { SweepUndeliveredInspectorNoticesUseCase } from '../modules/inspector-notice/application/use-cases/sweep-undelivered-inspector-notices.use-case';
import { AutoArchiveInspectorNoticesUseCase } from '../modules/inspector-notice/application/use-cases/auto-archive-inspector-notices.use-case';

// Authorization service
import { AuthorizationService } from '../shared/domain/authorization.service';

// Audit module
import { PrismaAuditLogRepository } from '../modules/audit/infrastructure/prisma-audit-log.repository';
import { PersistentAuditService } from '../modules/audit/application/services/persistent-audit.service';
// Feature 020: retention + preservation + PII mapping repositories
import { PrismaAuditRetentionCategoryRepository } from '../modules/audit/infrastructure/prisma-audit-retention-category.repository';
import { PrismaAuditPreservationRuleRepository } from '../modules/audit/infrastructure/prisma-audit-preservation-rule.repository';
import { PrismaAuditLegalHoldRepository } from '../modules/audit/infrastructure/prisma-audit-legal-hold.repository';
import { PrismaPiiFieldMappingRepository } from '../modules/audit/infrastructure/prisma-pii-field-mapping.repository';
import { PrismaDataSubjectErasureRequestRepository } from '../modules/audit/infrastructure/prisma-data-subject-erasure-request.repository';
import { PrismaErasurePiiResolver } from '../modules/audit/infrastructure/prisma-erasure-pii-resolver';
import { PrismaTenantPortalActivityScanner } from '../modules/audit/infrastructure/prisma-tenant-portal-activity-scanner';
import { ListAuditLogsUseCase } from '../modules/audit/application/use-cases/list-audit-logs.use-case';
import { PrismaAuditEntityLabelResolver } from '../modules/audit/infrastructure/prisma-audit-entity-label-resolver';
import type { AuditRouteContainer } from '../modules/audit/interfaces/audit.routes';
import type { AuditErasureRouteContainer } from '../modules/audit/interfaces/audit-erasure.routes';
import type { AuditRetentionRouteContainer } from '../modules/audit/interfaces/audit-retention.routes';
import { PreviewDataSubjectErasureUseCase } from '../modules/audit/application/use-cases/preview-data-subject-erasure.use-case';
import { ExecuteDataSubjectErasureUseCase } from '../modules/audit/application/use-cases/execute-data-subject-erasure.use-case';
import { GetDataSubjectErasureRequestUseCase } from '../modules/audit/application/use-cases/get-data-subject-erasure-request.use-case';
import { ListDataSubjectErasureRequestsUseCase } from '../modules/audit/application/use-cases/list-data-subject-erasure-requests.use-case';
import { UpsertRetentionCategoryUseCase } from '../modules/audit/application/use-cases/upsert-retention-category.use-case';
import { UpsertPreservationRuleUseCase } from '../modules/audit/application/use-cases/upsert-preservation-rule.use-case';
import { PlaceLegalHoldUseCase } from '../modules/audit/application/use-cases/place-legal-hold.use-case';
import { ReleaseLegalHoldUseCase } from '../modules/audit/application/use-cases/release-legal-hold.use-case';
import { UpsertPiiFieldMappingUseCase } from '../modules/audit/application/use-cases/upsert-pii-field-mapping.use-case';
import { TriggerRetentionRunUseCase } from '../modules/audit/application/use-cases/trigger-retention-run.use-case';
import { ListRetentionRunsUseCase } from '../modules/audit/application/use-cases/list-retention-runs.use-case';
import { ListRetentionCategoriesUseCase } from '../modules/audit/application/use-cases/list-retention-categories.use-case';
import { ListPreservationRulesUseCase } from '../modules/audit/application/use-cases/list-preservation-rules.use-case';
import { ListPiiFieldMappingsUseCase } from '../modules/audit/application/use-cases/list-pii-field-mappings.use-case';
import { DeletePreservationRuleUseCase } from '../modules/audit/application/use-cases/delete-preservation-rule.use-case';

// Service group module
import { PrismaServiceGroupRepository } from '../modules/service-group/infrastructure/prisma-service-group.repository';
import { CreateServiceGroupUseCase } from '../modules/service-group/application/use-cases/create-service-group.use-case';
import { AutoGroupIngoingOutgoingService } from '../modules/service-group/application/services/auto-group-ingoing-outgoing.service';
import { GetServiceGroupUseCase } from '../modules/service-group/application/use-cases/get-service-group.use-case';
import { ListServiceGroupsUseCase } from '../modules/service-group/application/use-cases/list-service-groups.use-case';
import { PublishServiceGroupUseCase } from '../modules/service-group/application/use-cases/publish-service-group.use-case';
import { AssignInspectorManuallyUseCase } from '../modules/service-group/application/use-cases/assign-inspector-manually.use-case';
import { AcceptOfferUseCase } from '../modules/service-group/application/use-cases/accept-offer.use-case';
import { GetMarketplaceOffersUseCase } from '../modules/service-group/application/use-cases/get-marketplace-offers.use-case';
import { GetMarketplaceOfferDetailUseCase } from '../modules/service-group/application/use-cases/get-marketplace-offer-detail.use-case';
import { CancelServiceGroupUseCase } from '../modules/service-group/application/use-cases/cancel-service-group.use-case';
import { RejectServiceGroupUseCase } from '../modules/service-group/application/use-cases/reject-service-group.use-case';
import { UpdateServiceGroupUseCase } from '../modules/service-group/application/use-cases/update-service-group.use-case';
import { RepublishServiceGroupUseCase } from '../modules/service-group/application/use-cases/republish-service-group.use-case';
import { UnpublishServiceGroupUseCase } from '../modules/service-group/application/use-cases/unpublish-service-group.use-case';
import type { ServiceGroupRouteContainer } from '../modules/service-group/interfaces/service-group.routes';
import type { MarketplaceRouteContainer } from '../modules/service-group/interfaces/marketplace.routes';

// Tenant portal module
import { PrismaRentalTenantPortalTokenRepository } from '../modules/rental-tenant-portal/infrastructure/prisma-rental-tenant-portal-token.repository';
import { PrismaRentalTenantPortalActivityRepository } from '../modules/rental-tenant-portal/infrastructure/prisma-rental-tenant-portal-activity.repository';
import { TokenService } from '../modules/rental-tenant-portal/domain/token.service';
import { MintPortalTokenService } from '../modules/rental-tenant-portal/domain/mint-portal-token.service';
import { GetPortalDataUseCase } from '../modules/rental-tenant-portal/application/use-cases/get-portal-data.use-case';
import { PrismaSatisfactionSurveyRepository } from '../modules/satisfaction-survey/infrastructure/prisma-satisfaction-survey.repository';
import { SubmitSatisfactionSurveyUseCase } from '../modules/satisfaction-survey/application/use-cases/submit-satisfaction-survey.use-case';
import { InviteSurveyOnDoneSubscriber } from '../modules/satisfaction-survey/application/subscribers/invite-survey-on-done.subscriber';
import { ListInspectorSurveysUseCase } from '../modules/satisfaction-survey/application/use-cases/list-inspector-surveys.use-case';
import { GetAppointmentSurveyUseCase } from '../modules/satisfaction-survey/application/use-cases/get-appointment-survey.use-case';
import { PrismaInspectorRatingReader } from '../modules/inspector/infrastructure/prisma-inspector-rating.reader';
import { ConfirmAppointmentUseCase } from '../modules/rental-tenant-portal/application/use-cases/confirm-appointment.use-case';
import { UpdateContactUseCase } from '../modules/rental-tenant-portal/application/use-cases/update-contact.use-case';
import { ReportUnavailabilityUseCase } from '../modules/rental-tenant-portal/application/use-cases/report-unavailability.use-case';
import { GeneratePortalTokenUseCase } from '../modules/rental-tenant-portal/application/use-cases/generate-portal-token.use-case';
import { ListPortalActivitiesUseCase } from '../modules/rental-tenant-portal/application/use-cases/list-portal-activities.use-case';
import { GetAvailableGroupsUseCase } from '../modules/rental-tenant-portal/application/use-cases/get-available-groups.use-case';
import { JoinGroupUseCase } from '../modules/rental-tenant-portal/application/use-cases/join-group.use-case';
import { PresignPortalIssuePhotoUseCase } from '../modules/rental-tenant-portal/application/use-cases/presign-portal-issue-photo.use-case';
import { ConfirmPortalIssuePhotoUseCase } from '../modules/rental-tenant-portal/application/use-cases/confirm-portal-issue-photo.use-case';
import { CreatePortalIssueUseCase } from '../modules/rental-tenant-portal/application/use-cases/create-portal-issue.use-case';
import { ListPortalIssuesUseCase } from '../modules/rental-tenant-portal/application/use-cases/list-portal-issues.use-case';
import type { RentalTenantPortalRouteContainer } from '../modules/rental-tenant-portal/interfaces/rental-tenant-portal.routes';

// Inspector execution module
import { PrismaInspectionExecutionRepository } from '../modules/inspector-execution/infrastructure/prisma-inspection-execution.repository';
import { PrismaInspectorFieldEventRepository } from '../modules/inspector-execution/infrastructure/prisma-inspector-field-event.repository';
import { PrismaIdempotencyService } from '../modules/inspector-execution/infrastructure/prisma-idempotency.service';
import { UnconfiguredStorageService } from '../modules/inspector-execution/infrastructure/unconfigured-storage.service';
import { SupabaseBrandingStorageService } from '../modules/tenant/infrastructure/supabase-branding-storage.service';
import { UnconfiguredBrandingStorageService } from '../modules/tenant/infrastructure/unconfigured-branding-storage.service';
import { UploadTenantLogoUseCase } from '../modules/tenant/application/use-cases/upload-tenant-logo.use-case';
import { DeleteTenantLogoUseCase } from '../modules/tenant/application/use-cases/delete-tenant-logo.use-case';
import { SupabaseStorageService } from '../modules/inspector-execution/infrastructure/supabase-storage.service';
import { PrismaServiceTypeReader } from '../modules/inspector-execution/infrastructure/prisma-service-type-reader';
import { PrismaContactReader } from '../modules/inspector-execution/infrastructure/prisma-contact-reader';
import { GetInspectorScheduleUseCase } from '../modules/inspector-execution/application/use-cases/get-inspector-schedule.use-case';
import { GetAppointmentDetailUseCase } from '../modules/inspector-execution/application/use-cases/get-appointment-detail.use-case';
import { StartInspectionUseCase } from '../modules/inspector-execution/application/use-cases/start-inspection.use-case';
import { FinishInspectionUseCase } from '../modules/inspector-execution/application/use-cases/finish-inspection.use-case';
import { PrismaPlatformSettingRepository } from '../modules/platform-settings/infrastructure/prisma-platform-setting.repository';
import { PlatformSettingsService } from '../modules/platform-settings/application/platform-settings.service';
import { ListPlatformSettingsUseCase } from '../modules/platform-settings/application/use-cases/list-platform-settings.use-case';
import { GetPlatformSettingUseCase } from '../modules/platform-settings/application/use-cases/get-platform-setting.use-case';
import { UpdatePlatformSettingUseCase } from '../modules/platform-settings/application/use-cases/update-platform-setting.use-case';
import { PLATFORM_SETTING_SAVE_HOOKS } from '../modules/platform-settings/application/platform-setting-save-hooks';
import type { PlatformSettingsRouteContainer } from '../modules/platform-settings/interfaces/platform-settings.routes';
import { ReopenExecutionUseCase } from '../modules/inspector-execution/application/use-cases/reopen-execution.use-case';
import { ReportCantDoUseCase } from '../modules/inspector-execution/application/use-cases/report-cant-do.use-case';
import { ReportLateNoticeUseCase } from '../modules/inspector-execution/application/use-cases/report-late-notice.use-case';
import { NotifyInspectorUnableService } from '../modules/inspector-execution/application/services/notify-inspector-unable.service';
import { NullPublishedStopStartReader } from '../modules/inspector-execution/domain/late-notice';
import { GetAppointmentFieldActivityUseCase } from '../modules/appointment/application/use-cases/get-appointment-field-activity.use-case';
import { SendCompletionRemindersUseCase } from '../modules/inspector-execution/application/use-cases/send-completion-reminders.use-case';
import { PrismaCompletionReminderReader } from '../modules/inspector-execution/infrastructure/prisma-completion-reminder.reader';
import type { InspectorExecutionRouteContainer } from '../modules/inspector-execution/interfaces/inspector-execution.routes';
import { GetExecutionDensityUseCase } from '../modules/inspector-execution/application/use-cases/get-execution-density.use-case';
import { PrismaExecutionDensityReader } from '../modules/inspector-execution/infrastructure/prisma-execution-density.reader';
import { ReliabilityMetricsService } from '../modules/reliability/application/reliability-metrics.service';
import { PrismaReliabilityFactsReader } from '../modules/reliability/infrastructure/prisma-reliability-facts.reader';
import { PrismaReliabilitySnapshotRepository } from '../modules/reliability/infrastructure/prisma-reliability-snapshot.repository';
import { ReliabilityIndexReader } from '../modules/reliability/application/reliability-index.reader';
import { ComputeReliabilitySnapshotsUseCase } from '../modules/reliability/application/use-cases/compute-reliability-snapshots.use-case';
import { EnsureTodaySnapshotUseCase } from '../modules/reliability/application/use-cases/ensure-today-snapshot.use-case';
import { GetReliabilityRankingUseCase } from '../modules/reliability/application/use-cases/get-reliability-ranking.use-case';
import { GetInspectorReliabilityUseCase } from '../modules/reliability/application/use-cases/get-inspector-reliability.use-case';
import { RecomputeReliabilityOnSettingsChangeSubscriber } from '../modules/reliability/application/subscribers/recompute-reliability-on-settings-change.subscriber';
import type { ReliabilityRouteContainer } from '../modules/reliability/interfaces/reliability.routes';
import { PrismaGoalRepository, PrismaGoalScopeReader } from '../modules/inspector-program/infrastructure/prisma-goal.repository';
import { PrismaRewardAwardRepository } from '../modules/inspector-program/infrastructure/prisma-reward-award.repository';
import { PrismaGoalPeriodClosureRepository } from '../modules/inspector-program/infrastructure/prisma-goal-period-closure.repository';
import { PrismaProgramInspectorReader } from '../modules/inspector-program/infrastructure/prisma-program-inspector.reader';
import type { IRewardAwardApprovalHook } from '../modules/inspector-program/domain/reward-award-approval.hook';
import { BonusLedgerHook } from '../modules/inspector-program/application/bonus-ledger.hook';
import { CloseGoalPeriodsUseCase } from '../modules/inspector-program/application/use-cases/close-goal-periods.use-case';
import {
  RunInspectorProgramDailyUseCase,
  ScheduleMessagesRunStep,
} from '../modules/inspector-program/application/use-cases/run-inspector-program-daily.use-case';
import { ListRewardAwardsUseCase } from '../modules/inspector-program/application/use-cases/list-reward-awards.use-case';
import { GetProgramPeriodSummaryUseCase } from '../modules/inspector-program/application/use-cases/get-program-period-summary.use-case';
import { CreateGoalUseCase } from '../modules/inspector-program/application/use-cases/create-goal.use-case';
import { UpdateGoalUseCase } from '../modules/inspector-program/application/use-cases/update-goal.use-case';
import { ListGoalsUseCase } from '../modules/inspector-program/application/use-cases/list-goals.use-case';
import { GetGoalUseCase } from '../modules/inspector-program/application/use-cases/get-goal.use-case';
import { ListProgramPeriodsUseCase } from '../modules/inspector-program/application/use-cases/list-program-periods.use-case';
import { ApproveRewardAwardUseCase } from '../modules/inspector-program/application/use-cases/approve-reward-award.use-case';
import { VoidRewardAwardUseCase } from '../modules/inspector-program/application/use-cases/void-reward-award.use-case';
import { RegionGoalUsageChecker } from '../modules/inspector-program/application/region-goal-usage-checker';
import { InspectorProgramStandingService } from '../modules/inspector-program/application/inspector-program-standing.service';
import { GetInspectorProgramUseCase } from '../modules/inspector-program/application/use-cases/get-inspector-program.use-case';
import { PrismaRecentRewardAwardReader } from '../modules/inspector-program/infrastructure/prisma-recent-reward-award.reader';
import { F02RecentProgramNoticeReader } from '../modules/inspector-program/infrastructure/f02-recent-program-notice.reader';
import { SendGoalReachedMessagesStep } from '../modules/inspector-program/application/steps/send-goal-reached-messages.step';
import { SendLevelChangeMessagesStep } from '../modules/inspector-program/application/steps/send-level-change-messages.step';
import { SendStreakRiskMessagesStep } from '../modules/inspector-program/application/steps/send-streak-risk-messages.step';
import { OfferEarlyAccessPolicy } from '../modules/inspector-program/application/offer-early-access.policy';
import { prepareInspectorProgramSettingForSave } from '../modules/inspector-program/application/prepare-inspector-program-setting-for-save';
import type { InspectorProgramRouteContainer } from '../modules/inspector-program/interfaces/inspector-program.routes';
import type { ExecutionDensityRouteContainer } from '../modules/inspector-execution/interfaces/execution-density.routes';
// Property files & issues (F10)
import { PrismaPropertyFileRepository } from '../modules/property-file/infrastructure/prisma-property-file.repository';
import { PrismaPropertyIssueRepository } from '../modules/property-file/infrastructure/prisma-property-issue.repository';
import { InspectorAppointmentVisibilityAdapter } from '../modules/property-file/infrastructure/inspector-appointment-visibility.adapter';
import { PropertyScopeService } from '../modules/property-file/application/property-scope.service';
import { PresignPropertyFileUploadUseCase } from '../modules/property-file/application/use-cases/presign-property-file-upload.use-case';
import { ConfirmPropertyFileUploadUseCase } from '../modules/property-file/application/use-cases/confirm-property-file-upload.use-case';
import { ListPropertyFilesUseCase } from '../modules/property-file/application/use-cases/list-property-files.use-case';
import { GetPropertyFileDownloadUrlUseCase } from '../modules/property-file/application/use-cases/get-property-file-download-url.use-case';
import { AddPropertyFileVersionUseCase } from '../modules/property-file/application/use-cases/add-property-file-version.use-case';
import { DeletePropertyFileUseCase } from '../modules/property-file/application/use-cases/delete-property-file.use-case';
import { CreatePropertyIssueUseCase } from '../modules/property-file/application/use-cases/create-property-issue.use-case';
import { MarkPropertyIssueAsSeenUseCase } from '../modules/property-file/application/use-cases/mark-property-issue-seen.use-case';
import { DeletePropertyIssueUseCase } from '../modules/property-file/application/use-cases/delete-property-issue.use-case';
import { ListPropertyIssuesUseCase } from '../modules/property-file/application/use-cases/list-property-issues.use-case';
import { CountUnseenPropertyIssuesUseCase } from '../modules/property-file/application/use-cases/count-unseen-property-issues.use-case';
import { PropertyFileRetentionWorker } from '../modules/property-file/infrastructure/workers/property-file-retention.worker';
import type { PropertyFileRouteContainer } from '../modules/property-file/interfaces/property-file.routes';
import type { PropertyIssueRouteContainer } from '../modules/property-file/interfaces/property-issue.routes';
// Inspector document submission (D-#27)
import { PrismaInspectorDocumentSubmissionRepository } from '../modules/inspector-document/infrastructure/prisma-inspector-document-submission.repository';
import { PrismaInspectorDocumentExpiryReminderRepository } from '../modules/inspector-document/infrastructure/prisma-inspector-document-expiry-reminder.repository';
import { PrismaInspectorVerifiedExpiryReader } from '../modules/inspector-document/infrastructure/prisma-inspector-verified-expiry.reader';
import { InspectorDocumentObjectRetentionService } from '../modules/inspector-document/application/services/inspector-document-object-retention.service';
import { PresignInspectorDocumentUseCase } from '../modules/inspector-document/application/use-cases/presign-inspector-document.use-case';
import { ConfirmInspectorDocumentSubmissionUseCase } from '../modules/inspector-document/application/use-cases/confirm-inspector-document-submission.use-case';
import { ListMyInspectorDocumentSubmissionsUseCase } from '../modules/inspector-document/application/use-cases/list-my-inspector-document-submissions.use-case';
import { ListInspectorDocumentReviewQueueUseCase } from '../modules/inspector-document/application/use-cases/list-inspector-document-review-queue.use-case';
import { GetInspectorDocumentSubmissionUseCase } from '../modules/inspector-document/application/use-cases/get-inspector-document-submission.use-case';
import { ApproveInspectorDocumentSubmissionUseCase } from '../modules/inspector-document/application/use-cases/approve-inspector-document-submission.use-case';
import { RejectInspectorDocumentSubmissionUseCase } from '../modules/inspector-document/application/use-cases/reject-inspector-document-submission.use-case';
import { InspectorDocumentExpiryReminderWorker } from '../modules/inspector-document/infrastructure/workers/inspector-document-expiry-reminder.worker';
import type { InspectorDocumentRouteContainer } from '../modules/inspector-document/interfaces/inspector-document.routes';
import { GetLiveDayUseCase } from '../modules/live-day/application/use-cases/get-live-day.use-case';
import { GetLockedTimeUseCase } from '../modules/live-day/application/use-cases/get-locked-time.use-case';
import { PrismaLiveDayReadRepository } from '../modules/live-day/infrastructure/prisma-live-day.read-repository';
import type { LiveDayRouteContainer } from '../modules/live-day/interfaces/live-day.routes';

// Billing module
import { PrismaFinancialEntryRepository } from '../modules/billing/infrastructure/prisma-financial-entry.repository';
import { PrismaInspectorInvoiceRepository } from '../modules/billing/infrastructure/prisma-inspector-invoice.repository';
import { CreateFinancialEntriesOnDoneUseCase } from '../modules/billing/application/use-cases/create-financial-entries-on-done.use-case';
import { ListFinancialEntriesUseCase } from '../modules/billing/application/use-cases/list-financial-entries.use-case';
import { GetFinancialEntryUseCase } from '../modules/billing/application/use-cases/get-financial-entry.use-case';
import { GetFinancialSummaryUseCase } from '../modules/billing/application/use-cases/get-financial-summary.use-case';
import { ApproveFinancialEntryUseCase } from '../modules/billing/application/use-cases/approve-financial-entry.use-case';
import { CancelFinancialEntryUseCase } from '../modules/billing/application/use-cases/cancel-financial-entry.use-case';
import { CreateManualAdjustmentUseCase } from '../modules/billing/application/use-cases/create-manual-adjustment.use-case';
import { CreateRefundUseCase } from '../modules/billing/application/use-cases/create-refund.use-case';
import { ListInvoicesUseCase } from '../modules/billing/application/use-cases/list-invoices.use-case';
import { GetInvoiceUseCase } from '../modules/billing/application/use-cases/get-invoice.use-case';
import { DownloadInvoiceUseCase } from '../modules/billing/application/use-cases/download-invoice.use-case';
import { MarkInvoicePaidUseCase } from '../modules/billing/application/use-cases/mark-invoice-paid.use-case';
import { BatchMarkInvoicesPaidUseCase } from '../modules/billing/application/use-cases/batch-mark-invoices-paid.use-case';
import { ReverseInvoicePaymentUseCase } from '../modules/billing/application/use-cases/reverse-invoice-payment.use-case';
import { GetReconciliationSummaryUseCase } from '../modules/billing/application/use-cases/get-reconciliation-summary.use-case';
import { GetInvoiceSummaryUseCase } from '../modules/billing/application/use-cases/get-invoice-summary.use-case';
import { VoidFinancialEntryUseCase } from '../modules/billing/application/use-cases/void-financial-entry.use-case';
import { UpdateFinancialEntryUseCase } from '../modules/billing/application/use-cases/update-financial-entry.use-case';
import { ApproveDraftInvoiceUseCase } from '../modules/billing/application/use-cases/approve-draft-invoice.use-case';
import { RejectDraftInvoiceUseCase } from '../modules/billing/application/use-cases/reject-draft-invoice.use-case';
import { ExportAgencyFinancialUseCase } from '../modules/billing/application/use-cases/export-agency-financial.use-case';
import type { BillingRouteContainer } from '../modules/billing/interfaces/billing.routes';

// Report module
import { PrismaReportRepository } from '../modules/report/infrastructure/prisma-report.repository';
import { StubReportStorageService } from '../modules/report/infrastructure/stub-report-storage.service';
import { SupabaseReportStorageService } from '../modules/report/infrastructure/supabase-report-storage.service';
import { ExcelJsXlsxGenerator } from '../modules/report/infrastructure/exceljs-xlsx-generator';
import { PrismaReportDataReader } from '../modules/report/infrastructure/prisma-report-data-reader';
import { StubJobQueue } from '../shared/infrastructure/stub-job-queue';
import { PgBossJobQueue } from '../shared/infrastructure/pgboss-job-queue';
import { RequestReportUseCase } from '../modules/report/application/use-cases/request-report.use-case';
import { GetReportStatusUseCase } from '../modules/report/application/use-cases/get-report-status.use-case';
import { DownloadReportUseCase } from '../modules/report/application/use-cases/download-report.use-case';
import { ListReportsUseCase } from '../modules/report/application/use-cases/list-reports.use-case';
import { ProcessReportJobUseCase } from '../modules/report/application/use-cases/process-report-job.use-case';
import type { ReportRouteContainer } from '../modules/report/interfaces/report.routes';

// Notification module
import { PrismaNotificationRepository } from '../modules/notification/infrastructure/prisma-notification.repository';
import { PrismaNotificationTemplateRepository } from '../modules/notification/infrastructure/prisma-notification-template.repository';
import { PrismaNotificationAttemptRepository } from '../modules/notification/infrastructure/prisma-notification-attempt.repository';
import { createTenantSettingsReader } from '../modules/notification/infrastructure/prisma-tenant-settings.reader';
import { createAppointmentFlowTypeReader } from '../modules/notification/infrastructure/prisma-appointment-flow-type.reader';
import { createAgencyForwardRecipientReader } from '../modules/notification/infrastructure/prisma-agency-forward-recipient.reader';
import { TemplateRendererService } from '../modules/notification/domain/template-renderer.service';
import { SendNotificationUseCase } from '../modules/notification/application/use-cases/send-notification.use-case';
import { RetryNotificationUseCase } from '../modules/notification/application/use-cases/retry-notification.use-case';
import { HandleProviderWebhookUseCase } from '../modules/notification/application/use-cases/handle-provider-webhook.use-case';
import { ListNotificationsUseCase } from '../modules/notification/application/use-cases/list-notifications.use-case';
import { GetNotificationUseCase } from '../modules/notification/application/use-cases/get-notification.use-case';
import { UpsertNotificationTemplateUseCase } from '../modules/notification/application/use-cases/upsert-notification-template.use-case';
import { DeleteNotificationTemplateUseCase } from '../modules/notification/application/use-cases/delete-notification-template.use-case';
import { SendTestNotificationUseCase } from '../modules/notification/application/use-cases/send-test-notification.use-case';
import { ListNotificationTemplatesUseCase } from '../modules/notification/application/use-cases/list-notification-templates.use-case';
import { CreateNotificationUseCase } from '../modules/notification/application/use-cases/create-notification.use-case';
import { PollRetryableNotificationsUseCase } from '../modules/notification/application/use-cases/poll-retryable-notifications.use-case';
import { PollSmsDeliveryUseCase } from '../modules/notification/application/use-cases/poll-sms-delivery.use-case';
import { DispatchRemindersUseCase } from '../modules/notification/application/use-cases/dispatch-reminders.use-case';
import { DispatchEscalationsUseCase } from '../modules/notification/application/use-cases/dispatch-escalations.use-case';
import { PrismaTenantEtaPlanReader } from '../modules/tenant-eta/infrastructure/prisma-tenant-eta-plan.reader';
import type { ITenantEtaPlanReader } from '../modules/tenant-eta/domain/tenant-eta-plan.reader';
import { PrismaTenantEtaNoticeLog } from '../modules/tenant-eta/infrastructure/prisma-tenant-eta-notice-log';
import { TenantEtaNotifier } from '../modules/tenant-eta/application/tenant-eta-notifier.service';
import { SendMorningEtaNoticesUseCase } from '../modules/tenant-eta/application/use-cases/send-morning-eta-notices.use-case';
import { EvaluateTenantEtaUseCase } from '../modules/tenant-eta/application/use-cases/evaluate-tenant-eta.use-case';
import { SweepTenantEtaDelaysUseCase } from '../modules/tenant-eta/application/use-cases/sweep-tenant-eta-delays.use-case';
import { EnqueueTenantEtaOnDoneSubscriber } from '../modules/tenant-eta/application/subscribers/enqueue-tenant-eta-on-done.subscriber';
import { EnqueueTenantEtaOnCantDoSubscriber } from '../modules/tenant-eta/application/subscribers/enqueue-tenant-eta-on-cant-do.subscriber';
import { EnqueueTenantEtaOnLateNoticeSubscriber } from '../modules/tenant-eta/application/subscribers/enqueue-tenant-eta-on-late-notice.subscriber';
import { BuildNotificationPayloadService } from '../modules/notification/domain/build-notification-payload.service';
import { AppointmentCodeFormatter } from '../modules/appointment/domain/appointment-code.formatter';
import type { NotificationRouteContainer } from '../modules/notification/interfaces/notification.routes';
import { createWebhookSignatureValidator } from '../modules/notification/infrastructure/webhook-signature-validator';
import { SanitizeHtmlService } from '../modules/notification/infrastructure/sanitize-html.service';
import { HtmlToTextService } from '../modules/notification/infrastructure/html-to-text.service';
import { RenderTemplatePreviewUseCase } from '../modules/notification/application/use-cases/render-template-preview.use-case';
import { GetTemplateDefaultUseCase } from '../modules/notification/application/use-cases/get-template-default.use-case';

// Notification handlers
import { NotifyOnStatusTransitionHandler } from '../modules/notification/application/handlers/notify-on-status-transition.handler';
import { NotifyOnAdminRescheduleHandler } from '../modules/notification/application/handlers/notify-on-admin-reschedule.handler';
import { NotifyOnRentalTenantPortalActionHandler } from '../modules/notification/application/handlers/notify-on-rental-tenant-portal-action.handler';

// Workers
import { CleanupSessionsWorker } from '../modules/auth/infrastructure/workers/cleanup-sessions.worker';
import { KeyExpiryCheckWorker } from '../modules/auth/infrastructure/workers/key-expiry-check.worker';
import { ExpireFilesWorker } from '../modules/report/infrastructure/workers/expire-files.worker';
import { GenerateInvoiceFileWorker } from '../modules/billing/infrastructure/workers/generate-invoice-file.worker';
import { PdfKitInvoicePdfGenerator } from '../modules/billing/infrastructure/pdfkit-invoice-pdf.generator';
import { ExpireTokensWorker } from '../modules/rental-tenant-portal/infrastructure/workers/expire-tokens.worker';
import { NotifyStuckInspectionsWorker } from '../modules/inspector-execution/infrastructure/workers/notify-stuck.worker';
import { AuditRetentionWorker } from '../modules/audit/infrastructure/workers/audit-retention.worker';

// Dashboard module
import { PrismaDashboardRepository } from '../modules/dashboard/infrastructure/prisma-dashboard.repository';
import { GetDashboardStatsUseCase } from '../modules/dashboard/application/use-cases/get-dashboard-stats.use-case';
import { PrismaDashboardAnalyticsRepository } from '../modules/dashboard/infrastructure/prisma-dashboard-analytics.repository';
import { GetDashboardAnalyticsUseCase } from '../modules/dashboard/application/use-cases/get-dashboard-analytics.use-case';
import { GetAnalyticsHeatmapUseCase } from '../modules/dashboard/application/use-cases/get-analytics-heatmap.use-case';
import { PrismaInspectorWorkloadRepository } from '../modules/dashboard/infrastructure/prisma-inspector-workload.repository';
import { GetInspectorWorkloadUseCase } from '../modules/dashboard/application/use-cases/get-inspector-workload.use-case';
import type { DashboardRouteContainer } from '../modules/dashboard/interfaces/dashboard.routes';

// Service region module
import { PrismaServiceRegionRepository } from '../modules/service-region/infrastructure/prisma-service-region.repository';
import { CreateServiceRegionUseCase } from '../modules/service-region/application/use-cases/create-service-region.use-case';
import { UpdateServiceRegionUseCase } from '../modules/service-region/application/use-cases/update-service-region.use-case';
import { GetServiceRegionUseCase } from '../modules/service-region/application/use-cases/get-service-region.use-case';
import { ListServiceRegionsUseCase } from '../modules/service-region/application/use-cases/list-service-regions.use-case';
import { DeactivateServiceRegionUseCase } from '../modules/service-region/application/use-cases/deactivate-service-region.use-case';
import { ReactivateServiceRegionUseCase } from '../modules/service-region/application/use-cases/reactivate-service-region.use-case';
import { DeleteServiceRegionUseCase } from '../modules/service-region/application/use-cases/delete-service-region.use-case';
import { ResolveRegionsUseCase } from '../modules/service-region/application/use-cases/resolve-regions.use-case';
import { NotifyInspectorsOnRegionDeactivationHandler } from '../modules/service-region/application/handlers/notify-inspectors-on-region-deactivation.handler';
import { SERVICE_REGION_EVENTS } from '../shared/application/events/domain-event-bus';
import type { ServiceRegionRouteContainer } from '../modules/service-region/interfaces/service-region.routes';

// Contact module
import { PrismaContactRepository } from '../modules/contact/infrastructure/prisma-contact.repository';
import { CreateContactUseCase } from '../modules/contact/application/use-cases/create-contact.use-case';
import { UpdateContactUseCase as UpdateContactRegistryUseCase } from '../modules/contact/application/use-cases/update-contact.use-case';
import { GetContactUseCase } from '../modules/contact/application/use-cases/get-contact.use-case';
import { ListContactsUseCase } from '../modules/contact/application/use-cases/list-contacts.use-case';
import type { ContactRouteContainer } from '../modules/contact/interfaces/http/contact.routes';

// App-credential module
import { PrismaAppCredentialRepository } from '../modules/app-credential/infrastructure/prisma-app-credential.repository';
import { CreateAppCredentialUseCase } from '../modules/app-credential/application/use-cases/create-app-credential.use-case';
import { UpdateAppCredentialUseCase } from '../modules/app-credential/application/use-cases/update-app-credential.use-case';
import { GetAppCredentialUseCase } from '../modules/app-credential/application/use-cases/get-app-credential.use-case';
import { ListAppCredentialsUseCase } from '../modules/app-credential/application/use-cases/list-app-credentials.use-case';
import type { AppCredentialRouteContainer } from '../modules/app-credential/interfaces/http/app-credential.routes';
import type { IntegrationRouteContainer } from '../modules/integration/interfaces/http/integration.routes';
import { ListIntegrationsUseCase } from '../modules/integration/application/use-cases/list-integrations.use-case';
import { UpsertIntegrationSettingUseCase } from '../modules/integration/application/use-cases/upsert-integration-setting.use-case';
import { DeleteIntegrationSettingUseCase } from '../modules/integration/application/use-cases/delete-integration-setting.use-case';
import { TestIntegrationConnectionUseCase } from '../modules/integration/application/use-cases/test-integration-connection.use-case';
import { HttpIntegrationConnectionTester } from '../modules/integration/infrastructure/integration-connection-tester';
import { PrismaApiKeyRepository } from '../modules/integration/infrastructure/prisma-api-key.repository';
import { CreateApiKeyUseCase } from '../modules/integration/application/use-cases/create-api-key.use-case';
import { ListApiKeysUseCase } from '../modules/integration/application/use-cases/list-api-keys.use-case';
import { RevokeApiKeyUseCase } from '../modules/integration/application/use-cases/revoke-api-key.use-case';

// Fy agent module (external WhatsApp bot API)
import type { FyRouteContainer } from '../modules/fy/interfaces/fy.routes';
import { PrismaFyRepository } from '../modules/fy/infrastructure/prisma-fy.repository';
import { FindFyAppointmentsByPhoneUseCase } from '../modules/fy/application/use-cases/find-fy-appointments-by-phone.use-case';
import { GetFyAppointmentUseCase } from '../modules/fy/application/use-cases/get-fy-appointment.use-case';
import { GetFyAgencyUseCase } from '../modules/fy/application/use-cases/get-fy-agency.use-case';
import { GetFyAvailableDatesUseCase } from '../modules/fy/application/use-cases/get-fy-available-dates.use-case';
import { AddFyAppointmentNoteUseCase } from '../modules/fy/application/use-cases/add-fy-appointment-note.use-case';
import { UpdateFyAppointmentContactUseCase } from '../modules/fy/application/use-cases/update-fy-appointment-contact.use-case';
import { ResendFyNoticeUseCase } from '../modules/fy/application/use-cases/resend-fy-notice.use-case';
import { NotifyOnGroupAcceptedSubscriber } from '../modules/notification/application/subscribers/notify-on-group-accepted.subscriber';
import { NotifyOnGroupInspectorChangeSubscriber } from '../modules/notification/application/subscribers/notify-on-group-inspector-change.subscriber';
import { ChangeGroupInspectorUseCase } from '../modules/service-group/application/use-cases/change-group-inspector.use-case';
import { ChangeGroupScheduleUseCase } from '../modules/service-group/application/use-cases/change-group-schedule.use-case';
import { ForceConfirmGroupUseCase } from '../modules/service-group/application/use-cases/force-confirm-group.use-case';
import { createApiKeyAuthMiddleware } from '../shared/interfaces/api-key-auth-middleware';
import { createAuthMiddleware, setDefaultTimezoneResolver } from '../shared/interfaces/auth-middleware';
import { createEffectiveTimezoneResolver } from '../shared/infrastructure/effective-timezone-resolver';
import { CachedTenantTimezoneLookup } from '../shared/infrastructure/cached-tenant-timezone.lookup';

// Appointment module
import { PrismaAppointmentRepository } from '../modules/appointment/infrastructure/prisma-appointment.repository';
import { CreateAppointmentUseCase } from '../modules/appointment/application/use-cases/create-appointment.use-case';
import { GetAppointmentUseCase } from '../modules/appointment/application/use-cases/get-appointment.use-case';
import { ListAppointmentsUseCase } from '../modules/appointment/application/use-cases/list-appointments.use-case';
import { ListAppointmentSuburbsUseCase } from '../modules/appointment/application/use-cases/list-appointment-suburbs.use-case';
import { ExportAppointmentsUseCase } from '../modules/appointment/application/use-cases/export-appointments.use-case';
import { UpdateAppointmentUseCase } from '../modules/appointment/application/use-cases/update-appointment.use-case';
import { ExecuteStatusTransitionUseCase } from '../modules/appointment/application/use-cases/execute-status-transition.use-case';
import { PerformCrossCheckUseCase } from '../modules/appointment/application/use-cases/perform-cross-check.use-case';
import { ForceManualTenantConfirmationUseCase } from '../modules/appointment/application/use-cases/force-manual-confirmation.use-case';
import { SetRentalTenantAvailabilityUseCase } from '../modules/appointment/application/use-cases/set-rental-tenant-availability.use-case';
import { PreviewAppointmentImportUseCase } from '../modules/appointment/application/use-cases/preview-appointment-import.use-case';
import { CommitAppointmentImportUseCase } from '../modules/appointment/application/use-cases/commit-appointment-import.use-case';
import { ExportAppointmentImportErrorsUseCase } from '../modules/appointment/application/use-cases/export-appointment-import-errors.use-case';
import { GetImportStatusUseCase } from '../modules/appointment/application/use-cases/get-import-status.use-case';
import { CompensateFinancialOnDoneRejectedHandler } from '../modules/appointment/application/handlers/compensate-financial-on-done-rejected.handler';
import { APPOINTMENT_EVENTS } from '../shared/application/events/domain-event-bus';
import { PLATFORM_SETTING_EVENTS } from '../shared/application/events/domain-event-bus';
import { DeleteAppointmentUseCase } from '../modules/appointment/application/use-cases/delete-appointment.use-case';
import { BulkEditAppointmentsUseCase } from '../modules/appointment/application/use-cases/bulk-edit-appointments.use-case';
import { BulkCrossCheckDoneUseCase } from '../modules/appointment/application/use-cases/bulk-cross-check-done.use-case';
import { BulkResendReminderUseCase } from '../modules/appointment/application/use-cases/bulk-resend-reminder.use-case';
import { BulkCancelAppointmentsUseCase } from '../modules/appointment/application/use-cases/bulk-cancel-appointments.use-case';
import { BulkRescheduleAppointmentsUseCase } from '../modules/appointment/application/use-cases/bulk-reschedule-appointments.use-case';
import { BulkStatusTransitionUseCase } from '../modules/appointment/application/use-cases/bulk-status-transition.use-case';
import { BulkAssignInspectorUseCase } from '../modules/appointment/application/use-cases/bulk-assign-inspector.use-case';
import { BulkReopenForRescheduleUseCase } from '../modules/appointment/application/use-cases/bulk-reopen-for-reschedule.use-case';
import { AddAppointmentsToGroupUseCase } from '../modules/service-group/application/use-cases/add-appointments-to-group.use-case';
import { CheckAppointmentsEligibilityForGroupUseCase } from '../modules/service-group/application/use-cases/check-appointments-eligibility-for-group.use-case';
import { FindAddableGroupsForAppointmentsUseCase } from '../modules/service-group/application/use-cases/find-addable-groups-for-appointments.use-case';
import { FindMoveTargetGroupsForAppointmentsUseCase } from '../modules/service-group/application/use-cases/find-move-target-groups-for-appointments.use-case';
import { MoveAppointmentsToGroupUseCase } from '../modules/service-group/application/use-cases/move-appointments-to-group.use-case';
import { GetGroupPortalLinkPlanUseCase } from '../modules/service-group/application/use-cases/get-group-portal-link-plan.use-case';
import { SendGroupPortalLinksUseCase } from '../modules/service-group/application/use-cases/send-group-portal-links.use-case';
import { GetAvailablePeriodsUseCase } from '../modules/billing/application/use-cases/get-available-periods.use-case';
import { GetInspectorEarningsSummaryUseCase } from '../modules/billing/application/use-cases/get-inspector-earnings-summary.use-case';
import { PreviewInvoiceUseCase } from '../modules/billing/application/use-cases/preview-invoice.use-case';
import { RequestInvoiceUseCase } from '../modules/billing/application/use-cases/request-invoice.use-case';
import { ReopenForRescheduleUseCase } from '../modules/appointment/application/use-cases/reopen-for-reschedule.use-case';
import { PrismaAppointmentImportRepository } from '../modules/appointment/infrastructure/prisma-appointment-import.repository';
import { AppointmentImportFileParser } from '../modules/appointment/infrastructure/appointment-import-parser';
import { AppointmentImportRowResolver } from '../modules/appointment/application/services/appointment-import-row-resolver';
import { AppointmentImportCommitWorker } from '../modules/appointment/infrastructure/workers/appointment-import-commit.worker';
import { SweepAbandonedAppointmentImportsWorker } from '../modules/appointment/infrastructure/workers/sweep-abandoned-appointment-imports.worker';
import { ImportGeocodeVerifier } from '../modules/property/application/services/import-geocode-verifier';
import { RejectUnconfirmedAppointmentsUseCase } from '../modules/appointment/application/use-cases/reject-unconfirmed-appointments.use-case';
import { RejectUnconfirmedWorker } from '../modules/appointment/infrastructure/workers/reject-unconfirmed.worker';
import { CancelEmptyGroupService } from '../modules/service-group/application/services/cancel-empty-group.service';
import { CancelEmptyGroupOnTransitionSubscriber } from '../modules/service-group/application/subscribers/cancel-empty-group-on-transition.subscriber';
import { ArchiveCompletionRemindersSubscriber } from '../modules/inspector-execution/application/subscribers/archive-completion-reminders.subscriber';
// Report sync "awaiting sync" tracked state (#8).
import { PrismaReportSyncReader } from '../modules/inspector-execution/infrastructure/prisma-report-sync.reader';
import { DeclareReportSyncPendingUseCase } from '../modules/inspector-execution/application/use-cases/declare-report-sync-pending.use-case';
import { ClearReportSyncPendingUseCase } from '../modules/inspector-execution/application/use-cases/clear-report-sync-pending.use-case';
import { ListReportSyncPendingUseCase } from '../modules/inspector-execution/application/use-cases/list-report-sync-pending.use-case';
import { ListInspectorReportSyncPendingUseCase } from '../modules/inspector-execution/application/use-cases/list-inspector-report-sync-pending.use-case';
import { AlertStuckReportSyncUseCase } from '../modules/inspector-execution/application/use-cases/alert-stuck-report-sync.use-case';
import { AlertStuckReportSyncWorker } from '../modules/inspector-execution/infrastructure/workers/alert-stuck-report-sync.worker';
import { NotifyReportSyncStuckService } from '../modules/inspector-execution/application/services/notify-report-sync-stuck.service';
import { ClearReportSyncOnReopenSubscriber } from '../modules/inspector-execution/application/subscribers/clear-report-sync-on-reopen.subscriber';
import type { ReportSyncRouteContainer } from '../modules/inspector-execution/interfaces/report-sync.routes';
import { CancelEmptyServiceGroupsUseCase } from '../modules/service-group/application/use-cases/cancel-empty-service-groups.use-case';
import { CancelEmptyGroupsWorker } from '../modules/service-group/infrastructure/workers/cancel-empty-groups.worker';
import { ExpireStaleOffersUseCase } from '../modules/service-group/application/use-cases/expire-stale-offers.use-case';
import { ExpireStaleOffersWorker } from '../modules/service-group/infrastructure/workers/expire-stale-offers.worker';
import { NotifyOffersExpiredService } from '../modules/service-group/application/services/notify-offers-expired.service';
import { GetPortalLinkUseCase } from '../modules/rental-tenant-portal/application/use-cases/get-portal-link.use-case';
import { PrismaConfirmationCycleRepository } from '../modules/appointment/infrastructure/prisma-confirmation-cycle.repository';
import { ConfirmationCycleService } from '../modules/appointment/application/services/confirmation-cycle.service';
import { Aes256GcmService } from '../shared/infrastructure/crypto/aes-256-gcm.service';
import { PrismaIntegrationSettingRepository } from '../modules/integration/infrastructure/prisma-integration-setting.repository';
import { IntegrationConfigResolver } from '../modules/integration/infrastructure/integration-config-resolver';
import {
  DynamicAddressLookupService,
  DynamicEmailProvider,
  DynamicGeocodingService,
  DynamicRoutingService,
  DynamicSmsProvider,
} from '../modules/integration/infrastructure/dynamic-providers';
import { PostgresRoutingRateLimiter } from '../modules/day-plan/infrastructure/routing/postgres-routing-rate-limiter';
import { StubRoutingService } from '../modules/day-plan/infrastructure/routing/stub-routing.service';
import { PlanRouteService } from '../modules/day-plan/application/services/plan-route.service';
import { PrismaDayPlanRepository } from '../modules/day-plan/infrastructure/prisma-day-plan.repository';
import { PrismaDayPlanInputReader } from '../modules/day-plan/infrastructure/prisma-day-plan-input.reader';
import { ComputeDayPlanUseCase } from '../modules/day-plan/application/use-cases/compute-day-plan.use-case';
import { GetMyDayPlanUseCase } from '../modules/day-plan/application/use-cases/get-my-day-plan.use-case';
import { SaveDayPlanOrderUseCase } from '../modules/day-plan/application/use-cases/save-day-plan-order.use-case';
import { RecalculateDayPlanUseCase } from '../modules/day-plan/application/use-cases/recalculate-day-plan.use-case';
import { PublishDayPlansUseCase } from '../modules/day-plan/application/use-cases/publish-day-plans.use-case';
import { GetRouteEtaAccuracyUseCase } from '../modules/day-plan/application/use-cases/get-route-eta-accuracy.use-case';
import { GetDayPlanSheetUseCase } from '../modules/day-plan/application/use-cases/get-day-plan-sheet.use-case';
import { PreviewRouteWeightsUseCase } from '../modules/day-plan/application/use-cases/preview-route-weights.use-case';
import { PreviewDayPlanOrderUseCase } from '../modules/day-plan/application/use-cases/preview-day-plan-order.use-case';
import {
  DayPlanSheetRenderer,
  PdfKitDayPlanSheetGenerator,
} from '../modules/day-plan/infrastructure/day-plan-sheet.renderer';
import {
  SetDayPlanOriginUseCase,
  ClearDayPlanOriginUseCase,
} from '../modules/day-plan/application/use-cases/day-plan-origin.use-case';
import { GetFreshStopForAppointmentUseCase } from '../modules/day-plan/application/use-cases/get-fresh-stop-for-appointment.use-case';
import { MarkDayPlansStaleSubscriber } from '../modules/day-plan/application/subscribers/mark-day-plans-stale.subscriber';
import { PrismaGroupAppointmentReader } from '../modules/day-plan/infrastructure/prisma-group-appointment.reader';
import type { DayPlanRouteContainer } from '../modules/day-plan/interfaces/day-plan.routes';
import { AesTokenEncrypterAdapter } from '../modules/rental-tenant-portal/infrastructure/aes-token-encrypter.adapter';
import type { AppointmentRouteContainer } from '../modules/appointment/interfaces/appointment.routes';

// Appointment time slot module

export interface AppContainer {
  prisma: typeof prisma;
  auditService: PersistentAuditService;
  domainEventBus: DomainEventBus;
  // Exposed for the F01-1 inspector base-coords backfill script (needs
  // isConfigured() + geocode()); also reused by the X02-2 legacy script.
  geocodingService: DynamicGeocodingService;
  dayPlan: DayPlanRouteContainer & {
    planRouteService: PlanRouteService;
    computeDayPlanUseCase: ComputeDayPlanUseCase;
    getFreshStopForAppointmentUseCase: GetFreshStopForAppointmentUseCase;
  };
  // F06 arrival-notice prediction read side + F06-2 trigger use cases (no route;
  // the use cases are driven by the pg-boss workers wired in registerWorkers).
  tenantEta: {
    planReader: ITenantEtaPlanReader;
    sendMorningEtaNoticesUseCase: SendMorningEtaNoticesUseCase;
    evaluateTenantEtaUseCase: EvaluateTenantEtaUseCase;
    sweepTenantEtaDelaysUseCase: SweepTenantEtaDelaysUseCase;
    settingsReader: PlatformSettingsService;
  };
  auth: AuthRouteContainer;
  tenant: TenantRouteContainer;
  user: UserRouteContainer;
  property: PropertyRouteContainer;
  serviceType: ServiceTypeRouteContainer;
  pricingRule: PricingRuleRouteContainer;
  inspector: InspectorRouteContainer;
  inspectorNotice: InspectorNoticeRouteContainer & {
    publishSystemInspectorNoticeUseCase: PublishSystemInspectorNoticeUseCase;
    hasRecentSystemNoticeUseCase: HasRecentSystemInspectorNoticeUseCase;
    deliverInspectorNoticeUseCase: DeliverInspectorNoticeUseCase;
    sweepUndeliveredInspectorNoticesUseCase: SweepUndeliveredInspectorNoticesUseCase;
    autoArchiveInspectorNoticesUseCase: AutoArchiveInspectorNoticesUseCase;
  };
  appointment: AppointmentRouteContainer;
  audit: AuditRouteContainer;
  auditErasure: AuditErasureRouteContainer;
  auditRetention: AuditRetentionRouteContainer;
  serviceGroup: ServiceGroupRouteContainer;
  marketplace: MarketplaceRouteContainer;
  rentalTenantPortal: RentalTenantPortalRouteContainer;
  inspectorExecution: InspectorExecutionRouteContainer;
  executionDensity: ExecutionDensityRouteContainer;
  reportSync: ReportSyncRouteContainer;
  reliability: ReliabilityRouteContainer & {
    metricsService: ReliabilityMetricsService;
    indexReader: ReliabilityIndexReader;
    computeSnapshotsUseCase: ComputeReliabilitySnapshotsUseCase;
    ensureTodaySnapshotUseCase: EnsureTodaySnapshotUseCase;
  };
  inspectorProgram: InspectorProgramRouteContainer & {
    runDailyUseCase: RunInspectorProgramDailyUseCase;
    closeGoalPeriodsUseCase: CloseGoalPeriodsUseCase;
    standingService: InspectorProgramStandingService;
    goalRepository: PrismaGoalRepository;
    goalScopeReader: PrismaGoalScopeReader;
    rewardAwardRepository: PrismaRewardAwardRepository;
    goalPeriodClosureRepository: PrismaGoalPeriodClosureRepository;
    programInspectorReader: PrismaProgramInspectorReader;
    rewardAwardApprovalHook: IRewardAwardApprovalHook;
    regionGoalUsageChecker: RegionGoalUsageChecker;
  };
  propertyFile: PropertyFileRouteContainer;
  propertyIssue: PropertyIssueRouteContainer;
  inspectorDocument: InspectorDocumentRouteContainer;
  liveDay: LiveDayRouteContainer;
  platformSettings: PlatformSettingsRouteContainer;
  billing: BillingRouteContainer;
  report: ReportRouteContainer;
  notification: NotificationRouteContainer;
  dashboard: DashboardRouteContainer;
  serviceRegion: ServiceRegionRouteContainer;
  contact: ContactRouteContainer;
  appCredential: AppCredentialRouteContainer;
  integration: IntegrationRouteContainer;
  fy: FyRouteContainer;
  geocodeWorker: GeocodeWorker;
  geocodeRetryWorker: GeocodeRetryWorker;
  cleanupSessionsWorker: CleanupSessionsWorker;
  keyExpiryCheckWorker: KeyExpiryCheckWorker;
  expireFilesWorker: ExpireFilesWorker;
  propertyFileRetentionWorker: PropertyFileRetentionWorker;
  inspectorDocumentExpiryReminderWorker: InspectorDocumentExpiryReminderWorker;
  processReportJobUseCase: ProcessReportJobUseCase;
  appointmentImportCommitWorker: AppointmentImportCommitWorker;
  sweepAbandonedAppointmentImportsWorker: SweepAbandonedAppointmentImportsWorker;
  generateInvoiceFileWorker: GenerateInvoiceFileWorker;
  expireTokensWorker: ExpireTokensWorker;
  notifyStuckInspectionsWorker: NotifyStuckInspectionsWorker;
  sendCompletionRemindersUseCase: SendCompletionRemindersUseCase;
  publishDayPlansUseCase: PublishDayPlansUseCase;
  auditRetentionWorker: AuditRetentionWorker;
  rejectUnconfirmedWorker: RejectUnconfirmedWorker;
  cancelEmptyGroupsWorker: CancelEmptyGroupsWorker;
  expireStaleOffersWorker: ExpireStaleOffersWorker;
  alertStuckReportSyncWorker: AlertStuckReportSyncWorker;
}

export function createContainer(logger: Logger): AppContainer {
  const env = getEnv();

  // Effective-timezone resolution for every auth middleware instance: route
  // modules build their own middleware, so the resolver is registered once
  // here (composition root) instead of threaded through each route container.
  const tenantTimezoneLookup = new CachedTenantTimezoneLookup(prisma);
  setDefaultTimezoneResolver(
    createEffectiveTimezoneResolver({
      getTenantTimezone: (tenantId) => tenantTimezoneLookup.getTenantTimezone(tenantId),
      getUserTimezone: async (userId) => {
        const user = await prisma.user.findUnique({
          where: { id: userId },
          select: { timezone: true },
        });
        return user?.timezone;
      },
    }),
  );

  const auditLogRepo = new PrismaAuditLogRepository(prisma);
  const auditService = new PersistentAuditService(auditLogRepo, logger);
  // Feature 020: retention + preservation + PII registry repositories
  const auditRetentionCategoryRepo = new PrismaAuditRetentionCategoryRepository(prisma);
  const auditPreservationRuleRepo = new PrismaAuditPreservationRuleRepository(prisma);
  const auditLegalHoldRepo = new PrismaAuditLegalHoldRepository(prisma);
  const piiFieldMappingRepo = new PrismaPiiFieldMappingRepository(prisma);
  const dataSubjectErasureRequestRepo = new PrismaDataSubjectErasureRequestRepository(prisma);
  const authorizationService = new AuthorizationService(auditService);

  // S3 client for Supabase storage (optional — falls back to stubs when not configured)
  const s3Client = env.SUPABASE_S3_ENDPOINT && env.SUPABASE_S3_ACCESS_KEY_ID && env.SUPABASE_S3_SECRET_ACCESS_KEY
    ? new S3Client({
        endpoint: env.SUPABASE_S3_ENDPOINT,
        region: 'us-east-1',
        credentials: { accessKeyId: env.SUPABASE_S3_ACCESS_KEY_ID, secretAccessKey: env.SUPABASE_S3_SECRET_ACCESS_KEY },
        forcePathStyle: true,
      })
    : null;

  // Repositories
  const userRepo = new PrismaUserRepository(prisma);
  const sessionRepo = new PrismaSessionRepository(prisma);
  const tenantRepo = new PrismaTenantRepository(prisma);
  const branchRepo = new PrismaBranchRepository(prisma);
  const userManagementRepo = new PrismaUserManagementRepository(prisma);

  const appointmentChecker = new PrismaAppointmentChecker(prisma);
  const inspectorRepo = new PrismaInspectorRepository(prisma);
  // Built early so DeactivateInspectorUseCase can revoke push subscriptions (F02-1 L-F02-11).
  const pushSubscriptionRepo = new PrismaPushSubscriptionRepository(prisma);

  // Services
  const jwtService = new JwtService({
    privateKeyPem: env.JWT_PRIVATE_KEY.replace(/\\n/g, '\n'),
    publicKeyPem: env.JWT_PUBLIC_KEY.replace(/\\n/g, '\n'),
    keyId: env.JWT_KEY_ID,
    accessTokenTtlMinutes: env.JWT_ACCESS_TOKEN_TTL_MINUTES,
    previousPublicKeyPem: env.JWT_PREVIOUS_PUBLIC_KEY?.replace(/\\n/g, '\n'),
    previousKeyId: env.JWT_PREVIOUS_KEY_ID,
    previousKeyExpiresAt: env.JWT_PREVIOUS_KEY_EXPIRES_AT
      ? new Date(env.JWT_PREVIOUS_KEY_EXPIRES_AT)
      : undefined,
  });
  const totpService = new TotpService();
  // In dev/test, use a deterministic fallback key (32 bytes hex-encoded) when TOTP_ENCRYPTION_KEY is not set.
  // In staging/production, TOTP_ENCRYPTION_KEY is enforced by validateEnv().
  const totpEncryptionKey = env.TOTP_ENCRYPTION_KEY
    ?? '0000000000000000000000000000000000000000000000000000000000000000';
  const totpEncryptionService = new TotpEncryptionService(totpEncryptionKey);

  // Trust signals
  const geoIpService = new StubGeoIpService();
  const sessionTrustService = new SessionTrustService(sessionRepo, geoIpService);

  // S3 storage service (shared across modules)
  const storageService = s3Client
    ? new SupabaseStorageService(s3Client)
    : new UnconfiguredStorageService();

  // Auth use cases
  const loginUseCase = new LoginUseCase(userRepo, sessionRepo, jwtService, totpService, auditService, inspectorRepo, totpEncryptionService, sessionTrustService);
  const refreshTokenUseCase = new RefreshTokenUseCase(userRepo, sessionRepo, jwtService, auditService, inspectorRepo);
  const logoutUseCase = new LogoutUseCase(sessionRepo, auditService);
  const getMeUseCase = new GetMeUseCase(userRepo, inspectorRepo, storageService, tenantRepo, logger);
  const updateMyTimezoneUseCase = new UpdateMyTimezoneUseCase(userRepo, auditService);
  const passwordHistoryRepo = new PrismaPasswordHistoryRepository(prisma);
  const changePasswordUseCase = new ChangePasswordUseCase(userRepo, sessionRepo, auditService, passwordHistoryRepo, prisma);
  const revokeSessionUseCase = new RevokeSessionUseCase(sessionRepo, auditService);
  const listSessionsUseCase = new ListSessionsUseCase(sessionRepo);
  const setupTotpUseCase = new SetupTotpUseCase(userRepo, totpService, auditService, totpEncryptionService);
  const confirmTotpUseCase = new ConfirmTotpUseCase(userRepo, totpService, auditService, totpEncryptionService);
  const disableTotpUseCase = new DisableTotpUseCase(userRepo, auditService);
  const passwordResetTokenRepo = new PrismaPasswordResetTokenRepository(prisma);

  // Domain event bus (single instance shared across modules)
  const domainEventBus = new DomainEventBus();

  // Tenant branding storage: public bucket, so uploads need the public URL base.
  // Real uploads require BOTH an S3 client and the public URL base; missing
  // either wires UnconfiguredBrandingStorageService, whose upload throws a clear
  // 503 instead of persisting a fabricated logo URL. Warn at boot too so the
  // gap is visible before anyone tries.
  if (!s3Client || !env.SUPABASE_STORAGE_PUBLIC_URL) {
    logger.warn(
      'Tenant logo storage is not configured (SUPABASE_S3_* and SUPABASE_STORAGE_PUBLIC_URL): ' +
        'logo uploads will return 503 until configured.',
    );
  }
  const brandingStorageService =
    s3Client && env.SUPABASE_STORAGE_PUBLIC_URL
      ? new SupabaseBrandingStorageService(s3Client, env.SUPABASE_STORAGE_PUBLIC_URL)
      : new UnconfiguredBrandingStorageService();

  // Tenant use cases
  const getTenantUseCase = new GetTenantUseCase(tenantRepo);
  const listTenantsUseCase = new ListTenantsUseCase(tenantRepo, branchRepo, authorizationService);
  const updateTenantUseCase = new UpdateTenantUseCase(tenantRepo, auditService, domainEventBus);
  const uploadTenantLogoUseCase = new UploadTenantLogoUseCase(tenantRepo, brandingStorageService, auditService, logger);
  const deleteTenantLogoUseCase = new DeleteTenantLogoUseCase(tenantRepo, brandingStorageService, auditService, logger);
  const activateTenantUseCase = new ActivateTenantUseCase(tenantRepo, auditService, authorizationService, domainEventBus);
  const deactivateTenantUseCase = new DeactivateTenantUseCase(tenantRepo, appointmentChecker, auditService, authorizationService, domainEventBus);
  // createBranchUseCase and updateBranchUseCase are defined AFTER geocodingService
  // (below) because they geocode the branch address in permanent mode.
  const getBranchUseCase = new GetBranchUseCase(tenantRepo, branchRepo);
  const listBranchesUseCase = new ListBranchesUseCase(tenantRepo, branchRepo);
  const deactivateBranchUseCase = new DeactivateBranchUseCase(tenantRepo, branchRepo, appointmentChecker, auditService, authorizationService, domainEventBus);
  const activateBranchUseCase = new ActivateBranchUseCase(tenantRepo, branchRepo, auditService, authorizationService, domainEventBus);

  // User use cases
  const createUserUseCase = new CreateUserUseCase(userManagementRepo, tenantRepo, branchRepo, auditService, authorizationService);
  const getUserUseCase = new GetUserUseCase(userManagementRepo);
  const listUsersUseCase = new ListUsersUseCase(userManagementRepo);
  const updateUserUseCase = new UpdateUserUseCase(userManagementRepo, tenantRepo, branchRepo, auditService, authorizationService);
  const deactivateUserUseCase = new DeactivateUserUseCase(userManagementRepo, tenantRepo, auditService, authorizationService, prisma);
  const reactivateUserUseCase = new ReactivateUserUseCase(userManagementRepo, tenantRepo, auditService, authorizationService);
  const unlockUserUseCase = new UnlockUserUseCase(userManagementRepo, auditService, authorizationService);
  const resetUserPasswordUseCase = new ResetUserPasswordUseCase(userManagementRepo, auditService, passwordHistoryRepo, authorizationService, prisma);
  const resetUserTotpUseCase = new ResetUserTotpUseCase(userManagementRepo, auditService, authorizationService, prisma);

  // Outbound integration credentials (Resend / MobileMessage / Mapbox) managed
  // by AM via the Integrations Hub. Database config overrides env vars; when
  // neither is present the dynamic providers degrade to the existing stubs.
  // Encrypted at rest with the same key-per-purpose scheme as app credentials.
  const integrationEncKey =
    env.APP_CREDENTIAL_ENC_KEY ?? '0000000000000000000000000000000000000000000000000000000000000000';
  const integrationSettingRepo = new PrismaIntegrationSettingRepository(
    prisma,
    new Aes256GcmService(integrationEncKey),
  );
  const apiKeyRepo = new PrismaApiKeyRepository(prisma);
  const compactConfig = (obj: Record<string, string | undefined>): Record<string, string> =>
    Object.fromEntries(Object.entries(obj).filter(([, value]) => !!value)) as Record<string, string>;
  const integrationConfigResolver = new IntegrationConfigResolver(
    integrationSettingRepo,
    {
      resend: compactConfig({ apiKey: env.RESEND_API_KEY, fromEmail: env.RESEND_FROM_EMAIL }),
      mobile_message: compactConfig({
        apiKey: env.MOBILE_MESSAGE_API_KEY,
        password: env.MOBILE_MESSAGE_PASSWORD,
        senderId: env.MOBILE_MESSAGE_SENDER_ID,
        webhookToken: env.MOBILE_MESSAGE_WEBHOOK_TOKEN,
      }),
      mapbox: compactConfig({ accessToken: env.MAPBOX_ACCESS_TOKEN }),
    },
    logger,
  );

  // Property repositories and use cases
  const propertyRepo = new PrismaPropertyRepository(prisma);
  // Property files & issues (F10). The repos double as the indicator/count
  // readers injected into the appointment/property list+detail use cases.
  const propertyFileRepo = new PrismaPropertyFileRepository(prisma);
  const propertyIssueRepo = new PrismaPropertyIssueRepository(prisma);
  const geocodingService = new DynamicGeocodingService(integrationConfigResolver);

  // F04 routing: shared Postgres rate limiter + per-call provider resolution +
  // kill switch, consumed by TASK-F04-2 through container.dayPlan.planRouteService.
  const routingRateLimiter = new PostgresRoutingRateLimiter(prisma);
  const routingService = new DynamicRoutingService(integrationConfigResolver, routingRateLimiter, {
    logger,
    metrics,
    providerMode: env.DAY_PLAN_ROUTING_PROVIDER,
  });
  const planRouteService = new PlanRouteService(routingService, new StubRoutingService(), logger, metrics);
  // Branch use cases geocode the branch address in permanent mode (X02-1), so
  // they must be created after geocodingService.
  const createBranchUseCase = new CreateBranchUseCase(tenantRepo, branchRepo, auditService, domainEventBus, geocodingService, logger);
  const updateBranchUseCase = new UpdateBranchUseCase(tenantRepo, branchRepo, auditService, domainEventBus, geocodingService, logger);
  // Geocode synchronously at creation time so a new property has coordinates the
  // instant the request returns (the async worker remains the fallback).
  const createPropertyUseCase = new CreatePropertyUseCase(propertyRepo, branchRepo, auditService, tenantRepo, authorizationService, logger, geocodingService);
  const getPropertyUseCase = new GetPropertyUseCase(propertyRepo, propertyFileRepo);
  const listPropertiesUseCase = new ListPropertiesUseCase(propertyRepo, propertyIssueRepo);
  const getPropertySummaryUseCase = new GetPropertySummaryUseCase(propertyRepo);
  const updatePropertyUseCase = new UpdatePropertyUseCase(propertyRepo, branchRepo, auditService, logger, geocodingService);
  const deletePropertyUseCase = new DeletePropertyUseCase(propertyRepo, appointmentChecker, auditService);
  const geocodePropertyUseCase = new GeocodePropertyUseCase(propertyRepo, authorizationService);
  const rawAddressLookupService = new DynamicAddressLookupService(integrationConfigResolver);
  const addressLookupService = new CachedAddressLookupService(rawAddressLookupService);
  const searchAddressesUseCase = new SearchAddressesUseCase(addressLookupService);
  const geocodeWorker = new GeocodeWorker(propertyRepo, geocodingService, auditService, logger);
  const geocodeRetryWorker = new GeocodeRetryWorker(propertyRepo, logger);

  // Property import

  // Service type repositories and use cases
  const serviceTypeRepo = new PrismaServiceTypeRepository(prisma);
  const createServiceTypeUseCase = new CreateServiceTypeUseCase(serviceTypeRepo, auditService);
  const getServiceTypeUseCase = new GetServiceTypeUseCase(serviceTypeRepo);
  const listServiceTypesUseCase = new ListServiceTypesUseCase(serviceTypeRepo);
  const updateServiceTypeUseCase = new UpdateServiceTypeUseCase(serviceTypeRepo, auditService);

  // Pricing rule repositories and use cases
  const pricingRuleRepo = new PrismaPricingRuleRepository(prisma);
  const createPricingRuleUseCase = new CreatePricingRuleUseCase(pricingRuleRepo, serviceTypeRepo, branchRepo, tenantRepo, auditService);
  const listPricingRulesUseCase = new ListPricingRulesUseCase(pricingRuleRepo, tenantRepo);
  const updatePricingRuleUseCase = new UpdatePricingRuleUseCase(pricingRuleRepo, tenantRepo, auditService);

  // Contact repository + use cases
  const contactRepo = new PrismaContactRepository(prisma);
  const createContactUseCase = new CreateContactUseCase(contactRepo, auditService);
  const updateContactRegistryUseCase = new UpdateContactRegistryUseCase(contactRepo, auditService);
  const getContactUseCase = new GetContactUseCase(contactRepo);
  const listContactsUseCase = new ListContactsUseCase(contactRepo);

  // App-credential repository + use cases. Passwords are encrypted at rest via
  // AES-256-GCM (key-per-purpose). A fixed dev/test key is used when the env
  // var is absent — APP_CREDENTIAL_ENC_KEY is required in staging/production
  // (enforced in env.ts), so production never falls back to the dev key.
  const appCredentialEncKey =
    env.APP_CREDENTIAL_ENC_KEY ?? '0000000000000000000000000000000000000000000000000000000000000000';
  const appCredentialRepo = new PrismaAppCredentialRepository(
    prisma,
    new Aes256GcmService(appCredentialEncKey),
  );
  const createAppCredentialUseCase = new CreateAppCredentialUseCase(appCredentialRepo, auditService, branchRepo, tenantRepo);
  const updateAppCredentialUseCase = new UpdateAppCredentialUseCase(appCredentialRepo, auditService, branchRepo);
  const getAppCredentialUseCase = new GetAppCredentialUseCase(appCredentialRepo);
  const listAppCredentialsUseCase = new ListAppCredentialsUseCase(appCredentialRepo);

  // Service region repository (instantiated early for inspector and marketplace use)
  const serviceRegionRepo = new PrismaServiceRegionRepository(prisma);

  // Inspector use cases
  const availabilitySlotRepo = new PrismaAvailabilitySlotRepository(prisma);
  const createInspectorUseCase = new CreateInspectorUseCase(inspectorRepo, userManagementRepo, auditService, authorizationService, serviceRegionRepo, geocodingService, domainEventBus, logger);
  const inspectorRatingReader = new PrismaInspectorRatingReader(prisma);
  const getInspectorUseCase = new GetInspectorUseCase(inspectorRepo, serviceRegionRepo, inspectorRatingReader);
  const listInspectorsUseCase = new ListInspectorsUseCase(inspectorRepo, serviceRegionRepo, inspectorRatingReader);
  const updateInspectorUseCase = new UpdateInspectorUseCase(inspectorRepo, auditService, authorizationService, serviceRegionRepo, userManagementRepo, geocodingService, domainEventBus, logger);
  const createAvailabilitySlotUseCase = new CreateAvailabilitySlotUseCase(inspectorRepo, availabilitySlotRepo, auditService);
  const listAvailabilitySlotsUseCase = new ListAvailabilitySlotsUseCase(availabilitySlotRepo);
  const updateAvailabilitySlotUseCase = new UpdateAvailabilitySlotUseCase(availabilitySlotRepo, auditService);
  const linkInspectorToUserUseCase = new LinkInspectorToUserUseCase(inspectorRepo, userManagementRepo, auditService, authorizationService);
  const inspectorAppointmentChecker = new PrismaInspectorAppointmentChecker(prisma);
  const deactivateInspectorUseCase = new DeactivateInspectorUseCase(inspectorRepo, inspectorAppointmentChecker, auditService, authorizationService, userManagementRepo, pushSubscriptionRepo);
  const resetInspectorPasswordUseCase = new ResetInspectorPasswordUseCase(inspectorRepo, resetUserPasswordUseCase, auditService, authorizationService);
  const generateInspectorPhotoUploadUrlUseCase = new GenerateInspectorPhotoUploadUrlUseCase(inspectorRepo, storageService, auditService);
  const confirmInspectorPhotoUploadUseCase = new ConfirmInspectorPhotoUploadUseCase(inspectorRepo, storageService, auditService);
  const updateInspectorSelfProfileUseCase = new UpdateInspectorSelfProfileUseCase(inspectorRepo, auditService, geocodingService, domainEventBus, logger);
  // undefined clock → the use case's SystemClock default (contract 00.10 heartbeat).
  const recordInspectorAppStateUseCase = new RecordInspectorAppStateUseCase(inspectorRepo, undefined, logger);
  const generateInspectorDocumentUploadUrlUseCase = new GenerateInspectorDocumentUploadUrlUseCase(inspectorRepo, storageService, auditService);
  const confirmInspectorDocumentUploadUseCase = new ConfirmInspectorDocumentUploadUseCase(inspectorRepo, storageService, auditService);
  const getInspectorDocumentDownloadUrlUseCase = new GetInspectorDocumentDownloadUrlUseCase(inspectorRepo, storageService);
  const getInspectorAvailabilityTemplateUseCase = new GetInspectorAvailabilityTemplateUseCase(inspectorRepo, availabilitySlotRepo);
  const regenerateInspectorAvailabilitySlotsUseCase = new RegenerateInspectorAvailabilitySlotsUseCase(availabilitySlotRepo);
  const updateInspectorAvailabilityTemplateUseCase = new UpdateInspectorAvailabilityTemplateUseCase(inspectorRepo, availabilitySlotRepo, prisma, regenerateInspectorAvailabilitySlotsUseCase, auditService);
  const getInspectorAvailabilityTemplateForOperatorUseCase = new GetInspectorAvailabilityTemplateForOperatorUseCase(inspectorRepo, availabilitySlotRepo, authorizationService);

  // Notification repositories and create use case (needed before appointments for handler wiring)
  const notificationRepo = new PrismaNotificationRepository(prisma);
  const notificationTemplateRepo = new PrismaNotificationTemplateRepository(prisma);
  const notificationJobQueue = env.ENABLE_JOB_QUEUE === 'true'
    ? new PgBossJobQueue()
    : new StubJobQueue();
  const createNotificationUseCase = new CreateNotificationUseCase(
    notificationRepo,
    notificationTemplateRepo,
    notificationJobQueue,
    logger,
  );

  // Password reset use cases (depend on createNotificationUseCase)
  const requestPasswordResetUseCase = new RequestPasswordResetUseCase(userRepo, passwordResetTokenRepo, createNotificationUseCase, auditService, {
    webAppBaseUrl: env.WEB_APP_BASE_URL,
    pwaBaseUrl: env.PWA_BASE_URL,
  });
  const consumePasswordResetUseCase = new ConsumePasswordResetUseCase(passwordResetTokenRepo, userRepo, sessionRepo, auditService, passwordHistoryRepo, prisma);


  // Shared idempotency service (used across modules)
  const idempotencyService = new PrismaIdempotencyService(prisma);

  // ── Inspector notices (F02-1) ──────────────────────────────────────────────
  const inspectorNoticeClock = new SystemClock();
  const inspectorNoticeRepo = new PrismaInspectorNoticeRepository(prisma);
  const inspectorDirectoryRepo = new PrismaInspectorDirectoryRepository(prisma);
  const pushConfigured = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);
  const pushSender = pushConfigured
    ? new WebPushSender({
        subject: env.VAPID_SUBJECT!,
        publicKey: env.VAPID_PUBLIC_KEY!,
        privateKey: env.VAPID_PRIVATE_KEY!,
      })
    : new DisabledPushSender();
  const resolveNoticeRecipientsService = new ResolveNoticeRecipientsService(inspectorDirectoryRepo);
  const publishInspectorNoticeUseCase = new PublishInspectorNoticeUseCase(
    prisma,
    inspectorNoticeRepo,
    inspectorDirectoryRepo,
    resolveNoticeRecipientsService,
    idempotencyService,
    notificationJobQueue,
    auditService,
    inspectorNoticeClock,
    logger,
  );
  const archiveInspectorNoticeUseCase = new ArchiveInspectorNoticeUseCase(inspectorNoticeRepo, auditService, inspectorNoticeClock);
  const listInspectorNoticesUseCase = new ListInspectorNoticesUseCase(inspectorNoticeRepo);
  const getInspectorNoticeUseCase = new GetInspectorNoticeUseCase(inspectorNoticeRepo);
  const listMyInspectorNoticesUseCase = new ListMyInspectorNoticesUseCase(inspectorNoticeRepo);
  const getMyInspectorNoticeUseCase = new GetMyInspectorNoticeUseCase(inspectorNoticeRepo);
  const markInspectorNoticeReadUseCase = new MarkInspectorNoticeReadUseCase(inspectorNoticeRepo, inspectorNoticeClock);
  const markAllMyInspectorNoticesReadUseCase = new MarkAllMyInspectorNoticesReadUseCase(inspectorNoticeRepo, inspectorNoticeClock);
  const countMyUnreadInspectorNoticesUseCase = new CountMyUnreadInspectorNoticesUseCase(inspectorNoticeRepo);
  const getPushConfigUseCase = new GetPushConfigUseCase(pushConfigured ? env.VAPID_PUBLIC_KEY! : null);
  const upsertPushSubscriptionUseCase = new UpsertPushSubscriptionUseCase(pushSubscriptionRepo, pushSender, inspectorNoticeClock);
  const unsubscribePushSubscriptionUseCase = new UnsubscribePushSubscriptionUseCase(pushSubscriptionRepo, inspectorNoticeClock);
  const publishSystemInspectorNoticeUseCase = new PublishSystemInspectorNoticeUseCase(
    prisma,
    inspectorNoticeRepo,
    inspectorDirectoryRepo,
    notificationJobQueue,
    auditService,
    inspectorNoticeClock,
    logger,
  );
  const hasRecentSystemNoticeUseCase = new HasRecentSystemInspectorNoticeUseCase(inspectorNoticeRepo);
  const deliverInspectorNoticeUseCase = new DeliverInspectorNoticeUseCase(
    inspectorNoticeRepo,
    pushSubscriptionRepo,
    pushSender,
    createNotificationUseCase,
    notificationRepo,
    inspectorNoticeClock,
    env.INSPECTOR_NOTICE_SMS_DAILY_CAP,
    logger,
  );
  const sweepUndeliveredInspectorNoticesUseCase = new SweepUndeliveredInspectorNoticesUseCase(inspectorNoticeRepo, notificationJobQueue, inspectorNoticeClock, logger);
  const autoArchiveInspectorNoticesUseCase = new AutoArchiveInspectorNoticesUseCase(inspectorNoticeRepo, pushSubscriptionRepo, inspectorNoticeClock, env.INSPECTOR_NOTICE_SYSTEM_RETENTION_DAYS, logger);

  // Billing repositories (needed before appointments for onDoneHandler wiring)
  const financialEntryRepo = new PrismaFinancialEntryRepository(prisma);
  const inspectorInvoiceRepo = new PrismaInspectorInvoiceRepository(prisma);

  // Appointment time slot
  const createTenantUseCase = new CreateTenantUseCase(tenantRepo, auditService, authorizationService, domainEventBus);

  // Appointment repositories and use cases
  const appointmentRepo = new PrismaAppointmentRepository(prisma);
  // Constructed here (not with the inspector-execution repos further down) because
  // the appointment list/detail use cases below read it to flatten `inspectorIssue`
  // (F03). It only needs prisma, so its position is free.
  const inspectorFieldEventRepo = new PrismaInspectorFieldEventRepository(prisma);
  // Constructed here (only needs prisma) so the AM/OP appointment detail can read the
  // #8 "awaiting sync" marker; the inspector-execution use cases below reuse this same
  // instance (the duplicate construction near the other exec repos was removed).
  const inspectionExecutionRepo = new PrismaInspectionExecutionRepository(prisma);
  // #8 read model for the "awaiting sync" ops list, the inspector's own list, the
  // Today count and the QA sweep (joins the execution to appointment/agency/property).
  const reportSyncReader = new PrismaReportSyncReader(prisma);
  const createFinancialEntriesOnDoneUseCase = new CreateFinancialEntriesOnDoneUseCase(
    appointmentRepo, financialEntryRepo, auditService, idempotencyService, tenantRepo,
  );
  // createAppointmentUseCase is constructed AFTER the service-group use cases below —
  // the INGOING/OUTGOING auto-group step needs create/publish, which need serviceGroupRepo.
  const getAppointmentUseCase = new GetAppointmentUseCase(appointmentRepo, authorizationService, appCredentialRepo, inspectorFieldEventRepo, propertyFileRepo, inspectionExecutionRepo);
  const listAppointmentsUseCase = new ListAppointmentsUseCase(appointmentRepo, authorizationService, inspectorFieldEventRepo, propertyIssueRepo);
  const listAppointmentSuburbsUseCase = new ListAppointmentSuburbsUseCase(appointmentRepo, authorizationService);
  // exportAppointmentsUseCase is constructed AFTER the report module below —
  // it reuses that module's XLSX generator.
  // updateAppointmentUseCase is constructed AFTER the notification handlers below —
  // schedule edits need confirmationCycleService + portal token repo + reschedule notifier.
  const deleteAppointmentUseCase = new DeleteAppointmentUseCase(appointmentRepo, auditService, authorizationService);
  // bulkEditAppointmentsUseCase is constructed AFTER updateAppointmentUseCase below —
  // it delegates schedule edits to it.
  // Tenant portal repositories — created BEFORE reopenForRescheduleUseCase
  // so 026 §FR-543 can inject the token repo (revoke active portal tokens
  // when the appointment is rescheduled).
  const rentalTenantPortalTokenRepo = new PrismaRentalTenantPortalTokenRepository(prisma);
  const rentalTenantPortalActivityRepo = new PrismaRentalTenantPortalActivityRepository(prisma);
  const tokenService = new TokenService();

  // 028 — confirmation cycle repository + service
  const confirmationCycleRepo = new PrismaConfirmationCycleRepository(prisma);
  const confirmationCycleService = new ConfirmationCycleService(confirmationCycleRepo, auditService, prisma);

  // 028 — AES-256-GCM token encrypter (optional; skipped when PORTAL_TOKEN_ENC_KEY absent)
  const portalTokenEncrypter = env.PORTAL_TOKEN_ENC_KEY
    ? new AesTokenEncrypterAdapter(new Aes256GcmService(env.PORTAL_TOKEN_ENC_KEY))
    : undefined;

  const mintPortalTokenService = new MintPortalTokenService(rentalTenantPortalTokenRepo, tokenService, portalTokenEncrypter);

  const forceManualConfirmationUseCase = new ForceManualTenantConfirmationUseCase(appointmentRepo, auditService, authorizationService, confirmationCycleService);

  const reopenForRescheduleUseCase = new ReopenForRescheduleUseCase(
    appointmentRepo,
    auditService,
    authorizationService,
    rentalTenantPortalTokenRepo,
    confirmationCycleService,
    prisma,
    tenantTimezoneLookup,
  );

  // Notification payload helpers — no constructor deps, safe to create here
  const appointmentCodeFormatter = new AppointmentCodeFormatter();
  const buildNotificationPayload = new BuildNotificationPayloadService();

  // Notification handlers: depend on mintPortalTokenService + buildNotificationPayload
  const notifyOnStatusTransitionHandler = new NotifyOnStatusTransitionHandler(
    appointmentRepo, propertyRepo, tenantRepo, branchRepo, notificationRepo,
    mintPortalTokenService, buildNotificationPayload, appointmentCodeFormatter,
    createNotificationUseCase, env.TENANT_PORTAL_BASE_URL, logger, metrics,
    inspectorFieldEventRepo,
  );
  const notifyOnRentalTenantPortalActionHandler = new NotifyOnRentalTenantPortalActionHandler(
    appointmentRepo, propertyRepo, tenantRepo, notificationRepo,
    buildNotificationPayload, appointmentCodeFormatter,
    createNotificationUseCase, env.TENANT_PORTAL_BASE_URL, logger, metrics,
  );
  const notifyOnAdminRescheduleHandler = new NotifyOnAdminRescheduleHandler(
    appointmentRepo, propertyRepo, tenantRepo,
    mintPortalTokenService, buildNotificationPayload, appointmentCodeFormatter,
    createNotificationUseCase, env.TENANT_PORTAL_BASE_URL, logger, metrics,
  );

  // Schedule edits in any non-terminal status: rotates the confirmation cycle,
  // revokes stale portal tokens and (for SCHEDULED) notifies the rental tenant.
  // `serviceGroupRepo` here validates a grouped appointment's new time slot
  // against the group's time window (the full instance is re-created below
  // for the service-group module's own use cases).
  const updateAppointmentUseCase = new UpdateAppointmentUseCase(
    appointmentRepo, auditService, authorizationService, tenantRepo, contactRepo,
    undefined, appCredentialRepo,
    confirmationCycleService, rentalTenantPortalTokenRepo, notifyOnAdminRescheduleHandler,
    new PrismaServiceGroupRepository(prisma),
    tenantTimezoneLookup,
  );

  const bulkEditAppointmentsUseCase = new BulkEditAppointmentsUseCase(
    appointmentRepo, contactRepo, inspectorRepo, pricingRuleRepo,
    auditService, authorizationService, updateAppointmentUseCase, logger,
  );

  const serviceGroupRepo = new PrismaServiceGroupRepository(prisma);

  const executeStatusTransitionUseCase = new ExecuteStatusTransitionUseCase(
    appointmentRepo, userManagementRepo, inspectorRepo, idempotencyService, auditService,
    authorizationService,
    createFinancialEntriesOnDoneUseCase,
    notifyOnStatusTransitionHandler,
    serviceTypeRepo,
    domainEventBus,
    confirmationCycleService,
    prisma,
    serviceGroupRepo,
    logger,
    tenantTimezoneLookup,
  );

  // Constructed after the transition use case because the operator-recorded
  // decline routes its rejection through it, exactly like the portal's does.
  const setRentalTenantAvailabilityUseCase = new SetRentalTenantAvailabilityUseCase(
    appointmentRepo, auditService, authorizationService, executeStatusTransitionUseCase,
    idempotencyService, confirmationCycleService,
  );

  const satisfactionSurveyRepo = new PrismaSatisfactionSurveyRepository(prisma);
  const listInspectorSurveysUseCase = new ListInspectorSurveysUseCase(satisfactionSurveyRepo);
  const getAppointmentSurveyUseCase = new GetAppointmentSurveyUseCase(appointmentRepo, satisfactionSurveyRepo);
  const submitSatisfactionSurveyUseCase = new SubmitSatisfactionSurveyUseCase(satisfactionSurveyRepo, appointmentRepo, rentalTenantPortalActivityRepo, auditService);

  const getPortalDataUseCase = new GetPortalDataUseCase(rentalTenantPortalTokenRepo, rentalTenantPortalActivityRepo, appointmentRepo, propertyRepo, serviceTypeRepo, tenantRepo, satisfactionSurveyRepo, inspectorRepo);
  const confirmAppointmentUseCase = new ConfirmAppointmentUseCase(rentalTenantPortalActivityRepo, appointmentRepo, auditService, notifyOnRentalTenantPortalActionHandler, domainEventBus, rentalTenantPortalTokenRepo, confirmationCycleService, logger, publishSystemInspectorNoticeUseCase);
  const updateContactUseCase = new UpdateContactUseCase(rentalTenantPortalActivityRepo, appointmentRepo, auditService, domainEventBus, contactRepo);
  const generatePortalTokenUseCase = new GeneratePortalTokenUseCase(rentalTenantPortalTokenRepo, appointmentRepo, tenantRepo, mintPortalTokenService, auditService, env.TENANT_PORTAL_BASE_URL, createNotificationUseCase, confirmationCycleService, prisma, logger);
  const getPortalLinkUseCase = portalTokenEncrypter
    ? new GetPortalLinkUseCase(appointmentRepo, rentalTenantPortalTokenRepo, portalTokenEncrypter, env.TENANT_PORTAL_BASE_URL, authorizationService, auditService)
    : undefined;
  const listPortalActivitiesUseCase = new ListPortalActivitiesUseCase(rentalTenantPortalActivityRepo, appointmentRepo);
  const bulkResendReminderUseCase = new BulkResendReminderUseCase(generatePortalTokenUseCase, idempotencyService);

  // 025 — bulk map-flow actions (cancel / reschedule / status-transition / assign-inspector).
  // Each delegates to an existing single-item use case; the wrapper adds per-item idempotency
  // and the typed result envelope. State machine sovereignty stays with the underlying use cases.
  const bulkCancelAppointmentsUseCase = new BulkCancelAppointmentsUseCase(executeStatusTransitionUseCase, idempotencyService);
  const bulkRescheduleAppointmentsUseCase = new BulkRescheduleAppointmentsUseCase(updateAppointmentUseCase, idempotencyService);
  const bulkStatusTransitionUseCase = new BulkStatusTransitionUseCase(executeStatusTransitionUseCase, idempotencyService);
  const bulkAssignInspectorUseCase = new BulkAssignInspectorUseCase(bulkEditAppointmentsUseCase, idempotencyService);

  // 026 — bulk reopen for reschedule + add-to-group flow. The reopen wrapper
  // delegates per-item to ReopenForRescheduleUseCase (which now also revokes
  // active portal tokens — see container ordering above).
  const bulkReopenForRescheduleUseCase = new BulkReopenForRescheduleUseCase(
    reopenForRescheduleUseCase,
    appointmentRepo,
    idempotencyService,
  );

  // Inspector execution repositories and services
  // `inspectionExecutionRepo` and `inspectorFieldEventRepo` are constructed earlier
  // (near appointmentRepo) so the appointment list/detail use cases can read them for
  // `inspectorIssue` and the #8 "awaiting sync" marker.
  const serviceTypeReaderForExec = new PrismaServiceTypeReader(prisma);
  const contactReaderForExec = new PrismaContactReader(prisma);
  const performCrossCheckUseCase = new PerformCrossCheckUseCase(
    appointmentRepo,
    auditLogRepo,
    inspectionExecutionRepo,
    auditService,
    authorizationService,
    createFinancialEntriesOnDoneUseCase,
    logger,
  );
  const bulkCrossCheckDoneUseCase = new BulkCrossCheckDoneUseCase(
    performCrossCheckUseCase,
    authorizationService,
    idempotencyService,
    logger,
  );
  const reportUnavailabilityUseCase = new ReportUnavailabilityUseCase(
    rentalTenantPortalActivityRepo,
    appointmentRepo,
    auditService,
    executeStatusTransitionUseCase,
    notifyOnRentalTenantPortalActionHandler,
    inspectionExecutionRepo,
    domainEventBus,
    rentalTenantPortalTokenRepo,
    confirmationCycleService,
    logger,
    publishSystemInspectorNoticeUseCase,
  );

  // Platform settings (F03) — shared registry read through IPlatformSettingsReader.
  const platformSettingRepo = new PrismaPlatformSettingRepository(prisma);
  const platformSettingsService = new PlatformSettingsService(platformSettingRepo, logger);

  // ── Property files & issues (F10) ─────────────────────────────────────────
  const propertyFileClock = new SystemClock();
  const inspectorAppointmentVisibility = new InspectorAppointmentVisibilityAdapter(
    appointmentRepo,
    serviceTypeReaderForExec,
    tenantTimezoneLookup,
    propertyFileClock,
  );
  const propertyScopeService = new PropertyScopeService(inspectorAppointmentVisibility);
  const presignPropertyFileUploadUseCase = new PresignPropertyFileUploadUseCase(
    propertyFileRepo, propertyIssueRepo, inspectorAppointmentVisibility, storageService,
    platformSettingsService, authorizationService, propertyFileClock,
  );
  const confirmPropertyFileUploadUseCase = new ConfirmPropertyFileUploadUseCase(
    prisma, propertyFileRepo, storageService, platformSettingsService, propertyScopeService,
    idempotencyService, auditService, authorizationService, propertyFileClock,
  );
  const listPropertyFilesUseCase = new ListPropertyFilesUseCase(propertyFileRepo, propertyScopeService);
  const getPropertyFileDownloadUrlUseCase = new GetPropertyFileDownloadUrlUseCase(
    propertyFileRepo, storageService, propertyScopeService, propertyFileClock,
  );
  const addPropertyFileVersionUseCase = new AddPropertyFileVersionUseCase(
    propertyFileRepo, storageService, platformSettingsService, propertyScopeService,
    authorizationService, propertyFileClock,
  );
  const deletePropertyFileUseCase = new DeletePropertyFileUseCase(
    propertyFileRepo, propertyScopeService, auditService, authorizationService, propertyFileClock,
  );
  const createPropertyIssueUseCase = new CreatePropertyIssueUseCase(
    prisma, propertyIssueRepo, propertyFileRepo, inspectorAppointmentVisibility,
    platformSettingsService, idempotencyService, auditService, authorizationService, propertyFileClock,
  );
  const markPropertyIssueAsSeenUseCase = new MarkPropertyIssueAsSeenUseCase(
    propertyIssueRepo, propertyScopeService, auditService, authorizationService, propertyFileClock,
  );
  const deletePropertyIssueUseCase = new DeletePropertyIssueUseCase(
    prisma, propertyIssueRepo, propertyFileRepo, propertyScopeService, auditService,
    authorizationService, propertyFileClock,
  );
  const listPropertyIssuesUseCase = new ListPropertyIssuesUseCase(
    propertyIssueRepo, propertyFileRepo, propertyScopeService,
  );
  const countUnseenPropertyIssuesUseCase = new CountUnseenPropertyIssuesUseCase(
    propertyIssueRepo, authorizationService,
  );
  // ── Inspector document submission (D-#27, platform-scoped) ─────────────────
  const inspectorDocumentClock = new SystemClock();
  const inspectorDocumentSubmissionRepo = new PrismaInspectorDocumentSubmissionRepository(prisma);
  const inspectorDocumentExpiryReminderRepo = new PrismaInspectorDocumentExpiryReminderRepository(prisma);
  const inspectorVerifiedExpiryReader = new PrismaInspectorVerifiedExpiryReader(prisma);
  const inspectorDocumentObjectRetentionService = new InspectorDocumentObjectRetentionService(
    inspectorDocumentSubmissionRepo, storageService, logger,
  );
  const presignInspectorDocumentUseCase = new PresignInspectorDocumentUseCase(
    inspectorDocumentSubmissionRepo, storageService, authorizationService, auditService, inspectorDocumentClock,
  );
  const confirmInspectorDocumentSubmissionUseCase = new ConfirmInspectorDocumentSubmissionUseCase(
    prisma, inspectorDocumentSubmissionRepo, storageService, authorizationService, auditService, inspectorDocumentClock, logger,
  );
  const listMyInspectorDocumentSubmissionsUseCase = new ListMyInspectorDocumentSubmissionsUseCase(
    inspectorDocumentSubmissionRepo, authorizationService,
  );
  const listInspectorDocumentReviewQueueUseCase = new ListInspectorDocumentReviewQueueUseCase(
    inspectorDocumentSubmissionRepo, authorizationService,
  );
  const getInspectorDocumentSubmissionUseCase = new GetInspectorDocumentSubmissionUseCase(
    inspectorDocumentSubmissionRepo, storageService, authorizationService,
  );
  const approveInspectorDocumentSubmissionUseCase = new ApproveInspectorDocumentSubmissionUseCase(
    prisma, inspectorDocumentSubmissionRepo, inspectorRepo, authorizationService, auditService,
    publishSystemInspectorNoticeUseCase, inspectorDocumentClock, logger,
  );
  const rejectInspectorDocumentSubmissionUseCase = new RejectInspectorDocumentSubmissionUseCase(
    prisma, inspectorDocumentSubmissionRepo, authorizationService, auditService,
    publishSystemInspectorNoticeUseCase, inspectorDocumentClock, logger,
  );
  const inspectorDocumentExpiryReminderWorker = new InspectorDocumentExpiryReminderWorker(
    inspectorVerifiedExpiryReader, inspectorDocumentSubmissionRepo, inspectorDocumentExpiryReminderRepo,
    auditService, publishSystemInspectorNoticeUseCase, inspectorDocumentClock, logger,
  );

  const propertyFileRetentionWorker = new PropertyFileRetentionWorker(
    propertyFileRepo, storageService, platformSettingsService, auditService, logger, propertyFileClock,
    inspectorDocumentObjectRetentionService,
  );

  // Rental-tenant portal issue reporting (F10-4): token-scoped presign/confirm/
  // create/list, reusing the F10-1 property-file repositories and storage.
  const presignPortalIssuePhotoUseCase = new PresignPortalIssuePhotoUseCase(
    propertyFileRepo, propertyIssueRepo, storageService, platformSettingsService, propertyFileClock,
  );
  const confirmPortalIssuePhotoUseCase = new ConfirmPortalIssuePhotoUseCase(
    prisma, propertyFileRepo, propertyIssueRepo, storageService, platformSettingsService,
    idempotencyService, propertyFileClock,
  );
  const createPortalIssueUseCase = new CreatePortalIssueUseCase(
    prisma, propertyIssueRepo, propertyFileRepo, platformSettingsService, idempotencyService,
    auditService, propertyFileClock,
  );
  const listPortalIssuesUseCase = new ListPortalIssuesUseCase(propertyIssueRepo, propertyFileRepo);

  // Day plan (F04-2): persistence + compute + the inspector's own read.
  const dayPlanRepo = new PrismaDayPlanRepository(prisma);
  const dayPlanInputReader = new PrismaDayPlanInputReader(prisma);
  const dayPlanClock = new SystemClock();
  const computeDayPlanUseCase = new ComputeDayPlanUseCase(
    dayPlanInputReader, dayPlanRepo, planRouteService, platformSettingsService, logger, dayPlanClock,
  );
  const getMyDayPlanUseCase = new GetMyDayPlanUseCase(
    dayPlanInputReader, dayPlanRepo, computeDayPlanUseCase, dayPlanClock,
  );
  const saveDayPlanOrderUseCase = new SaveDayPlanOrderUseCase(
    dayPlanInputReader, dayPlanRepo, computeDayPlanUseCase, auditService, dayPlanClock,
  );
  const recalculateDayPlanUseCase = new RecalculateDayPlanUseCase(
    dayPlanInputReader, dayPlanRepo, computeDayPlanUseCase, auditService, dayPlanClock,
  );
  const setDayPlanOriginUseCase = new SetDayPlanOriginUseCase(
    dayPlanInputReader, dayPlanRepo, computeDayPlanUseCase, dayPlanClock, geocodingService, auditService, logger,
  );
  const clearDayPlanOriginUseCase = new ClearDayPlanOriginUseCase(
    dayPlanInputReader, dayPlanRepo, computeDayPlanUseCase, dayPlanClock, auditService,
  );
  const getFreshStopForAppointmentUseCase = new GetFreshStopForAppointmentUseCase(
    dayPlanInputReader, dayPlanRepo, computeDayPlanUseCase, dayPlanClock,
  );
  const publishDayPlansUseCase = new PublishDayPlansUseCase(
    dayPlanInputReader, dayPlanRepo, computeDayPlanUseCase, publishSystemInspectorNoticeUseCase,
    auditService, metrics, logger, dayPlanClock,
  );
  const getRouteEtaAccuracyUseCase = new GetRouteEtaAccuracyUseCase(dayPlanRepo, dayPlanClock);
  const previewRouteWeightsUseCase = new PreviewRouteWeightsUseCase(
    dayPlanInputReader, planRouteService, platformSettingsService, authorizationService, dayPlanClock,
  );
  const previewDayPlanOrderUseCase = new PreviewDayPlanOrderUseCase(
    dayPlanInputReader, dayPlanRepo, planRouteService, dayPlanClock,
  );
  const getDayPlanSheetUseCase = new GetDayPlanSheetUseCase(
    getMyDayPlanUseCase,
    new DayPlanSheetRenderer(new ExcelJsXlsxGenerator(), new PdfKitDayPlanSheetGenerator()),
    auditService,
    dayPlanClock,
  );
  new MarkDayPlansStaleSubscriber(dayPlanRepo, new PrismaGroupAppointmentReader(prisma), logger).register(domainEventBus);
  const listPlatformSettingsUseCase = new ListPlatformSettingsUseCase(platformSettingRepo, authorizationService);
  const getPlatformSettingUseCase = new GetPlatformSettingUseCase(platformSettingRepo, authorizationService);
  const updatePlatformSettingUseCase = new UpdatePlatformSettingUseCase(
    platformSettingRepo, authorizationService, auditService, platformSettingsService, domainEventBus, logger,
    // F08-2 (L-F08-08): register the inspectorProgram save hook at the composition
    // root so platform-settings never imports inspector-program (clean dependency
    // direction) and the use case stays untouched.
    { ...PLATFORM_SETTING_SAVE_HOOKS, inspectorProgram: prepareInspectorProgramSettingForSave },
  );

  // Inspector execution use cases
  const getInspectorScheduleUseCase = new GetInspectorScheduleUseCase(
    appointmentRepo, inspectionExecutionRepo, authorizationService, reportSyncReader,
  );
  const getAppointmentDetailUseCase = new GetAppointmentDetailUseCase(
    appointmentRepo, inspectionExecutionRepo, serviceTypeReaderForExec, authorizationService, tenantRepo, appCredentialRepo,
    contactReaderForExec, logger,
    tenantTimezoneLookup,
    platformSettingsService,
    inspectorFieldEventRepo,
  );
  const startInspectionUseCase = new StartInspectionUseCase(
    appointmentRepo, inspectionExecutionRepo, idempotencyService, auditService, serviceTypeReaderForExec, authorizationService,
    platformSettingsService,
    tenantTimezoneLookup,
  );
  const finishInspectionUseCase = new FinishInspectionUseCase(
    inspectionExecutionRepo, idempotencyService,
    executeStatusTransitionUseCase, appointmentRepo, auditService, authorizationService,
    prisma,
    platformSettingsService,
    inspectorFieldEventRepo,
  );
  const getAvailablePeriodsUseCase = new GetAvailablePeriodsUseCase(inspectorRepo);
  const getInspectorEarningsSummaryUseCase = new GetInspectorEarningsSummaryUseCase(financialEntryRepo);
  const previewInvoiceUseCase = new PreviewInvoiceUseCase(inspectorRepo, financialEntryRepo);
  const requestInvoiceUseCase = new RequestInvoiceUseCase(inspectorInvoiceRepo, financialEntryRepo, inspectorRepo, auditService);
  const reopenExecutionUseCase = new ReopenExecutionUseCase(
    inspectionExecutionRepo, appointmentRepo, auditService, authorizationService,
  );

  // Inspector field events (F03): "Can't do this job" and "Running late".
  const notifyInspectorUnableService = new NotifyInspectorUnableService(
    userManagementRepo, createNotificationUseCase, logger,
  );
  const reportCantDoUseCase = new ReportCantDoUseCase(
    inspectorFieldEventRepo, inspectionExecutionRepo, appointmentRepo, executeStatusTransitionUseCase,
    idempotencyService, auditService, authorizationService, notifyInspectorUnableService,
    domainEventBus, logger, prisma,
  );
  const reportLateNoticeUseCase = new ReportLateNoticeUseCase(
    inspectorFieldEventRepo, inspectionExecutionRepo, appointmentRepo, idempotencyService,
    auditService, authorizationService, new NullPublishedStopStartReader(), tenantTimezoneLookup,
    domainEventBus, logger, prisma,
  );
  const getAppointmentFieldActivityUseCase = new GetAppointmentFieldActivityUseCase(
    appointmentRepo, inspectionExecutionRepo, inspectorFieldEventRepo, inspectorRepo, authorizationService,
  );

  // Report sync "awaiting sync" tracked state (#8): INSP declare/clear/list, AM/OP ops
  // list/clear, and the QA sweep that alerts the ops team once per stuck report.
  const declareReportSyncPendingUseCase = new DeclareReportSyncPendingUseCase(
    inspectionExecutionRepo, appointmentRepo, appCredentialRepo, authorizationService, auditService,
  );
  const clearReportSyncPendingUseCase = new ClearReportSyncPendingUseCase(
    inspectionExecutionRepo, appointmentRepo, authorizationService, auditService,
  );
  const listReportSyncPendingUseCase = new ListReportSyncPendingUseCase(
    reportSyncReader, authorizationService,
  );
  const listInspectorReportSyncPendingUseCase = new ListInspectorReportSyncPendingUseCase(
    reportSyncReader, authorizationService,
  );
  const notifyReportSyncStuckService = new NotifyReportSyncStuckService(
    userManagementRepo, createNotificationUseCase, logger,
  );
  const alertStuckReportSyncUseCase = new AlertStuckReportSyncUseCase(
    reportSyncReader, inspectionExecutionRepo, platformSettingsService, notifyReportSyncStuckService, logger,
  );
  const alertStuckReportSyncWorker = new AlertStuckReportSyncWorker(alertStuckReportSyncUseCase);
  // Execution-density map read (F09-1): aggregation stays in Postgres; the reader
  // has no method that returns a raw coordinate.
  const executionDensityReader = new PrismaExecutionDensityReader(prisma);
  const getExecutionDensityUseCase = new GetExecutionDensityUseCase(executionDensityReader);

  // Reliability metrics engine (F07-1) — dark; consumed by the F07-2 snapshot job
  // and F08. No routes in this slice.
  const reliabilityMetricsService = new ReliabilityMetricsService(
    new PrismaReliabilityFactsReader(prisma),
    platformSettingsService,
  );
  // Reliability snapshot, API and recompute (F07-2). The snapshot job serializes
  // on a transaction advisory lock; the recompute subscriber (reliabilityIndex
  // only) enqueues a delayed run after the F03 settings event.
  const reliabilitySnapshotRepo = new PrismaReliabilitySnapshotRepository(prisma);
  const reliabilityIndexReader = new ReliabilityIndexReader(reliabilitySnapshotRepo);
  const reliabilityJobQueue = env.ENABLE_JOB_QUEUE === 'true' ? new PgBossJobQueue() : new StubJobQueue();
  const computeReliabilitySnapshotsUseCase = new ComputeReliabilitySnapshotsUseCase(
    reliabilitySnapshotRepo,
    reliabilityMetricsService,
    platformSettingsService,
    logger,
  );
  const ensureTodaySnapshotUseCase = new EnsureTodaySnapshotUseCase(
    reliabilityJobQueue,
    (snapshotDate) => reliabilitySnapshotRepo.findRowComputedAtForDate(snapshotDate),
    () => reliabilitySnapshotRepo.findReliabilitySettingsUpdatedAt(),
    logger,
  );
  const getReliabilityRankingUseCase = new GetReliabilityRankingUseCase(
    reliabilityIndexReader,
    platformSettingsService,
    authorizationService,
  );
  const getInspectorReliabilityUseCase = new GetInspectorReliabilityUseCase(
    reliabilityIndexReader,
    reliabilitySnapshotRepo,
    platformSettingsService,
    authorizationService,
  );
  const recomputeReliabilityOnSettingsChangeSubscriber = new RecomputeReliabilityOnSettingsChangeSubscriber(
    reliabilityJobQueue,
    logger,
  );
  domainEventBus.subscribe(
    PLATFORM_SETTING_EVENTS.UPDATED,
    (event) => recomputeReliabilityOnSettingsChangeSubscriber.handle(event),
  );
  // Inspector program (F08-1): goals, rewards, closure job, levels/streaks. Platform
  // -scoped (no tenant_id); the approval hook is no-op until TASK-F08-6 (Q12).
  const inspectorProgramClock = new SystemClock();
  const inspectorProgramJobQueue = env.ENABLE_JOB_QUEUE === 'true' ? new PgBossJobQueue() : new StubJobQueue();
  const goalRepository = new PrismaGoalRepository(prisma);
  const goalScopeReader = new PrismaGoalScopeReader(prisma);
  const rewardAwardRepository = new PrismaRewardAwardRepository(prisma);
  const goalPeriodClosureRepository = new PrismaGoalPeriodClosureRepository(prisma);
  const programInspectorReader = new PrismaProgramInspectorReader(prisma);
  // Q12 (F08-6): the real hook mints/voids/reverses the INSPECTOR_BONUS ledger entry inside the
  // reward transaction. financialEntryRepo implements IBonusEntryWriter.
  const rewardAwardApprovalHook: IRewardAwardApprovalHook = new BonusLedgerHook(financialEntryRepo);
  const closeGoalPeriodsUseCase = new CloseGoalPeriodsUseCase(
    goalRepository,
    goalPeriodClosureRepository,
    rewardAwardRepository,
    programInspectorReader,
    reliabilityMetricsService,
    reliabilityIndexReader,
    platformSettingsService,
    auditService,
    logger,
    prisma,
  );
  const inspectorProgramStandingService = new InspectorProgramStandingService(
    goalRepository,
    goalPeriodClosureRepository,
    programInspectorReader,
    reliabilityMetricsService,
    reliabilityIndexReader,
    platformSettingsService,
    inspectorProgramClock,
  );
  const recentRewardAwardReader = new PrismaRecentRewardAwardReader(prisma);
  const getInspectorProgramUseCase = new GetInspectorProgramUseCase(
    inspectorProgramStandingService,
    reliabilityIndexReader,
    recentRewardAwardReader,
    platformSettingsService,
    inspectorProgramClock,
  );
  // One daily job: COMPUTE steps close periods then enqueue the 08:00 MESSAGES run;
  // the three MESSAGES steps (F08-4) run only in that 08:00 run, in this order.
  const runInspectorProgramDailyUseCase = new RunInspectorProgramDailyUseCase([
    closeGoalPeriodsUseCase,
    new ScheduleMessagesRunStep(inspectorProgramJobQueue),
    new SendGoalReachedMessagesStep(
      recentRewardAwardReader,
      programInspectorReader,
      publishSystemInspectorNoticeUseCase,
      logger,
    ),
    new SendLevelChangeMessagesStep(
      reliabilitySnapshotRepo,
      platformSettingsService,
      new F02RecentProgramNoticeReader(hasRecentSystemNoticeUseCase),
      publishSystemInspectorNoticeUseCase,
      logger,
    ),
    new SendStreakRiskMessagesStep(
      programInspectorReader,
      inspectorProgramStandingService,
      goalPeriodClosureRepository,
      publishSystemInspectorNoticeUseCase,
      logger,
    ),
  ]);
  const listRewardAwardsUseCase = new ListRewardAwardsUseCase(rewardAwardRepository, authorizationService);
  const getProgramPeriodSummaryUseCase = new GetProgramPeriodSummaryUseCase(
    goalRepository,
    goalPeriodClosureRepository,
    rewardAwardRepository,
    programInspectorReader,
    authorizationService,
    inspectorProgramClock,
  );
  // F08-1 (Esteio slice): goal CRUD, reward approve/void and the region-delete guard.
  const createGoalUseCase = new CreateGoalUseCase(
    goalRepository,
    goalScopeReader,
    auditService,
    authorizationService,
    inspectorProgramClock,
  );
  const updateGoalUseCase = new UpdateGoalUseCase(
    goalRepository,
    goalPeriodClosureRepository,
    auditService,
    authorizationService,
    inspectorProgramClock,
    prisma,
  );
  const listGoalsUseCase = new ListGoalsUseCase(goalRepository, authorizationService, inspectorProgramClock);
  const getGoalUseCase = new GetGoalUseCase(
    goalRepository,
    goalPeriodClosureRepository,
    authorizationService,
    inspectorProgramClock,
  );
  const listProgramPeriodsUseCase = new ListProgramPeriodsUseCase(authorizationService, inspectorProgramClock);
  const approveRewardAwardUseCase = new ApproveRewardAwardUseCase(
    rewardAwardRepository,
    rewardAwardApprovalHook,
    auditService,
    authorizationService,
    idempotencyService,
    inspectorProgramClock,
    prisma,
  );
  const voidRewardAwardUseCase = new VoidRewardAwardUseCase(
    rewardAwardRepository,
    rewardAwardApprovalHook,
    auditService,
    authorizationService,
    idempotencyService,
    inspectorProgramClock,
    prisma,
  );
  const regionGoalUsageChecker = new RegionGoalUsageChecker(goalRepository);
  // Live Day read model (F05-1): one aggregated query, zero Mapbox; reads thresholds
  // through the shared IPlatformSettingsReader (30 s cache).
  const liveDayReadRepository = new PrismaLiveDayReadRepository(prisma);
  const getLiveDayUseCase = new GetLiveDayUseCase(liveDayReadRepository, platformSettingsService);
  const getLockedTimeUseCase = new GetLockedTimeUseCase(liveDayReadRepository);
  // F05-1 US5: per-inspector Live Day alert threshold config (platform-scoped).
  const getInspectorAlertThresholdsUseCase = new GetInspectorAlertThresholdsUseCase(
    inspectorRepo,
    platformSettingsService,
    authorizationService,
  );
  const updateInspectorAlertThresholdsUseCase = new UpdateInspectorAlertThresholdsUseCase(
    inspectorRepo,
    platformSettingsService,
    authorizationService,
    auditService,
  );
  // Completion reminder (F03, 03.16): reuses F02's PublishSystemInspectorNoticeUseCase.
  const completionReminderReader = new PrismaCompletionReminderReader(prisma);
  const sendCompletionRemindersUseCase = new SendCompletionRemindersUseCase(
    completionReminderReader, platformSettingsService, tenantTimezoneLookup,
    publishSystemInspectorNoticeUseCase, inspectorNoticeRepo, auditService, logger,
  );

  // Audit use cases
  const auditEntityLabelResolver = new PrismaAuditEntityLabelResolver(prisma);
  const listAuditLogsUseCase = new ListAuditLogsUseCase(
    auditLogRepo,
    userManagementRepo,
    piiFieldMappingRepo,
    tenantRepo,
    auditEntityLabelResolver,
  );

  // Feature 020: data subject erasure workflow (AM-only, LGPD compliance)
  const erasurePiiResolver = new PrismaErasurePiiResolver(userManagementRepo, auditLogRepo);
  const tenantPortalActivityScanner = new PrismaTenantPortalActivityScanner(prisma);
  const previewDataSubjectErasureUseCase = new PreviewDataSubjectErasureUseCase(
    dataSubjectErasureRequestRepo,
    auditLogRepo,
    piiFieldMappingRepo,
    erasurePiiResolver,
    tenantPortalActivityScanner,
  );
  const executeDataSubjectErasureUseCase = new ExecuteDataSubjectErasureUseCase(
    dataSubjectErasureRequestRepo,
    auditLogRepo,
    piiFieldMappingRepo,
    erasurePiiResolver,
    auditService,
    prisma,
    logger,
  );
  const getDataSubjectErasureRequestUseCase = new GetDataSubjectErasureRequestUseCase(
    dataSubjectErasureRequestRepo,
  );
  const listDataSubjectErasureRequestsUseCase = new ListDataSubjectErasureRequestsUseCase(
    dataSubjectErasureRequestRepo,
  );

  // Service group use cases (the repository itself is constructed earlier, because
  // the appointment-transition use case needs it to detect terminal group links)
  const createServiceGroupUseCase = new CreateServiceGroupUseCase(serviceGroupRepo, appointmentRepo, auditService, authorizationService, serviceRegionRepo, undefined, logger);
  const getServiceGroupUseCase = new GetServiceGroupUseCase(serviceGroupRepo, authorizationService);
  const listServiceGroupsUseCase = new ListServiceGroupsUseCase(serviceGroupRepo, authorizationService);
  const publishServiceGroupUseCase = new PublishServiceGroupUseCase(serviceGroupRepo, auditService, serviceRegionRepo, authorizationService, domainEventBus);

  // Deferred from the appointment block above: INGOING/OUTGOING appointments are
  // grouped and published on creation, which needs the two use cases just built.
  // Wiring it into CreateAppointmentUseCase covers the import commit worker too,
  // since that worker calls the use case directly rather than the HTTP route.
  const autoGroupIngoingOutgoingService = new AutoGroupIngoingOutgoingService(
    createServiceGroupUseCase, publishServiceGroupUseCase, serviceRegionRepo, auditService, logger,
  );
  const createAppointmentUseCase = new CreateAppointmentUseCase(
    appointmentRepo, branchRepo, propertyRepo, serviceTypeRepo, pricingRuleRepo,
    createPropertyUseCase, auditService, authorizationService, tenantRepo, contactRepo,
    undefined, idempotencyService, appCredentialRepo, autoGroupIngoingOutgoingService,
    tenantTimezoneLookup,
  );
  const assignInspectorManuallyUseCase = new AssignInspectorManuallyUseCase(serviceGroupRepo, inspectorRepo, auditService, serviceRegionRepo, idempotencyService, authorizationService, domainEventBus, availabilitySlotRepo);
  // F08-2: early-access policy composes the F08-1 standing service + F07 snapshot
  // date + platform settings; the service-group use cases depend only on the port.
  const offerEarlyAccessPolicy = new OfferEarlyAccessPolicy(
    inspectorProgramStandingService,
    platformSettingsService,
    reliabilityIndexReader,
    logger,
  );
  const acceptOfferUseCase = new AcceptOfferUseCase(serviceGroupRepo, inspectorRepo, auditService, idempotencyService, authorizationService, domainEventBus, availabilitySlotRepo, offerEarlyAccessPolicy, logger);
  const getMarketplaceOffersUseCase = new GetMarketplaceOffersUseCase(serviceGroupRepo, inspectorRepo, authorizationService, offerEarlyAccessPolicy);
  const getMarketplaceOfferDetailUseCase = new GetMarketplaceOfferDetailUseCase(serviceGroupRepo, inspectorRepo, authorizationService, offerEarlyAccessPolicy);
  const cancelServiceGroupUseCase = new CancelServiceGroupUseCase(serviceGroupRepo, auditService, authorizationService, domainEventBus);
  const rejectServiceGroupUseCase = new RejectServiceGroupUseCase(serviceGroupRepo, auditService, authorizationService, domainEventBus);
  const updateServiceGroupUseCase = new UpdateServiceGroupUseCase(serviceGroupRepo, auditService, authorizationService, appointmentRepo, logger);
  const republishServiceGroupUseCase = new RepublishServiceGroupUseCase(serviceGroupRepo, auditService, authorizationService);
  const unpublishServiceGroupUseCase = new UnpublishServiceGroupUseCase(serviceGroupRepo, auditService, authorizationService);

  const getAvailableGroupsUseCase = new GetAvailableGroupsUseCase(appointmentRepo, serviceGroupRepo);
  // A released group whose last appointment dies has nothing left to execute. Declared
  // here because both the portal group-move (below) and the transition subscriber
  // (registered later) consume it.
  const cancelEmptyGroupService = new CancelEmptyGroupService(
    serviceGroupRepo, auditService, logger, domainEventBus,
  );

  const joinGroupUseCase = new JoinGroupUseCase(
    appointmentRepo,
    serviceGroupRepo,
    rentalTenantPortalActivityRepo,
    rentalTenantPortalTokenRepo,
    auditService,
    executeStatusTransitionUseCase,
    notifyOnRentalTenantPortalActionHandler,
    cancelEmptyGroupService,
    confirmationCycleService,
    logger,
    prisma,
  );

  // 026 — Add appointments to existing group + read-only eligibility preview.
  const addAppointmentsToGroupUseCase = new AddAppointmentsToGroupUseCase(
    serviceGroupRepo,
    appointmentRepo,
    auditService,
    authorizationService,
    inspectorRepo,
    serviceRegionRepo,
    domainEventBus,
    logger,
  );
  const checkAppointmentsEligibilityForGroupUseCase = new CheckAppointmentsEligibilityForGroupUseCase(
    serviceGroupRepo,
    appointmentRepo,
    authorizationService,
  );
  const findAddableGroupsForAppointmentsUseCase = new FindAddableGroupsForAppointmentsUseCase(
    serviceGroupRepo,
    appointmentRepo,
    authorizationService,
  );
  // Move appointments already in a live group to a different active group.
  const findMoveTargetGroupsForAppointmentsUseCase = new FindMoveTargetGroupsForAppointmentsUseCase(
    serviceGroupRepo,
    appointmentRepo,
    authorizationService,
  );
  const moveAppointmentsToGroupUseCase = new MoveAppointmentsToGroupUseCase(
    serviceGroupRepo,
    appointmentRepo,
    auditService,
    authorizationService,
    inspectorRepo,
    serviceRegionRepo,
    confirmationCycleService,
    cancelEmptyGroupService,
    idempotencyService,
    domainEventBus,
    logger,
  );

  // Group "Send portal link" — preview + execute. Reuses the per-appointment
  // GeneratePortalTokenUseCase and the bulk-resend idempotency bucket.
  const getGroupPortalLinkPlanUseCase = new GetGroupPortalLinkPlanUseCase(
    serviceGroupRepo,
    authorizationService,
  );
  const sendGroupPortalLinksUseCase = new SendGroupPortalLinksUseCase(
    serviceGroupRepo,
    generatePortalTokenUseCase,
    confirmationCycleService,
    idempotencyService,
    auditService,
    authorizationService,
    undefined,
    prisma,
  );

  const changeGroupInspectorUseCase = new ChangeGroupInspectorUseCase(
    serviceGroupRepo,
    inspectorRepo,
    serviceRegionRepo,
    auditService,
    authorizationService,
    idempotencyService,
    domainEventBus,
  );

  // Force-confirm is folded into the schedule change as the FORCE_CONFIRM strategy
  // (atomic single call), so this use case is an internal collaborator — no route.
  const forceConfirmGroupUseCase = new ForceConfirmGroupUseCase(
    serviceGroupRepo,
    appointmentRepo,
    auditService,
    authorizationService,
    confirmationCycleService,
  );

  const changeGroupScheduleUseCase = new ChangeGroupScheduleUseCase(
    serviceGroupRepo,
    appointmentRepo,
    auditService,
    authorizationService,
    idempotencyService,
    sendGroupPortalLinksUseCase,
    confirmationCycleService,
    notifyOnAdminRescheduleHandler,
    forceConfirmGroupUseCase,
    domainEventBus,
    logger,
  );

  // Billing use cases (repos + createFinancialEntriesOnDoneUseCase created above)
  const listFinancialEntriesUseCase = new ListFinancialEntriesUseCase(financialEntryRepo, auditService);
  const getFinancialSummaryUseCase = new GetFinancialSummaryUseCase(financialEntryRepo, tenantRepo);
  const getFinancialEntryUseCase = new GetFinancialEntryUseCase(financialEntryRepo);
  const approveFinancialEntryUseCase = new ApproveFinancialEntryUseCase(financialEntryRepo, auditService, authorizationService, idempotencyService);
  const cancelFinancialEntryUseCase = new CancelFinancialEntryUseCase(financialEntryRepo, auditService, authorizationService);
  const createManualAdjustmentUseCase = new CreateManualAdjustmentUseCase(
    financialEntryRepo,
    auditService,
    idempotencyService,
    tenantRepo,
    appointmentRepo,
    inspectorRepo,
    authorizationService,
  );
  const createRefundUseCase = new CreateRefundUseCase(financialEntryRepo, auditService, idempotencyService, authorizationService);
  const billingJobQueue = env.ENABLE_JOB_QUEUE === 'true'
    ? new PgBossJobQueue()
    : new StubJobQueue();
  const reportStorageService = s3Client
    ? new SupabaseReportStorageService(s3Client, env.SUPABASE_STORAGE_BUCKET)
    : new StubReportStorageService();
  const listInvoicesUseCase = new ListInvoicesUseCase(inspectorInvoiceRepo);
  const getInvoiceUseCase = new GetInvoiceUseCase(inspectorInvoiceRepo);
  const downloadInvoiceUseCase = new DownloadInvoiceUseCase(
    inspectorInvoiceRepo,
    reportStorageService,
  );
  // Q12 (F08-6): rewardAwardRepository implements IRewardAwardInvoiceSync — paying/reversing an
  // invoice advances/returns its linked rewards in the same transaction. (undefined clock → default)
  const markInvoicePaidUseCase = new MarkInvoicePaidUseCase(inspectorInvoiceRepo, auditService, authorizationService, idempotencyService, undefined, rewardAwardRepository);
  const batchMarkInvoicesPaidUseCase = new BatchMarkInvoicesPaidUseCase(inspectorInvoiceRepo, auditService, authorizationService, idempotencyService, undefined, rewardAwardRepository);
  const reverseInvoicePaymentUseCase = new ReverseInvoicePaymentUseCase(inspectorInvoiceRepo, auditService, authorizationService, idempotencyService, rewardAwardRepository);
  const getReconciliationSummaryUseCase = new GetReconciliationSummaryUseCase(inspectorInvoiceRepo, authorizationService);
  const getInvoiceSummaryUseCase = new GetInvoiceSummaryUseCase(inspectorInvoiceRepo, authorizationService);
  const voidFinancialEntryUseCase = new VoidFinancialEntryUseCase(financialEntryRepo, auditService, authorizationService, idempotencyService);
  const updateFinancialEntryUseCase = new UpdateFinancialEntryUseCase(financialEntryRepo, auditService, authorizationService, idempotencyService);
  const approveDraftInvoiceUseCase = new ApproveDraftInvoiceUseCase(inspectorInvoiceRepo, financialEntryRepo, auditService, authorizationService, billingJobQueue, idempotencyService, rewardAwardRepository);
  const rejectDraftInvoiceUseCase = new RejectDraftInvoiceUseCase(inspectorInvoiceRepo, auditService, authorizationService, idempotencyService);

  // Report repositories and use cases
  const reportRepo = new PrismaReportRepository(prisma);
  const xlsxGenerator = new ExcelJsXlsxGenerator();
  // 031 — agency financial statement export reuses the report XLSX generator.
  const exportAgencyFinancialUseCase = new ExportAgencyFinancialUseCase(financialEntryRepo, tenantRepo, xlsxGenerator);
  // Appointments-list "Generate Excel" — same generator, same filters as the list.
  const exportAppointmentsUseCase = new ExportAppointmentsUseCase(appointmentRepo, xlsxGenerator, authorizationService);
  const reportDataReader = new PrismaReportDataReader(prisma);
  const reportJobQueue = env.ENABLE_JOB_QUEUE === 'true'
    ? new PgBossJobQueue()
    : new StubJobQueue();
  const requestReportUseCase = new RequestReportUseCase(reportRepo, reportJobQueue, auditService);
  const getReportStatusUseCase = new GetReportStatusUseCase(reportRepo, userManagementRepo, reportStorageService);
  const downloadReportUseCase = new DownloadReportUseCase(reportRepo, reportStorageService);
  const listReportsUseCase = new ListReportsUseCase(reportRepo, userManagementRepo, reportStorageService);
  const processReportJobUseCase = new ProcessReportJobUseCase(
    reportRepo,
    reportStorageService,
    xlsxGenerator,
    reportDataReader,
    createNotificationUseCase,
    userManagementRepo,
    async (r) => {
      if (r.agencyScoped && r.tenantId) {
        return (await tenantTimezoneLookup.getTenantTimezone(r.tenantId)) ?? PLATFORM_TIMEZONE;
      }
      const requester = await prisma.user.findUnique({
        where: { id: r.requestedByUserId },
        select: { timezone: true },
      });
      return requester?.timezone ?? PLATFORM_TIMEZONE;
    },
  );

  // Notification providers and services (notificationRepo + notificationTemplateRepo created above)
  const notificationAttemptRepo = new PrismaNotificationAttemptRepository(prisma);
  const emailProvider = new DynamicEmailProvider(integrationConfigResolver, {
    bccRecipient: env.EMAIL_BCC_RECIPIENT,
    systemFromEmail: env.SYSTEM_EMAIL_FROM,
    systemBccRecipient: env.SYSTEM_EMAIL_BCC,
  });
  const smsProvider = new DynamicSmsProvider(integrationConfigResolver);
  const templateRenderer = new TemplateRendererService();
  const htmlSanitizer = new SanitizeHtmlService();
  const htmlToText = new HtmlToTextService();

  // Notification use cases
  const getTenantSettings = createTenantSettingsReader(prisma);
  const getAppointmentFlowType = createAppointmentFlowTypeReader(prisma);
  const getAgencyForwardRecipient = createAgencyForwardRecipientReader(prisma);

  const sendNotificationUseCase = new SendNotificationUseCase({
    notificationRepo,
    templateRepo: notificationTemplateRepo,
    attemptRepo: notificationAttemptRepo,
    emailProvider,
    smsProvider,
    templateRenderer,
    logger,
    metrics,
    getTenantSettings,
    getAppointmentFlowType,
    getAgencyForwardRecipient,
    // Thin port rather than the use case itself, so the send path does not take a
    // dependency on the create path (they are two ends of the same queue).
    forwardNotification: async (input) => {
      await createNotificationUseCase.execute(input);
    },
    htmlSanitizer,
    htmlToText,
    auditService,
    // Resolve the email logo from this environment's web app (dev/staging/prod).
    properfyLogoUrl: buildProperfyLogoUrl(env.WEB_APP_BASE_URL),
  });
  const retryNotificationUseCase = new RetryNotificationUseCase(notificationRepo, auditService, authorizationService, notificationJobQueue, logger);
  const handleProviderWebhookUseCase = new HandleProviderWebhookUseCase(notificationRepo, logger);
  const webhookSignatureValidator = createWebhookSignatureValidator({
    resendWebhookSecret: env.RESEND_WEBHOOK_SECRET,
  });
  const listNotificationsUseCase = new ListNotificationsUseCase(notificationRepo, authorizationService);
  const getNotificationUseCase = new GetNotificationUseCase(notificationRepo, authorizationService);
  const upsertNotificationTemplateUseCase = new UpsertNotificationTemplateUseCase(
    notificationTemplateRepo, templateRenderer, auditService, authorizationService,
    htmlSanitizer, htmlToText,
  );
  const deleteNotificationTemplateUseCase = new DeleteNotificationTemplateUseCase(
    notificationTemplateRepo, authorizationService, auditService,
  );
  const renderTemplatePreviewUseCase = new RenderTemplatePreviewUseCase(
    templateRenderer, htmlSanitizer, authorizationService, tenantRepo,
  );
  const getTemplateDefaultUseCase = new GetTemplateDefaultUseCase(
    notificationTemplateRepo, authorizationService,
  );

  const sendTestNotificationUseCase = new SendTestNotificationUseCase(
    notificationTemplateRepo, templateRenderer, emailProvider, smsProvider, auditService, authorizationService,
    { email: env.EMAIL_TEST_RECIPIENT_ALLOWLIST, sms: env.SMS_TEST_RECIPIENT_ALLOWLIST },
    { htmlSanitizer, htmlToText },
    tenantRepo,
  );
  const listNotificationTemplatesUseCase = new ListNotificationTemplatesUseCase(
    notificationTemplateRepo, authorizationService,
  );
  // createNotificationUseCase and notificationJobQueue created above (before appointments)
  const pollRetryableNotificationsUseCase = new PollRetryableNotificationsUseCase(notificationRepo, notificationJobQueue, logger);
  const pollSmsDeliveryUseCase = new PollSmsDeliveryUseCase(notificationRepo, smsProvider, logger);
  const dispatchRemindersUseCase = new DispatchRemindersUseCase(
    appointmentRepo, tenantRepo, notificationRepo,
    buildNotificationPayload, appointmentCodeFormatter,
    createNotificationUseCase, env.TENANT_PORTAL_BASE_URL,
  );
  const dispatchEscalationsUseCase = new DispatchEscalationsUseCase(
    appointmentRepo, branchRepo, tenantRepo, notificationRepo,
    buildNotificationPayload, appointmentCodeFormatter,
    createNotificationUseCase, env.TENANT_PORTAL_BASE_URL,
  );
  // F06 tenant-eta plan reader (consumed by TASK-F06-2; no HTTP route here).
  const tenantEtaPlanReader = new PrismaTenantEtaPlanReader(prisma, inspectorFieldEventRepo);

  // F06-2 tenant arrival-notice triggers (no HTTP route; driven by jobs + events).
  const tenantEtaNoticeLog = new PrismaTenantEtaNoticeLog(prisma);
  const tenantEtaNotifier = new TenantEtaNotifier(
    createNotificationUseCase,
    notificationRepo,
    buildNotificationPayload,
    appointmentCodeFormatter,
    env.TENANT_PORTAL_BASE_URL,
    metrics,
    logger,
  );
  const sendMorningEtaNoticesUseCase = new SendMorningEtaNoticesUseCase(
    tenantEtaPlanReader,
    getFreshStopForAppointmentUseCase,
    appointmentRepo,
    tenantRepo,
    tenantEtaNotifier,
    platformSettingsService,
    logger,
  );
  const evaluateTenantEtaUseCase = new EvaluateTenantEtaUseCase(
    tenantEtaPlanReader,
    getFreshStopForAppointmentUseCase,
    appointmentRepo,
    tenantRepo,
    tenantEtaNotifier,
    tenantEtaNoticeLog,
    platformSettingsService,
    notificationJobQueue,
    logger,
  );
  const sweepTenantEtaDelaysUseCase = new SweepTenantEtaDelaysUseCase(
    tenantEtaPlanReader,
    getFreshStopForAppointmentUseCase,
    appointmentRepo,
    tenantRepo,
    tenantEtaNotifier,
    tenantEtaNoticeLog,
    platformSettingsService,
    logger,
  );
  new EnqueueTenantEtaOnDoneSubscriber(notificationJobQueue, logger).register(domainEventBus);
  new EnqueueTenantEtaOnCantDoSubscriber(notificationJobQueue, logger).register(domainEventBus);
  new EnqueueTenantEtaOnLateNoticeSubscriber(notificationJobQueue, logger).register(domainEventBus);

  // Dashboard repositories and use cases
  const dashboardRepo = new PrismaDashboardRepository(prisma);
  const getDashboardStatsUseCase = new GetDashboardStatsUseCase(dashboardRepo);
  const dashboardAnalyticsRepo = new PrismaDashboardAnalyticsRepository(prisma);
  const getDashboardAnalyticsUseCase = new GetDashboardAnalyticsUseCase(dashboardAnalyticsRepo);
  const getAnalyticsHeatmapUseCase = new GetAnalyticsHeatmapUseCase(dashboardAnalyticsRepo);
  const inspectorWorkloadRepo = new PrismaInspectorWorkloadRepository(prisma);
  const getInspectorWorkloadUseCase = new GetInspectorWorkloadUseCase(inspectorWorkloadRepo);

  // Service region use cases (serviceRegionRepo instantiated earlier for inspector/marketplace use)
  const createServiceRegionUseCase = new CreateServiceRegionUseCase(serviceRegionRepo, auditService, authorizationService, tenantRepo);
  const updateServiceRegionUseCase = new UpdateServiceRegionUseCase(serviceRegionRepo, auditService, authorizationService);
  const getServiceRegionUseCase = new GetServiceRegionUseCase(serviceRegionRepo, authorizationService, userRepo);
  const listServiceRegionsUseCase = new ListServiceRegionsUseCase(serviceRegionRepo, authorizationService);
  const deactivateServiceRegionUseCase = new DeactivateServiceRegionUseCase(serviceRegionRepo, auditService, authorizationService, domainEventBus);
  const reactivateServiceRegionUseCase = new ReactivateServiceRegionUseCase(serviceRegionRepo, auditService, authorizationService, domainEventBus);
  const deleteServiceRegionUseCase = new DeleteServiceRegionUseCase(
    serviceRegionRepo,
    auditService,
    authorizationService,
    regionGoalUsageChecker,
  );
  const resolveRegionsUseCase = new ResolveRegionsUseCase(serviceRegionRepo, authorizationService);

  // Service region event handlers
  const notifyInspectorsOnRegionDeactivationHandler = new NotifyInspectorsOnRegionDeactivationHandler(
    inspectorRepo, createNotificationUseCase, logger,
  );
  domainEventBus.subscribe(
    SERVICE_REGION_EVENTS.DEACTIVATED,
    (event) => notifyInspectorsOnRegionDeactivationHandler.handle(event),
  );

  // Appointment event handlers
  const compensateFinancialOnDoneRejectedHandler = new CompensateFinancialOnDoneRejectedHandler(
    financialEntryRepo, auditService,
  );
  domainEventBus.subscribe(
    APPOINTMENT_EVENTS.DONE_REJECTED,
    (event) => compensateFinancialOnDoneRejectedHandler.handle(event),
  );

  // Appointment import — preview/commit split (depends on reportStorageService and job queue)
  const appointmentImportRepo = new PrismaAppointmentImportRepository(prisma);
  const fyRepo = new PrismaFyRepository(prisma);
  const importJobQueue = env.ENABLE_JOB_QUEUE === 'true'
    ? new PgBossJobQueue()
    : new StubJobQueue();
  // Rental-tenant notifications for group acceptance paths (marketplace accept
  // + manual assign), which schedule appointments outside the transition use case.
  new NotifyOnGroupAcceptedSubscriber(serviceGroupRepo, notifyOnStatusTransitionHandler, logger).register(domainEventBus);

  // Inspector-directed mail for operator-driven group changes; the bulk member
  // writes emit no status transition, so nothing else would tell either inspector.
  new NotifyOnGroupInspectorChangeSubscriber(serviceGroupRepo, inspectorRepo, createNotificationUseCase, logger).register(domainEventBus);

  new CancelEmptyGroupOnTransitionSubscriber(cancelEmptyGroupService, logger).register(domainEventBus);

  // Clear a job's open completion reminders when it leaves SCHEDULED or its group
  // inspector is reassigned, so no "Finish your inspection" ghost lingers (#25).
  new ArchiveCompletionRemindersSubscriber(
    inspectorNoticeRepo,
    serviceGroupRepo,
    inspectorNoticeClock,
    logger,
  ).register(domainEventBus);

  // Clear the #8 "awaiting sync" marker when a DONE job is reopened/re-rejected or its
  // group inspector is reassigned, so no stale flag survives the change (FR-012).
  new ClearReportSyncOnReopenSubscriber(
    inspectionExecutionRepo,
    serviceGroupRepo,
    inspectorNoticeClock,
    logger,
  ).register(domainEventBus);

  // Satisfaction survey: extends the tenant's existing portal token and invites
  // them to rate the inspection once it is marked DONE. Requires the portal token
  // encrypter — without it the raw token cannot be recovered and no link can be
  // sent, so the subscriber is simply not registered.
  if (portalTokenEncrypter) {
    new InviteSurveyOnDoneSubscriber(
      appointmentRepo, rentalTenantPortalTokenRepo, satisfactionSurveyRepo, notificationRepo,
      tenantRepo, portalTokenEncrypter, buildNotificationPayload, appointmentCodeFormatter,
      createNotificationUseCase, env.TENANT_PORTAL_BASE_URL, logger,
    ).register(domainEventBus);
  }

  const appointmentImportRowResolver = new AppointmentImportRowResolver(
    propertyRepo, serviceTypeRepo, pricingRuleRepo, contactRepo,
  );
  const appointmentImportGeocodeVerifier = new ImportGeocodeVerifier(geocodingService, undefined, logger);
  const appointmentImportFileParser = new AppointmentImportFileParser();
  const previewAppointmentImportUseCase = new PreviewAppointmentImportUseCase(
    appointmentImportRepo, reportStorageService, branchRepo, appointmentImportRowResolver,
    appointmentImportGeocodeVerifier, authorizationService,
    appointmentImportFileParser,
    tenantTimezoneLookup,
  );
  const commitAppointmentImportUseCase = new CommitAppointmentImportUseCase(
    appointmentImportRepo, importJobQueue, authorizationService, idempotencyService,
  );
  const exportAppointmentImportErrorsUseCase = new ExportAppointmentImportErrorsUseCase(
    appointmentImportRepo, authorizationService,
  );
  const getImportStatusUseCase = new GetImportStatusUseCase(appointmentImportRepo, authorizationService);

  // Workers
  const cleanupSessionsWorker = new CleanupSessionsWorker(sessionRepo, logger);
  const keyExpiryCheckWorker = new KeyExpiryCheckWorker(jwtService, auditService, logger);
  const expireFilesWorker = new ExpireFilesWorker(reportRepo, reportStorageService, logger);
  const invoicePdfGenerator = new PdfKitInvoicePdfGenerator();
  const generateInvoiceFileWorker = new GenerateInvoiceFileWorker(
    inspectorInvoiceRepo, invoicePdfGenerator, reportStorageService, logger,
  );
  const expireTokensWorker = new ExpireTokensWorker(rentalTenantPortalTokenRepo, logger);
  const notifyStuckInspectionsWorker = new NotifyStuckInspectionsWorker(
    inspectionExecutionRepo, appointmentRepo, notificationRepo, createNotificationUseCase,
    userManagementRepo, logger,
  );
  const auditRetentionWorker = new AuditRetentionWorker(
    prisma,
    auditLogRepo,
    auditRetentionCategoryRepo,
    auditLegalHoldRepo,
    auditPreservationRuleRepo,
    auditService,
    logger,
    env.AUDIT_RETENTION_BATCH_SIZE,
  );

  // Reject unconfirmed appointments cleanup worker
  const rejectUnconfirmedAppointmentsUseCase = new RejectUnconfirmedAppointmentsUseCase(
    appointmentRepo, serviceGroupRepo, auditService, logger, confirmationCycleService, prisma,
    // Agency reschedule-cue email (INSPECTION_REJECTED_AGENCY) + inspector in-app notice
    // that their accepted job was removed — the sweep bypasses ExecuteStatusTransitionUseCase.
    notifyOnStatusTransitionHandler, publishSystemInspectorNoticeUseCase,
  );
  const rejectUnconfirmedWorker = new RejectUnconfirmedWorker(rejectUnconfirmedAppointmentsUseCase);

  // Backstop sweep for released groups left with nothing to execute.
  const cancelEmptyServiceGroupsUseCase = new CancelEmptyServiceGroupsUseCase(
    serviceGroupRepo, cancelEmptyGroupService, logger,
  );
  const cancelEmptyGroupsWorker = new CancelEmptyGroupsWorker(cancelEmptyServiceGroupsUseCase);

  // Opt-in stale-offer cleanup sweep (C8 #22/#25). Gated by the `offerExpiry`
  // platform setting (default off); hides expired PUBLISHED offers and emails the
  // operational team. Never touches the member appointments.
  const notifyOffersExpiredService = new NotifyOffersExpiredService(
    userManagementRepo, createNotificationUseCase, logger,
  );
  const expireStaleOffersUseCase = new ExpireStaleOffersUseCase(
    serviceGroupRepo, platformSettingsService, notifyOffersExpiredService, auditService, logger,
  );
  const expireStaleOffersWorker = new ExpireStaleOffersWorker(expireStaleOffersUseCase);

  // Feature 020 US5: operator control use cases
  const upsertRetentionCategoryUseCase = new UpsertRetentionCategoryUseCase(
    auditRetentionCategoryRepo,
    auditService,
  );
  const upsertPreservationRuleUseCase = new UpsertPreservationRuleUseCase(
    auditPreservationRuleRepo,
    auditService,
  );
  const placeLegalHoldUseCase = new PlaceLegalHoldUseCase(auditLegalHoldRepo, auditService);
  const releaseLegalHoldUseCase = new ReleaseLegalHoldUseCase(auditLegalHoldRepo, auditService);
  const upsertPiiFieldMappingUseCase = new UpsertPiiFieldMappingUseCase(
    piiFieldMappingRepo,
    auditService,
  );
  const triggerRetentionRunUseCase = new TriggerRetentionRunUseCase(
    auditRetentionWorker,
    auditService,
  );
  const listRetentionRunsUseCase = new ListRetentionRunsUseCase(auditLogRepo);
  const listRetentionCategoriesUseCase = new ListRetentionCategoriesUseCase(auditRetentionCategoryRepo);
  const listPreservationRulesUseCase = new ListPreservationRulesUseCase(auditPreservationRuleRepo);
  const listPiiFieldMappingsUseCase = new ListPiiFieldMappingsUseCase(piiFieldMappingRepo);
  const deletePreservationRuleUseCase = new DeletePreservationRuleUseCase(
    auditPreservationRuleRepo,
    auditService,
  );

  const appointmentImportCommitWorker = new AppointmentImportCommitWorker(
    appointmentImportRepo, reportStorageService, propertyRepo, tenantRepo, appointmentImportRowResolver,
    createAppointmentUseCase, importJobQueue, auditService, logger,
  );
  const sweepAbandonedAppointmentImportsWorker = new SweepAbandonedAppointmentImportsWorker(
    appointmentImportRepo, reportStorageService, logger,
  );

  return {
    prisma,
    auditService,
    domainEventBus,
    geocodingService,
    dayPlan: { planRouteService, computeDayPlanUseCase, getMyDayPlanUseCase, saveDayPlanOrderUseCase, recalculateDayPlanUseCase, setDayPlanOriginUseCase, clearDayPlanOriginUseCase, getFreshStopForAppointmentUseCase, getRouteEtaAccuracyUseCase, previewRouteWeightsUseCase, previewDayPlanOrderUseCase, getDayPlanSheetUseCase, jwtService, tenantRepo },
    tenantEta: {
      planReader: tenantEtaPlanReader,
      sendMorningEtaNoticesUseCase,
      evaluateTenantEtaUseCase,
      sweepTenantEtaDelaysUseCase,
      settingsReader: platformSettingsService,
    },
    auth: {
      loginUseCase,
      refreshTokenUseCase,
      logoutUseCase,
      getMeUseCase,
      updateMyTimezoneUseCase,
      changePasswordUseCase,
      revokeSessionUseCase,
      listSessionsUseCase,
      setupTotpUseCase,
      confirmTotpUseCase,
      disableTotpUseCase,
      requestPasswordResetUseCase,
      consumePasswordResetUseCase,
      jwtService,
      tenantRepo,
    },
    tenant: {
      createTenantUseCase,
      getTenantUseCase,
      listTenantsUseCase,
      updateTenantUseCase,
      uploadTenantLogoUseCase,
      deleteTenantLogoUseCase,
      activateTenantUseCase,
      deactivateTenantUseCase,
      createBranchUseCase,
      getBranchUseCase,
      listBranchesUseCase,
      updateBranchUseCase,
      deactivateBranchUseCase,
      activateBranchUseCase,
      jwtService,
      tenantRepo,
    },
    user: {
      createUserUseCase,
      getUserUseCase,
      listUsersUseCase,
      updateUserUseCase,
      deactivateUserUseCase,
      reactivateUserUseCase,
      unlockUserUseCase,
      resetUserPasswordUseCase,
      resetUserTotpUseCase,
      jwtService,
      tenantRepo,
    },
    property: {
      createPropertyUseCase,
      getPropertyUseCase,
      listPropertiesUseCase,
      getPropertySummaryUseCase,
      updatePropertyUseCase,
      deletePropertyUseCase,
      geocodePropertyUseCase,
      searchAddressesUseCase,
      jwtService,
      tenantRepo,
    },
    serviceType: {
      createServiceTypeUseCase,
      getServiceTypeUseCase,
      listServiceTypesUseCase,
      updateServiceTypeUseCase,
      jwtService,
      tenantRepo,
    },
    pricingRule: {
      createPricingRuleUseCase,
      listPricingRulesUseCase,
      updatePricingRuleUseCase,
      jwtService,
      tenantRepo,
    },
    inspector: {
      createInspectorUseCase,
      getInspectorUseCase,
      listInspectorsUseCase,
      listInspectorSurveysUseCase,
      updateInspectorUseCase,
      createAvailabilitySlotUseCase,
      listAvailabilitySlotsUseCase,
      updateAvailabilitySlotUseCase,
      linkInspectorToUserUseCase,
      deactivateInspectorUseCase,
      resetInspectorPasswordUseCase,
      generateInspectorPhotoUploadUrlUseCase,
      confirmInspectorPhotoUploadUseCase,
      updateInspectorSelfProfileUseCase,
      recordInspectorAppStateUseCase,
      generateInspectorDocumentUploadUrlUseCase,
      confirmInspectorDocumentUploadUseCase,
      getInspectorDocumentDownloadUrlUseCase,
      getInspectorAvailabilityTemplateUseCase,
      updateInspectorAvailabilityTemplateUseCase,
      getInspectorAvailabilityTemplateForOperatorUseCase,
      getInspectorAlertThresholdsUseCase,
      updateInspectorAlertThresholdsUseCase,
      jwtService,
      tenantRepo,
      slotRepo: availabilitySlotRepo,
      apiKeyRepo,
    },
    inspectorNotice: {
      publishInspectorNoticeUseCase,
      archiveInspectorNoticeUseCase,
      listInspectorNoticesUseCase,
      getInspectorNoticeUseCase,
      listMyInspectorNoticesUseCase,
      getMyInspectorNoticeUseCase,
      markInspectorNoticeReadUseCase,
      markAllMyInspectorNoticesReadUseCase,
      countMyUnreadInspectorNoticesUseCase,
      getPushConfigUseCase,
      upsertPushSubscriptionUseCase,
      unsubscribePushSubscriptionUseCase,
      jwtService,
      tenantRepo,
      // Internal contracts (no HTTP route) + worker use cases.
      publishSystemInspectorNoticeUseCase,
      hasRecentSystemNoticeUseCase,
      deliverInspectorNoticeUseCase,
      sweepUndeliveredInspectorNoticesUseCase,
      autoArchiveInspectorNoticesUseCase,
    },
    appointment: {
      createAppointmentUseCase,
      getAppointmentUseCase,
      getAppointmentFieldActivityUseCase,
      listAppointmentsUseCase,
      listAppointmentSuburbsUseCase,
      exportAppointmentsUseCase,
      updateAppointmentUseCase,
      executeStatusTransitionUseCase,
      performCrossCheckUseCase,
      forceManualConfirmationUseCase,
      setRentalTenantAvailabilityUseCase,
      reopenForRescheduleUseCase,
      previewAppointmentImportUseCase,
      commitAppointmentImportUseCase,
      exportAppointmentImportErrorsUseCase,
      getImportStatusUseCase,
      deleteAppointmentUseCase,
      bulkEditAppointmentsUseCase,
      bulkCrossCheckDoneUseCase,
      bulkResendReminderUseCase,
      bulkCancelAppointmentsUseCase,
      bulkRescheduleAppointmentsUseCase,
      bulkStatusTransitionUseCase,
      bulkAssignInspectorUseCase,
      bulkReopenForRescheduleUseCase,
      jwtService,
      tenantRepo,
      idempotencyService,
      getPortalLinkUseCase,
      apiKeyRepo,
    },
    audit: {
      listAuditLogsUseCase,
      jwtService,
      tenantRepo,
    },
    auditErasure: {
      previewDataSubjectErasureUseCase,
      executeDataSubjectErasureUseCase,
      getDataSubjectErasureRequestUseCase,
      listDataSubjectErasureRequestsUseCase,
      jwtService,
      tenantRepo,
    },
    auditRetention: {
      upsertRetentionCategoryUseCase,
      upsertPreservationRuleUseCase,
      deletePreservationRuleUseCase,
      placeLegalHoldUseCase,
      releaseLegalHoldUseCase,
      upsertPiiFieldMappingUseCase,
      triggerRetentionRunUseCase,
      listRetentionRunsUseCase,
      listRetentionCategoriesUseCase,
      listPreservationRulesUseCase,
      listPiiFieldMappingsUseCase,
      legalHoldRepo: auditLegalHoldRepo,
      jwtService,
      tenantRepo,
    },
    serviceGroup: {
      createServiceGroupUseCase,
      getServiceGroupUseCase,
      listServiceGroupsUseCase,
      publishServiceGroupUseCase,
      unpublishServiceGroupUseCase,
      assignInspectorManuallyUseCase,
      cancelServiceGroupUseCase,
      rejectServiceGroupUseCase,
      updateServiceGroupUseCase,
      republishServiceGroupUseCase,
      addAppointmentsToGroupUseCase,
      checkAppointmentsEligibilityForGroupUseCase,
      findAddableGroupsForAppointmentsUseCase,
      findMoveTargetGroupsForAppointmentsUseCase,
      moveAppointmentsToGroupUseCase,
      getGroupPortalLinkPlanUseCase,
      sendGroupPortalLinksUseCase,
      changeGroupInspectorUseCase,
      changeGroupScheduleUseCase,
      jwtService,
      tenantRepo,
    },
    marketplace: {
      getMarketplaceOffersUseCase,
      getMarketplaceOfferDetailUseCase,
      acceptOfferUseCase,
      jwtService,
      tenantRepo,
    },
    rentalTenantPortal: {
      getPortalDataUseCase,
      confirmAppointmentUseCase,
      updateContactUseCase,
      reportUnavailabilityUseCase,
      generatePortalTokenUseCase,
      listPortalActivitiesUseCase,
      getAvailableGroupsUseCase,
      joinGroupUseCase,
      submitSatisfactionSurveyUseCase,
      getAppointmentSurveyUseCase,
      presignPortalIssuePhotoUseCase,
      confirmPortalIssuePhotoUseCase,
      createPortalIssueUseCase,
      listPortalIssuesUseCase,
      tokenRepo: rentalTenantPortalTokenRepo,
      tokenService,
      jwtService,
      tenantRepo,
    },
    inspectorExecution: {
      getInspectorScheduleUseCase,
      getAppointmentDetailUseCase,
      startInspectionUseCase,
      finishInspectionUseCase,
      reopenExecutionUseCase,
      reportCantDoUseCase,
      reportLateNoticeUseCase,
      declareReportSyncPendingUseCase,
      clearReportSyncPendingUseCase,
      listInspectorReportSyncPendingUseCase,
      getMarketplaceOffersUseCase,
      getAvailablePeriodsUseCase,
      getInspectorEarningsSummaryUseCase,
      previewInvoiceUseCase,
      requestInvoiceUseCase,
      jwtService,
      tenantRepo,
    },
    executionDensity: {
      getExecutionDensityUseCase,
      jwtService,
      tenantRepo,
    },
    reportSync: {
      listReportSyncPendingUseCase,
      clearReportSyncPendingUseCase,
      jwtService,
      tenantRepo,
    },
    reliability: {
      metricsService: reliabilityMetricsService,
      indexReader: reliabilityIndexReader,
      computeSnapshotsUseCase: computeReliabilitySnapshotsUseCase,
      ensureTodaySnapshotUseCase,
      getRankingUseCase: getReliabilityRankingUseCase,
      getInspectorReliabilityUseCase,
      jwtService,
      tenantRepo,
    },
    inspectorProgram: {
      runDailyUseCase: runInspectorProgramDailyUseCase,
      closeGoalPeriodsUseCase,
      standingService: inspectorProgramStandingService,
      listRewardAwardsUseCase,
      getProgramPeriodSummaryUseCase,
      createGoalUseCase,
      updateGoalUseCase,
      listGoalsUseCase,
      getGoalUseCase,
      listProgramPeriodsUseCase,
      approveRewardAwardUseCase,
      voidRewardAwardUseCase,
      getInspectorProgramUseCase,
      regionGoalUsageChecker,
      goalRepository,
      goalScopeReader,
      rewardAwardRepository,
      goalPeriodClosureRepository,
      programInspectorReader,
      rewardAwardApprovalHook,
      jwtService,
      tenantRepo,
    },
    propertyFile: {
      presignPropertyFileUploadUseCase,
      confirmPropertyFileUploadUseCase,
      listPropertyFilesUseCase,
      getPropertyFileDownloadUrlUseCase,
      addPropertyFileVersionUseCase,
      deletePropertyFileUseCase,
      jwtService,
      tenantRepo,
    },
    propertyIssue: {
      createPropertyIssueUseCase,
      markPropertyIssueAsSeenUseCase,
      deletePropertyIssueUseCase,
      listPropertyIssuesUseCase,
      countUnseenPropertyIssuesUseCase,
      jwtService,
      tenantRepo,
    },
    inspectorDocument: {
      presignInspectorDocumentUseCase,
      confirmInspectorDocumentSubmissionUseCase,
      listMyInspectorDocumentSubmissionsUseCase,
      listInspectorDocumentReviewQueueUseCase,
      getInspectorDocumentSubmissionUseCase,
      approveInspectorDocumentSubmissionUseCase,
      rejectInspectorDocumentSubmissionUseCase,
      jwtService,
      tenantRepo,
    },
    liveDay: {
      getLiveDayUseCase,
      getLockedTimeUseCase,
      jwtService,
      tenantRepo,
    },
    platformSettings: {
      listPlatformSettingsUseCase,
      getPlatformSettingUseCase,
      updatePlatformSettingUseCase,
      jwtService,
      tenantRepo,
    },
    billing: {
      createFinancialEntriesOnDoneUseCase,
      getFinancialSummaryUseCase,
      listFinancialEntriesUseCase,
      getFinancialEntryUseCase,
      approveFinancialEntryUseCase,
      cancelFinancialEntryUseCase,
      createManualAdjustmentUseCase,
      createRefundUseCase,
      listInvoicesUseCase,
      getInvoiceUseCase,
      downloadInvoiceUseCase,
      markInvoicePaidUseCase,
      batchMarkInvoicesPaidUseCase,
      reverseInvoicePaymentUseCase,
      getReconciliationSummaryUseCase,
      getInvoiceSummaryUseCase,
      voidFinancialEntryUseCase,
      updateFinancialEntryUseCase,
      approveDraftInvoiceUseCase,
      rejectDraftInvoiceUseCase,
      exportAgencyFinancialUseCase,
      authorizationService,
      jwtService,
      tenantRepo,
    },
    report: {
      requestReportUseCase,
      getReportStatusUseCase,
      downloadReportUseCase,
      listReportsUseCase,
      jwtService,
      authorizationService,
      tenantRepo,
    },
    notification: {
      sendNotificationUseCase,
      retryNotificationUseCase,
      handleProviderWebhookUseCase,
      listNotificationsUseCase,
      getNotificationUseCase,
      upsertNotificationTemplateUseCase,
      deleteNotificationTemplateUseCase,
      renderTemplatePreviewUseCase,
      getTemplateDefaultUseCase,
      sendTestNotificationUseCase,
      listNotificationTemplatesUseCase,
      createNotificationUseCase,
      pollRetryableNotificationsUseCase,
      pollSmsDeliveryUseCase,
      dispatchRemindersUseCase,
      dispatchEscalationsUseCase,
      jwtService,
      tenantRepo,
      webhookSignatureValidator,
      getMobileMessageWebhookToken: async () =>
        (await integrationConfigResolver.getConfig('mobile_message'))?.config['webhookToken']
        ?? env.MOBILE_MESSAGE_WEBHOOK_TOKEN,
    },
    dashboard: {
      getDashboardStatsUseCase,
      getDashboardAnalyticsUseCase,
      getAnalyticsHeatmapUseCase,
      getInspectorWorkloadUseCase,
      jwtService,
      tenantRepo,
    },
    serviceRegion: {
      createServiceRegionUseCase,
      updateServiceRegionUseCase,
      getServiceRegionUseCase,
      listServiceRegionsUseCase,
      deactivateServiceRegionUseCase,
      reactivateServiceRegionUseCase,
      deleteServiceRegionUseCase,
      resolveRegionsUseCase,
      jwtService,
      tenantRepo,
      apiKeyRepo,
    },
    contact: {
      createContactUseCase,
      updateContactUseCase: updateContactRegistryUseCase,
      getContactUseCase,
      listContactsUseCase,
      jwtService,
      tenantRepo,
      apiKeyRepo,
    },
    appCredential: {
      createAppCredentialUseCase,
      updateAppCredentialUseCase,
      getAppCredentialUseCase,
      listAppCredentialsUseCase,
      jwtService,
      tenantRepo,
    },
    integration: {
      listIntegrationsUseCase: new ListIntegrationsUseCase(integrationSettingRepo, integrationConfigResolver),
      upsertIntegrationSettingUseCase: new UpsertIntegrationSettingUseCase(integrationSettingRepo, integrationConfigResolver, auditService),
      deleteIntegrationSettingUseCase: new DeleteIntegrationSettingUseCase(integrationSettingRepo, integrationConfigResolver, auditService),
      testIntegrationConnectionUseCase: new TestIntegrationConnectionUseCase(integrationConfigResolver, new HttpIntegrationConnectionTester()),
      integrationConfigResolver,
      createApiKeyUseCase: new CreateApiKeyUseCase(apiKeyRepo, auditService),
      listApiKeysUseCase: new ListApiKeysUseCase(apiKeyRepo),
      revokeApiKeyUseCase: new RevokeApiKeyUseCase(apiKeyRepo, auditService),
      jwtService,
      tenantRepo,
    },
    fy: (() => {
      // Composite auth: X-API-Key decides when present; otherwise JWT (whose
      // principals then fail the bot:fy scope gate — the Fy API is machine-only).
      const jwtAuthenticate = createAuthMiddleware(
        (token) => jwtService.verify(token),
        async (tenantId) => {
          const tenant = await tenantRepo.findById(tenantId);
          return tenant?.isActive() ?? false;
        },
      );
      return {
        apiKeyAuthenticate: createApiKeyAuthMiddleware(apiKeyRepo, jwtAuthenticate),
        findFyAppointmentsByPhoneUseCase: new FindFyAppointmentsByPhoneUseCase(fyRepo),
        getFyAppointmentUseCase: new GetFyAppointmentUseCase(
          appointmentRepo,
          rentalTenantPortalTokenRepo,
          portalTokenEncrypter ?? null,
          env.TENANT_PORTAL_BASE_URL,
          fyRepo,
        ),
        getFyAgencyUseCase: new GetFyAgencyUseCase(fyRepo),
        getFyAvailableDatesUseCase: new GetFyAvailableDatesUseCase(
          appointmentRepo,
          serviceGroupRepo,
          fyRepo,
        ),
        addFyAppointmentNoteUseCase: new AddFyAppointmentNoteUseCase(fyRepo, auditService),
        updateFyAppointmentContactUseCase: new UpdateFyAppointmentContactUseCase(appointmentRepo, contactRepo, auditService),
        resendFyNoticeUseCase: new ResendFyNoticeUseCase(generatePortalTokenUseCase, idempotencyService),
      };
    })(),
    cleanupSessionsWorker,
    keyExpiryCheckWorker,
    expireFilesWorker,
    propertyFileRetentionWorker,
    inspectorDocumentExpiryReminderWorker,
    processReportJobUseCase,
    geocodeWorker,
    geocodeRetryWorker,
    appointmentImportCommitWorker,
    sweepAbandonedAppointmentImportsWorker,
    generateInvoiceFileWorker,
    expireTokensWorker,
    notifyStuckInspectionsWorker,
    sendCompletionRemindersUseCase,
    publishDayPlansUseCase,
    auditRetentionWorker,
    rejectUnconfirmedWorker,
    cancelEmptyGroupsWorker,
    expireStaleOffersWorker,
    alertStuckReportSyncWorker,
  };
}
