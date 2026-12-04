import { describe, it, expect } from 'vitest';
import {
  ALLOWED_VARIABLES,
  EDITABLE_TEMPLATE_CODES,
  MANDATORY_TEMPLATE_CODES,
  NOTIFICATION_TARGETS,
  PLATFORM_ONLY_TEMPLATE_CODES,
  PLATFORM_TEMPLATE_CODE_LABELS,
  PROPERFY_LOGO_PATH,
  PROPERFY_LOGO_URL,
  SAMPLE_DATA,
  SYSTEM_TEMPLATE_CODES,
  TEMPLATE_CODE_LABELS,
  TEMPLATE_TARGETS,
  TEMPLATE_VARIABLES,
  buildProperfyLogoUrl,
  getDefaultClass,
  getProtectedClass,
  getTemplateCodeLabel,
  getTemplateTarget,
  isEditableTemplateCode,
  isPlatformScopedEditableCode,
  isProtectedTemplateCode,
  isSystemTemplate,
  matchTemplateCodesBySearch,
} from './notification-templates';
import { formatCivilDate, formatWallTimeRange } from '../utils/format-display-date';

describe('TEMPLATE_CODE_LABELS', () => {
  it('covers exactly the mandatory template codes', () => {
    expect(new Set(Object.keys(TEMPLATE_CODE_LABELS))).toEqual(new Set(MANDATORY_TEMPLATE_CODES));
  });

  it('maps every code to a non-empty label', () => {
    for (const code of MANDATORY_TEMPLATE_CODES) {
      expect(TEMPLATE_CODE_LABELS[code]).toBeTypeOf('string');
      expect(TEMPLATE_CODE_LABELS[code].trim().length).toBeGreaterThan(0);
    }
  });
});

describe('SAMPLE_DATA', () => {
  // The operator edits a template against this preview and ships it. If the
  // preview renders a shape the real send never produces, they are tuning the
  // wording around a lie — so these must come from the same formatters that
  // build the outgoing payload, not from hand-written literals.
  it('renders the temporal samples exactly as the real payload does', () => {
    expect(SAMPLE_DATA.scheduledDate).toBe(formatCivilDate('2026-04-15'));
    expect(SAMPLE_DATA.timeSlot).toBe(formatWallTimeRange('09:00', '12:00'));
  });

  it('shows a civil date and a 12-hour window, never the wire shapes', () => {
    expect(SAMPLE_DATA.scheduledDate).toBe('15/04/2026');
    expect(SAMPLE_DATA.timeSlot).toBe('9:00 am – 12:00 pm');
  });

  it('uses the real Properfy prod domain in its sample links', () => {
    for (const link of [SAMPLE_DATA.confirmationLink, SAMPLE_DATA.surveyLink, SAMPLE_DATA.downloadLink, SAMPLE_DATA.resetLink]) {
      expect(link).toContain('https://app.properfy.me/');
    }
  });
});

describe('buildProperfyLogoUrl', () => {
  it('defaults to the production logo URL', () => {
    expect(PROPERFY_LOGO_URL).toBe(`https://app.properfy.me${PROPERFY_LOGO_PATH}`);
    expect(buildProperfyLogoUrl()).toBe(PROPERFY_LOGO_URL);
    expect(buildProperfyLogoUrl('')).toBe(PROPERFY_LOGO_URL);
    expect(buildProperfyLogoUrl(null)).toBe(PROPERFY_LOGO_URL);
  });

  it('resolves the logo from the given environment web app base URL', () => {
    expect(buildProperfyLogoUrl('https://properfy.pedroalvs.com')).toBe(
      `https://properfy.pedroalvs.com${PROPERFY_LOGO_PATH}`,
    );
    expect(buildProperfyLogoUrl('https://properfy.autolabs.tech')).toBe(
      `https://properfy.autolabs.tech${PROPERFY_LOGO_PATH}`,
    );
    // Trailing slash on the base URL must not double up.
    expect(buildProperfyLogoUrl('https://app.properfy.me/')).toBe(PROPERFY_LOGO_URL);
  });
});

describe('PLATFORM_TEMPLATE_CODE_LABELS', () => {
  it('covers exactly the platform-only template codes', () => {
    expect(new Set(Object.keys(PLATFORM_TEMPLATE_CODE_LABELS))).toEqual(
      new Set(PLATFORM_ONLY_TEMPLATE_CODES),
    );
  });

  it('maps every code to a non-empty label', () => {
    for (const code of PLATFORM_ONLY_TEMPLATE_CODES) {
      expect(PLATFORM_TEMPLATE_CODE_LABELS[code].trim().length).toBeGreaterThan(0);
    }
  });

  it('shares no code with the mandatory catalog', () => {
    for (const code of PLATFORM_ONLY_TEMPLATE_CODES) {
      expect(MANDATORY_TEMPLATE_CODES).not.toContain(code);
    }
  });
});

describe('getTemplateCodeLabel', () => {
  it('resolves a mandatory code', () => {
    expect(getTemplateCodeLabel('INSPECTION_NOTICE')).toBe('Inspection Notice');
  });

  it('resolves a platform-only code', () => {
    expect(getTemplateCodeLabel('INSPECTOR_GROUP_ASSIGNED')).toBe('Inspector Group Assigned');
  });

  it('falls back to the raw code for an unknown template', () => {
    expect(getTemplateCodeLabel('SOME_CUSTOM_CODE')).toBe('SOME_CUSTOM_CODE');
  });

  it('does not resolve inherited Object members as labels', () => {
    // Bare indexing would hand back a function here, which React renders as a crash.
    expect(getTemplateCodeLabel('constructor')).toBe('constructor');
    expect(getTemplateCodeLabel('toString')).toBe('toString');
  });
});

describe('TEMPLATE_TARGETS', () => {
  it('covers exactly the mandatory and platform-only template codes', () => {
    expect(new Set(Object.keys(TEMPLATE_TARGETS))).toEqual(
      new Set([...MANDATORY_TEMPLATE_CODES, ...PLATFORM_ONLY_TEMPLATE_CODES]),
    );
  });

  it('maps every code to a declared target', () => {
    for (const target of Object.values(TEMPLATE_TARGETS)) {
      expect(NOTIFICATION_TARGETS).toContain(target);
    }
  });

  it('keeps an SMS variant on the same target as its email counterpart', () => {
    let comparedPairs = 0;
    for (const code of MANDATORY_TEMPLATE_CODES) {
      if (!code.endsWith('_SMS')) continue;
      const emailCode = code.slice(0, -'_SMS'.length) as keyof typeof TEMPLATE_TARGETS;
      // An SMS-only template with no email sibling has nothing to compare against, so it is
      // skipped rather than failed — but count the real comparisons so this cannot quietly
      // become a no-op assertion if the catalog is restructured.
      if (!Object.prototype.hasOwnProperty.call(TEMPLATE_TARGETS, emailCode)) continue;
      expect(TEMPLATE_TARGETS[code]).toBe(TEMPLATE_TARGETS[emailCode]);
      comparedPairs += 1;
    }
    // 4 pairs today: inspection notice and the three reminders. (TENANT_SMS_ALERT is not
    // an `_SMS` variant.) The confirmed / rescheduled / cancelled / unavailability-reported
    // SMS twins were retired: they only ever restated an email the occupant was already
    // getting for an action they had just taken themselves.
    expect(comparedPairs).toBeGreaterThanOrEqual(4);
  });

  it('leaves no SMS twin on the occupant-action templates', () => {
    // These four are email-only by decision, not by omission. Reinstating a code here
    // without reinstating its dispatch leg would ship a template nothing ever sends.
    for (const retired of [
      'INSPECTION_CONFIRMED_SMS',
      'INSPECTION_RESCHEDULED_SMS',
      'INSPECTION_CANCELLED_SMS',
      'INSPECTION_UNAVAILABILITY_REPORTED_SMS',
    ]) {
      expect(MANDATORY_TEMPLATE_CODES).not.toContain(retired);
      expect(TEMPLATE_TARGETS).not.toHaveProperty(retired);
    }
  });

  it('routes each dispatch family to the recipient its call site actually uses', () => {
    // Traced to the dispatch sites; see the map's doc comment for file references.
    expect(TEMPLATE_TARGETS.INSPECTION_NOTICE).toBe('RENTAL_TENANT');
    expect(TEMPLATE_TARGETS.REMINDER_7_DAYS).toBe('RENTAL_TENANT');
    expect(TEMPLATE_TARGETS.TENANT_PORTAL_LINK).toBe('RENTAL_TENANT');
    expect(TEMPLATE_TARGETS.PROPERTY_MANAGER_ESCALATION).toBe('PROPERTY_MANAGER');
    expect(TEMPLATE_TARGETS.INSPECTOR_GROUP_ASSIGNED).toBe('INSPECTOR');
    expect(TEMPLATE_TARGETS.REPORT_READY).toBe('USER_ACCOUNT');
    expect(TEMPLATE_TARGETS.PASSWORD_RESET).toBe('USER_ACCOUNT');
    expect(TEMPLATE_TARGETS.INSPECTION_STUCK_ALERT).toBe('PLATFORM_OPS');
  });

  it('sends the stale-offer cleanup digest to the operational team (C8 #22/#25)', () => {
    expect(TEMPLATE_TARGETS.OFFERS_EXPIRED_ALERT).toBe('PLATFORM_OPS');
  });

  it('sends the report-awaiting-sync QA alert to the operational team (#8)', () => {
    expect(TEMPLATE_TARGETS.REPORT_SYNC_STUCK_ALERT).toBe('PLATFORM_OPS');
  });

  it('sends TENANT_SMS_ALERT to the rental tenant, not to an internal inbox', () => {
    expect(TEMPLATE_TARGETS.TENANT_SMS_ALERT).toBe('RENTAL_TENANT');
  });

  it('sends the rejection notice to the agency, not to the rental tenant', () => {
    // A rejection is the agency's cue to reschedule, so it goes to the branch
    // contact. The rental tenant who declined already gets their own
    // acknowledgement via INSPECTION_UNAVAILABILITY_REPORTED.
    expect(TEMPLATE_TARGETS.INSPECTION_REJECTED_AGENCY).toBe('PROPERTY_MANAGER');
    expect(TEMPLATE_TARGETS.INSPECTION_REJECTED_AGENCY).toBe(
      TEMPLATE_TARGETS.INSPECTION_CANCELLED_AGENCY,
    );
  });
});

describe('SYSTEM_TEMPLATE_CODES', () => {
  it('contains exactly the templates sent with the system email identity', () => {
    expect(new Set(SYSTEM_TEMPLATE_CODES)).toEqual(
      new Set([
        'PASSWORD_RESET',
        'REPORT_READY',
        'REPORT_FAILED',
        'REGION_DEACTIVATED',
        'INSPECTION_STUCK_ALERT',
        'INSPECTOR_UNABLE_ALERT',
        'OFFERS_EXPIRED_ALERT',
        'REPORT_SYNC_STUCK_ALERT',
      ]),
    );
  });

  it('every code except REGION_DEACTIVATED belongs to a catalog', () => {
    // REGION_DEACTIVATED is dispatched with a literal code and lives in neither
    // catalog; the rest must stay aligned with the registries so a rename there
    // cannot silently detach a template from the system identity.
    const catalogued = new Set<string>([
      ...MANDATORY_TEMPLATE_CODES,
      ...PLATFORM_ONLY_TEMPLATE_CODES,
    ]);
    for (const code of SYSTEM_TEMPLATE_CODES) {
      if (code === 'REGION_DEACTIVATED') continue;
      expect(catalogued).toContain(code);
    }
  });
});

describe('isSystemTemplate', () => {
  it('classifies system templates as system', () => {
    expect(isSystemTemplate('PASSWORD_RESET')).toBe(true);
    expect(isSystemTemplate('REPORT_READY')).toBe(true);
    expect(isSystemTemplate('REPORT_FAILED')).toBe(true);
    expect(isSystemTemplate('REGION_DEACTIVATED')).toBe(true);
    expect(isSystemTemplate('INSPECTION_STUCK_ALERT')).toBe(true);
  });

  it('classifies inspection-facing templates as non-system', () => {
    expect(isSystemTemplate('INSPECTION_NOTICE')).toBe(false);
    expect(isSystemTemplate('INSPECTION_CONFIRMED')).toBe(false);
    expect(isSystemTemplate('TENANT_PORTAL_LINK')).toBe(false);
    expect(isSystemTemplate('INSPECTOR_GROUP_ASSIGNED')).toBe(false);
  });

  it('treats unknown/custom codes as non-system', () => {
    expect(isSystemTemplate('SOME_CUSTOM_CODE')).toBe(false);
    expect(isSystemTemplate('')).toBe(false);
  });

  it('does not resolve inherited Object members as system codes', () => {
    expect(isSystemTemplate('constructor')).toBe(false);
    expect(isSystemTemplate('toString')).toBe(false);
  });
});

describe('getTemplateTarget', () => {
  it('resolves a known code', () => {
    expect(getTemplateTarget('PROPERTY_MANAGER_ESCALATION')).toBe('PROPERTY_MANAGER');
  });

  it('returns undefined for a code outside both catalogs', () => {
    expect(getTemplateTarget('SOME_CUSTOM_CODE')).toBeUndefined();
  });
});

describe('TENANT_NOTICE_FORWARDED_AGENCY template', () => {
  it('is platform-only, not tenant-customizable', () => {
    expect(PLATFORM_ONLY_TEMPLATE_CODES).toContain('TENANT_NOTICE_FORWARDED_AGENCY');
    expect(MANDATORY_TEMPLATE_CODES).not.toContain('TENANT_NOTICE_FORWARDED_AGENCY');
  });

  it('targets the agency, which is what stops the forward from re-entering the gate', () => {
    // This is load-bearing, not cosmetic. SendNotificationUseCase suppresses a
    // notification when its target is RENTAL_TENANT and the agency has occupant
    // notifications turned off, then forwards it using THIS code. If the forward
    // were itself RENTAL_TENANT-targeted it would be suppressed and re-forwarded,
    // looping until the queue gave up.
    expect(TEMPLATE_TARGETS.TENANT_NOTICE_FORWARDED_AGENCY).toBe('PROPERTY_MANAGER');
    expect(getTemplateTarget('TENANT_NOTICE_FORWARDED_AGENCY')).not.toBe('RENTAL_TENANT');
  });

  it('is TRANSACTIONAL, so a branch opt-out cannot silence both the occupant and the agency', () => {
    expect(getDefaultClass('TENANT_NOTICE_FORWARDED_AGENCY')).toBe('TRANSACTIONAL');
  });

  it('has a TEMPLATE_VARIABLES entry driving only the editor, never the send', () => {
    // Now editable, so it carries a spec — but its payload is still assembled by hand in
    // SendNotificationUseCase, not by BuildNotificationPayloadService, so this entry drives
    // only the editor toolbar / test-send preview and cannot change what is sent. It carries
    // the suppressed-notice context keys, which live in ALLOWED_VARIABLES.
    expect(TEMPLATE_VARIABLES.TENANT_NOTICE_FORWARDED_AGENCY.required).toEqual([]);
    for (const v of ['suppressedTemplateLabel', 'suppressedChannel']) {
      expect(TEMPLATE_VARIABLES.TENANT_NOTICE_FORWARDED_AGENCY.optional).toContain(v);
      expect(ALLOWED_VARIABLES).toContain(v);
    }
  });
});

describe('agencyLogoUrl variable', () => {
  it('is an allowed variable whose sample is empty — no Properfy fallback', () => {
    expect(ALLOWED_VARIABLES).toContain('agencyLogoUrl');
    // Deliberately empty: a preview/test-send with no resolved agency logo must
    // render nothing (parity with the real send), never substitute the Properfy
    // platform logo into the agency-logo slot.
    expect(SAMPLE_DATA.agencyLogoUrl).toBe('');
  });

  it('is offered exactly where properfyLogoUrl is, for tenant-branded templates', () => {
    // Both logos are injected by the same payload builders for tenant/appointment
    // emails, so a code that can render one can render the other. Properfy-branded
    // emails use the system email layout (Properfy logo only, no agency branding):
    // the system-identity codes (password reset, reports, ops alerts) AND the
    // inspector-group mails, which are inspector-facing operational mail on that same
    // layout. They carry properfyLogoUrl without agencyLogoUrl.
    const isProperfyBranded = (code: string) =>
      isSystemTemplate(code) || code.startsWith('INSPECTOR_GROUP');
    let comparedCodes = 0;
    for (const [code, spec] of Object.entries(TEMPLATE_VARIABLES)) {
      const declared = [...spec.required, ...spec.optional];
      if (isProperfyBranded(code)) {
        expect({ code, agency: declared.includes('agencyLogoUrl') }).toEqual({ code, agency: false });
        continue;
      }
      expect({ code, has: declared.includes('agencyLogoUrl') }).toEqual({
        code,
        has: declared.includes('properfyLogoUrl'),
      });
      if (declared.includes('properfyLogoUrl')) comparedCodes += 1;
    }
    expect(comparedCodes).toBeGreaterThanOrEqual(13);
  });

  it('stays optional everywhere — a tenant without a logo must not lose the send', () => {
    for (const spec of Object.values(TEMPLATE_VARIABLES)) {
      expect(spec.required).not.toContain('agencyLogoUrl');
    }
  });
});

describe('PASSWORD_RESET template', () => {
  it('is platform-only, not tenant-customizable', () => {
    expect(PLATFORM_ONLY_TEMPLATE_CODES).toContain('PASSWORD_RESET');
    expect(MANDATORY_TEMPLATE_CODES).not.toContain('PASSWORD_RESET');
  });

  it('declares userName and resetLink as required variables', () => {
    expect(TEMPLATE_VARIABLES.PASSWORD_RESET.required).toEqual(['userName', 'resetLink']);
    // properfyLogoUrl comes from the system email layout, so the shipped body can be
    // saved unchanged; no agency branding on a system email.
    expect(TEMPLATE_VARIABLES.PASSWORD_RESET.optional).toEqual(['properfyLogoUrl']);
  });

  it('allows the resetLink variable', () => {
    expect(ALLOWED_VARIABLES).toContain('resetLink');
  });
});

describe('EDITABLE_TEMPLATE_CODES', () => {
  it('is the union of the mandatory and platform-only catalogs', () => {
    expect(new Set(EDITABLE_TEMPLATE_CODES)).toEqual(
      new Set([...MANDATORY_TEMPLATE_CODES, ...PLATFORM_ONLY_TEMPLATE_CODES]),
    );
  });

  it('excludes REGION_DEACTIVATED, which is never seeded as a row', () => {
    expect(EDITABLE_TEMPLATE_CODES as readonly string[]).not.toContain('REGION_DEACTIVATED');
  });

  it('has a TEMPLATE_VARIABLES spec for every editable code', () => {
    // The type already enforces this; the runtime assertion guards against a
    // code being added to the array but forgotten in the registry.
    for (const code of EDITABLE_TEMPLATE_CODES) {
      expect(TEMPLATE_VARIABLES[code]).toBeDefined();
    }
  });
});

describe('isEditableTemplateCode', () => {
  it('accepts mandatory and platform-only codes', () => {
    expect(isEditableTemplateCode('INSPECTION_NOTICE')).toBe(true);
    expect(isEditableTemplateCode('PASSWORD_RESET')).toBe(true);
    expect(isEditableTemplateCode('INSPECTOR_GROUP_ASSIGNED')).toBe(true);
    expect(isEditableTemplateCode('INSPECTION_STUCK_ALERT')).toBe(true);
  });

  it('rejects unknown and non-seeded codes', () => {
    expect(isEditableTemplateCode('REGION_DEACTIVATED')).toBe(false);
    expect(isEditableTemplateCode('SOME_CUSTOM_CODE')).toBe(false);
    expect(isEditableTemplateCode('constructor')).toBe(false);
  });
});

describe('isPlatformScopedEditableCode', () => {
  it('is true only for platform-only codes (no per-agency override)', () => {
    for (const code of PLATFORM_ONLY_TEMPLATE_CODES) {
      expect(isPlatformScopedEditableCode(code)).toBe(true);
    }
    expect(isPlatformScopedEditableCode('INSPECTION_NOTICE')).toBe(false);
    expect(isPlatformScopedEditableCode('constructor')).toBe(false);
  });

  it('protects the seeded-TRANSACTIONAL system/inspector codes now that they are editable', () => {
    // These must stay consent-bypassed. Without protection, an upsert omitting
    // notificationClass would resolve to OPERATIONAL and make e.g. a password reset
    // consent-suppressible.
    for (const code of [
      'PASSWORD_RESET',
      'INSPECTION_STUCK_ALERT',
      'INSPECTOR_UNABLE_ALERT',
      'INSPECTOR_GROUP_ASSIGNED',
      'INSPECTOR_GROUP_UNASSIGNED',
      'INSPECTOR_GROUP_RESCHEDULED',
      'INSPECTOR_GROUP_JOBS_ADDED',
    ] as const) {
      expect(getDefaultClass(code)).toBe('TRANSACTIONAL');
    }
  });

  it('keeps the hand-built platform codes free of required variables', () => {
    // These codes build their payloads by hand at the dispatch site and never pass
    // through BuildNotificationPayloadService (they carry no appointment context to build
    // from). Pinning required=[] guarantees that even if one were ever routed through the
    // builder, it could not throw MissingRequiredVariableError and lose the send — the
    // more dangerous half of the risk the old "no entry" guard used to cover.
    // (PASSWORD_RESET is excluded: it deliberately keeps userName/resetLink required for
    // editor safety, and is likewise never built by the appointment builder.)
    for (const code of [
      'INSPECTION_STUCK_ALERT',
      'INSPECTOR_UNABLE_ALERT',
      'INSPECTOR_GROUP_ASSIGNED',
      'INSPECTOR_GROUP_UNASSIGNED',
      'INSPECTOR_GROUP_RESCHEDULED',
      'INSPECTOR_GROUP_JOBS_ADDED',
      'TENANT_NOTICE_FORWARDED_AGENCY',
    ] as const) {
      expect(TEMPLATE_VARIABLES[code].required).toEqual([]);
    }
  });
});

describe('matchTemplateCodesBySearch', () => {
  it('matches on the raw code', () => {
    expect(matchTemplateCodesBySearch('INSPECTION_NOTICE')).toContain('INSPECTION_NOTICE');
  });

  it('matches on the humanized label, case-insensitively', () => {
    // Typing the friendly name must still reach the code.
    expect(matchTemplateCodesBySearch('inspection notice')).toContain('INSPECTION_NOTICE');
    expect(matchTemplateCodesBySearch('password')).toContain('PASSWORD_RESET');
  });

  it('returns an empty array for a blank term', () => {
    expect(matchTemplateCodesBySearch('')).toEqual([]);
    expect(matchTemplateCodesBySearch('   ')).toEqual([]);
  });

  it('returns an empty array when nothing matches', () => {
    expect(matchTemplateCodesBySearch('zzz-no-such-template')).toEqual([]);
  });
});

describe('rescheduleLink on tenant-facing inspection templates', () => {
  // rescheduleLink === confirmationLink in BuildNotificationPayloadService (same
  // portal URL), so the builder always populates it. Every tenant-facing
  // inspection_* code should offer the placeholder in the editor; the internal
  // ops alert (INSPECTION_STUCK_ALERT) is excluded.
  const RESCHEDULE_INSPECTION_CODES = [
    'INSPECTION_NOTICE',
    'INSPECTION_NOTICE_SMS',
    'INSPECTION_CONFIRMED',
    'INSPECTION_RESCHEDULED',
    'INSPECTION_CANCELLED',
    'INSPECTION_CANCELLED_AGENCY',
    'INSPECTION_REJECTED_AGENCY',
    'INSPECTION_UNAVAILABILITY_REPORTED',
    'INSPECTION_SATISFACTION_SURVEY',
  ] as const;

  it.each(RESCHEDULE_INSPECTION_CODES)('offers rescheduleLink as optional on %s', (code) => {
    const spec = TEMPLATE_VARIABLES[code];
    expect(spec.optional).toContain('rescheduleLink');
    // Never required: BuildNotificationPayloadService throws on a missing required
    // key, and it must never lose a send over a reschedule link.
    expect(spec.required).not.toContain('rescheduleLink');
  });

  it('does not offer rescheduleLink on the internal stuck-alert', () => {
    const spec = TEMPLATE_VARIABLES.INSPECTION_STUCK_ALERT;
    expect([...spec.required, ...spec.optional]).not.toContain('rescheduleLink');
  });

  it('offers rescheduleLink on at least every listed inspection code (loop cannot no-op)', () => {
    const carrying = Object.values(TEMPLATE_VARIABLES).filter((spec) =>
      spec.optional.includes('rescheduleLink'),
    );
    expect(carrying.length).toBeGreaterThanOrEqual(RESCHEDULE_INSPECTION_CODES.length);
  });
});

describe('SMS template variable normalization', () => {
  const SMS_CORE = [
    'inspectorName',
    'branchName',
    'agencyName',
    'agencyPhone',
    'serviceTypeName',
  ] as const;

  it.each(['REMINDER_7_DAYS_SMS', 'REMINDER_5_DAYS_SMS', 'REMINDER_3_DAYS_SMS'] as const)(
    'gives %s the appointment-agency core plus confirmationLink',
    (code) => {
      const declared = new Set([...TEMPLATE_VARIABLES[code].optional]);
      for (const v of [...SMS_CORE, 'confirmationLink']) expect(declared).toContain(v);
    },
  );

  it('gives the three REMINDER_*_SMS codes identical variable sets', () => {
    const set = (code: 'REMINDER_7_DAYS_SMS' | 'REMINDER_5_DAYS_SMS' | 'REMINDER_3_DAYS_SMS') =>
      new Set([...TEMPLATE_VARIABLES[code].required, ...TEMPLATE_VARIABLES[code].optional]);
    expect(set('REMINDER_5_DAYS_SMS')).toEqual(set('REMINDER_7_DAYS_SMS'));
    expect(set('REMINDER_3_DAYS_SMS')).toEqual(set('REMINDER_7_DAYS_SMS'));
  });

  it('gives INSPECTION_NOTICE_SMS the appointment-agency core', () => {
    const declared = new Set([...TEMPLATE_VARIABLES.INSPECTION_NOTICE_SMS.optional]);
    for (const v of SMS_CORE) expect(declared).toContain(v);
  });

  it('gives TENANT_SMS_ALERT the appointment-agency core plus timeSlot', () => {
    const declared = new Set([...TEMPLATE_VARIABLES.TENANT_SMS_ALERT.optional]);
    for (const v of [...SMS_CORE, 'timeSlot']) expect(declared).toContain(v);
  });

  it('never offers logo URLs on any SMS template (no images in SMS)', () => {
    for (const code of Object.keys(TEMPLATE_VARIABLES)) {
      if (!code.endsWith('_SMS') && code !== 'TENANT_SMS_ALERT') continue;
      const declared = [
        ...TEMPLATE_VARIABLES[code as keyof typeof TEMPLATE_VARIABLES].required,
        ...TEMPLATE_VARIABLES[code as keyof typeof TEMPLATE_VARIABLES].optional,
      ];
      expect(declared).not.toContain('properfyLogoUrl');
      expect(declared).not.toContain('agencyLogoUrl');
    }
  });
});

describe('TEMPLATE_VARIABLES integrity', () => {
  it('declares only variables present in ALLOWED_VARIABLES and SAMPLE_DATA', () => {
    const allowed = new Set<string>(ALLOWED_VARIABLES);
    for (const [code, spec] of Object.entries(TEMPLATE_VARIABLES)) {
      for (const v of [...spec.required, ...spec.optional]) {
        expect({ code, v, allowed: allowed.has(v) }).toEqual({ code, v, allowed: true });
        expect({ code, v, sample: v in SAMPLE_DATA }).toEqual({ code, v, sample: true });
      }
    }
  });
});

describe('INSPECTOR_NOTICE_SMS registration (F02-1)', () => {
  it('is a platform-only code, not a mandatory tenant-facing one', () => {
    expect(PLATFORM_ONLY_TEMPLATE_CODES as readonly string[]).toContain('INSPECTOR_NOTICE_SMS');
    expect(MANDATORY_TEMPLATE_CODES as readonly string[]).not.toContain('INSPECTOR_NOTICE_SMS');
  });

  it('targets the inspector', () => {
    expect(getTemplateTarget('INSPECTOR_NOTICE_SMS')).toBe('INSPECTOR');
  });

  it('is protected TRANSACTIONAL (consent + budget bypass)', () => {
    expect(getProtectedClass('INSPECTOR_NOTICE_SMS')).toBe('TRANSACTIONAL');
  });

  it('has the expected label', () => {
    expect(getTemplateCodeLabel('INSPECTOR_NOTICE_SMS')).toBe('Inspector Notice (SMS)');
  });

  it('requires only the message variable', () => {
    expect(TEMPLATE_VARIABLES.INSPECTOR_NOTICE_SMS).toEqual({ required: ['message'], optional: [] });
  });

  it('exposes a non-empty message sample', () => {
    expect(ALLOWED_VARIABLES as readonly string[]).toContain('message');
    expect(SAMPLE_DATA.message.length).toBeGreaterThan(0);
  });

  it('is not an email system-identity template', () => {
    expect(isSystemTemplate('INSPECTOR_NOTICE_SMS')).toBe(false);
  });
});

const TENANT_ETA_CODES = ['TENANT_ETA_MORNING', 'TENANT_ETA_ON_THE_WAY', 'TENANT_ETA_DELAY'] as const;

describe('tenant arrival-time templates (F06)', () => {
  it('registers the three codes in the mandatory (customizable) catalog, not platform-only', () => {
    for (const code of TENANT_ETA_CODES) {
      expect(MANDATORY_TEMPLATE_CODES as readonly string[]).toContain(code);
      expect(PLATFORM_ONLY_TEMPLATE_CODES as readonly string[]).not.toContain(code);
    }
  });

  it('never suffixes a code with _SMS (one code, two channel rows like TENANT_PORTAL_LINK)', () => {
    for (const code of TENANT_ETA_CODES) expect(code.endsWith('_SMS')).toBe(false);
  });

  it('labels each code', () => {
    expect(TEMPLATE_CODE_LABELS.TENANT_ETA_MORNING).toBe('Arrival Estimate – Morning');
    expect(TEMPLATE_CODE_LABELS.TENANT_ETA_ON_THE_WAY).toBe('Inspector On The Way');
    expect(getTemplateCodeLabel('TENANT_ETA_DELAY')).toBe('Inspector Running Late');
  });

  it('targets the rental tenant, defaults to OPERATIONAL and is never protected', () => {
    for (const code of TENANT_ETA_CODES) {
      expect(getTemplateTarget(code)).toBe('RENTAL_TENANT');
      expect(getDefaultClass(code)).toBe('OPERATIONAL');
      expect(isProtectedTemplateCode(code)).toBe(false);
    }
  });

  it('requires etaFrom/etaTo and offers the shared tenant optionals', () => {
    for (const code of TENANT_ETA_CODES) {
      const spec = TEMPLATE_VARIABLES[code];
      expect(spec.required).toEqual(['etaFrom', 'etaTo']);
      expect(spec.optional).toEqual([
        'rentalTenantName',
        'propertyAddress',
        'scheduledDate',
        'appointmentCode',
        'inspectorName',
        'branchName',
        'agencyName',
        'agencyPhone',
        'serviceTypeName',
        'properfyLogoUrl',
        'agencyLogoUrl',
      ]);
    }
  });

  it('exposes etaFrom/etaTo with formatter-derived sample data', () => {
    expect(ALLOWED_VARIABLES as readonly string[]).toContain('etaFrom');
    expect(ALLOWED_VARIABLES as readonly string[]).toContain('etaTo');
    expect(SAMPLE_DATA.etaFrom).toBe('10:15 am');
    expect(SAMPLE_DATA.etaTo).toBe('11:15 am');
  });

  it('is findable by search', () => {
    expect(matchTemplateCodesBySearch('running late')).toContain('TENANT_ETA_DELAY');
  });
});
