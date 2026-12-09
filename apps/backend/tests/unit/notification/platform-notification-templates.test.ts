import { describe, it, expect } from 'vitest';
import {
  TEMPLATE_VARIABLES,
  SAMPLE_DATA,
  PROPERFY_LOGO_URL,
  getProtectedClass,
  getDefaultClass,
  getTemplateCodeLabel,
  getTemplateTarget,
  measureSmsTemplate,
} from '@properfy/shared';
import {
  PLATFORM_TEMPLATES,
  resolvePlatformTemplateClass,
} from '../../../src/modules/notification/domain/platform-notification-templates';
import { STUCK_ALERT_PAYLOAD_KEYS } from '../../../src/modules/inspector-execution/infrastructure/workers/notify-stuck.worker';
import { INSPECTOR_UNABLE_ALERT_PAYLOAD_KEYS } from '../../../src/modules/inspector-execution/application/services/notify-inspector-unable.service';
import { OFFERS_EXPIRED_ALERT_PAYLOAD_KEYS } from '../../../src/modules/service-group/application/services/notify-offers-expired.service';
import { SanitizeHtmlService } from '../../../src/modules/notification/infrastructure/sanitize-html.service';
import { TemplateRendererService } from '../../../src/modules/notification/domain/template-renderer.service';

function extractVariables(content: string): string[] {
  return (content.match(/\{\{(\w+)\}\}/g) ?? []).map((v) => v.replace(/\{\{|\}\}/g, ''));
}

describe('PLATFORM_TEMPLATES seed data', () => {
  it('includes an EMAIL template for INSPECTION_STUCK_ALERT', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'INSPECTION_STUCK_ALERT' && t.channel === 'EMAIL',
    );

    expect(entry).toBeDefined();
    expect(entry!.subject).toBeTruthy();
    expect(entry!.body).toBeTruthy();
  });

  it('INSPECTION_STUCK_ALERT only uses variables the notify-stuck worker provides', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'INSPECTION_STUCK_ALERT' && t.channel === 'EMAIL',
    )!;

    const used = extractVariables(`${entry.subject ?? ''} ${entry.body}`);
    expect(used.length).toBeGreaterThan(0);
    for (const variable of used) {
      expect(STUCK_ALERT_PAYLOAD_KEYS).toContain(variable);
    }
  });

  it('INSPECTION_STUCK_ALERT is TRANSACTIONAL so an internal ops alert can never be consent-blocked', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'INSPECTION_STUCK_ALERT' && t.channel === 'EMAIL',
    )!;

    expect(entry.notificationClass).toBe('TRANSACTIONAL');
  });

  it('includes an EMAIL template for INSPECTOR_UNABLE_ALERT', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'INSPECTOR_UNABLE_ALERT' && t.channel === 'EMAIL',
    );

    expect(entry).toBeDefined();
    expect(entry!.subject).toBeTruthy();
    expect(entry!.body).toBeTruthy();
  });

  it('INSPECTOR_UNABLE_ALERT only uses variables the alert service provides', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'INSPECTOR_UNABLE_ALERT' && t.channel === 'EMAIL',
    )!;

    const used = extractVariables(`${entry.subject ?? ''} ${entry.body}`);
    expect(used.length).toBeGreaterThan(0);
    for (const variable of used) {
      expect(INSPECTOR_UNABLE_ALERT_PAYLOAD_KEYS).toContain(variable);
    }
  });

  it('INSPECTOR_UNABLE_ALERT is TRANSACTIONAL so the ops alert can never be consent-blocked', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'INSPECTOR_UNABLE_ALERT' && t.channel === 'EMAIL',
    )!;

    expect(entry.notificationClass).toBe('TRANSACTIONAL');
  });

  it('includes an EMAIL template for OFFERS_EXPIRED_ALERT', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'OFFERS_EXPIRED_ALERT' && t.channel === 'EMAIL',
    );

    expect(entry).toBeDefined();
    expect(entry!.subject).toBeTruthy();
    expect(entry!.body).toBeTruthy();
  });

  it('OFFERS_EXPIRED_ALERT only uses variables the cleanup alert service provides', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'OFFERS_EXPIRED_ALERT' && t.channel === 'EMAIL',
    )!;

    const used = extractVariables(`${entry.subject ?? ''} ${entry.body}`);
    expect(used.length).toBeGreaterThan(0);
    for (const variable of used) {
      expect(OFFERS_EXPIRED_ALERT_PAYLOAD_KEYS).toContain(variable);
    }
  });

  it('OFFERS_EXPIRED_ALERT is TRANSACTIONAL so the ops cleanup digest can never be consent-blocked', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'OFFERS_EXPIRED_ALERT' && t.channel === 'EMAIL',
    )!;

    expect(entry.notificationClass).toBe('TRANSACTIONAL');
  });

  it('includes an EMAIL template for PASSWORD_RESET', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'PASSWORD_RESET' && t.channel === 'EMAIL',
    );

    expect(entry).toBeDefined();
    expect(entry!.subject).toBeTruthy();
    expect(entry!.body).toBeTruthy();
  });

  it('PASSWORD_RESET only uses variables provided by the request-password-reset use case', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'PASSWORD_RESET' && t.channel === 'EMAIL',
    )!;

    const used = extractVariables(`${entry.subject ?? ''} ${entry.body}`);
    expect(used).toContain('resetLink');
    for (const variable of used) {
      expect(['userName', 'resetLink']).toContain(variable);
    }
  });

  it('PASSWORD_RESET is TRANSACTIONAL so a security email can never be consent-blocked', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'PASSWORD_RESET' && t.channel === 'EMAIL',
    )!;

    expect(entry.notificationClass).toBe('TRANSACTIONAL');
  });
});

describe('seeded notification class follows the shared catalogue', () => {
  // The bug this guards: the seeder used to write notification_class only when an
  // entry declared it, so every other row landed on the OPERATIONAL schema default
  // — including codes the catalogue marks protected/TRANSACTIONAL. Because
  // upsert-notification-template always applied getProtectedClass, a row's class
  // depended on which write path touched it last.
  it('never resolves a protected code to a class the catalogue contradicts', () => {
    for (const t of PLATFORM_TEMPLATES) {
      const protectedClass = getProtectedClass(t.code);
      if (!protectedClass) continue;
      expect(resolvePlatformTemplateClass(t), `${t.code} (${t.channel})`).toBe(protectedClass);
    }
  });

  it('resolves a real class for every seeded template', () => {
    // toBeTruthy() would be vacuous here: the resolver ends in ?? 'OPERATIONAL',
    // so it can never return a falsy value. Assert membership instead.
    for (const t of PLATFORM_TEMPLATES) {
      expect(
        ['TRANSACTIONAL', 'OPERATIONAL', 'MARKETING'],
        `${t.code} (${t.channel})`,
      ).toContain(resolvePlatformTemplateClass(t));
    }
  });

  // These five are must-deliver system/inspector emails. They used to be TRANSACTIONAL
  // only because their seed entry declared it — safe while they were NOT editable. Now
  // that they are editable through the templates UI, the seed entry alone is not enough
  // (an upsert can rewrite the DB row's class), so they are pinned in
  // PROTECTED_TEMPLATE_CLASSIFICATIONS: getProtectedClass returns TRANSACTIONAL, which
  // both forces the seed default and makes upsert reject any reclassification. The
  // explicit seed entry now agrees with the catalogue rather than being the sole pin.
  it.each([
    'INSPECTION_STUCK_ALERT',
    'INSPECTOR_UNABLE_ALERT',
    'PASSWORD_RESET',
    'INSPECTOR_GROUP_ASSIGNED',
    'INSPECTOR_GROUP_UNASSIGNED',
    'INSPECTOR_GROUP_RESCHEDULED',
    'INSPECTOR_GROUP_JOBS_ADDED',
    'OFFERS_EXPIRED_ALERT',
  ])('%s is pinned TRANSACTIONAL by the shared catalogue and the seed agrees', (code) => {
    const entry = PLATFORM_TEMPLATES.find((t) => t.code === code);
    expect(entry, `${code} missing from PLATFORM_TEMPLATES`).toBeDefined();
    expect(getProtectedClass(code)).toBe('TRANSACTIONAL');
    expect(getDefaultClass(code)).toBe('TRANSACTIONAL');
    expect(resolvePlatformTemplateClass(entry!)).toBe('TRANSACTIONAL');
  });

  // Retired: each restated an email the occupant was already getting for an action
  // they had just taken themselves. The seeder is upsert-only, so re-adding an entry
  // here would recreate the row that migration 20260804120000 deletes — and it would
  // come back unlabelled and untargeted, since the shared catalogue no longer knows
  // the code. The email twins stay and are covered by the protected-class test above.
  it.each([
    'INSPECTION_CONFIRMED_SMS',
    'INSPECTION_RESCHEDULED_SMS',
    'INSPECTION_CANCELLED_SMS',
    'INSPECTION_UNAVAILABILITY_REPORTED_SMS',
  ])('%s is no longer seeded', (code) => {
    expect(PLATFORM_TEMPLATES.find((t) => t.code === code)).toBeUndefined();
  });

  it.each([
    'INSPECTION_CONFIRMED',
    'INSPECTION_RESCHEDULED',
    'INSPECTION_CANCELLED',
    'INSPECTION_UNAVAILABILITY_REPORTED',
  ])('%s survives as an EMAIL template', (code) => {
    const entry = PLATFORM_TEMPLATES.find((t) => t.code === code)!;
    expect(entry, `${code} missing from PLATFORM_TEMPLATES`).toBeDefined();
    expect(entry.channel).toBe('EMAIL');
    expect(resolvePlatformTemplateClass(entry)).toBe('TRANSACTIONAL');
  });

  it('leaves a non-protected template on its catalogue default rather than forcing TRANSACTIONAL', () => {
    const notice = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'INSPECTION_NOTICE' && t.channel === 'EMAIL',
    )!;
    expect(getProtectedClass('INSPECTION_NOTICE')).toBeUndefined();
    expect(resolvePlatformTemplateClass(notice)).toBe('OPERATIONAL');
  });
});

// ── Appointment email layout (no background, dark text on the client canvas) ──

const APPOINTMENT_EMAIL_CODES = [
  'INSPECTION_NOTICE',
  'REMINDER_7_DAYS',
  'REMINDER_5_DAYS',
  'REMINDER_3_DAYS',
  'PROPERTY_MANAGER_ESCALATION',
  'INSPECTION_CONFIRMED',
  'INSPECTION_RESCHEDULED',
  'INSPECTION_CANCELLED',
  'INSPECTION_CANCELLED_AGENCY',
  'INSPECTION_UNAVAILABILITY_REPORTED',
  'TENANT_PORTAL_LINK',
  'TENANT_ETA_MORNING',
  'TENANT_ETA_ON_THE_WAY',
  'TENANT_ETA_DELAY',
] as const;

describe('PLATFORM_TEMPLATES appointment email HTML bodies', () => {
  const sanitizer = new SanitizeHtmlService();
  const renderer = new TemplateRendererService();

  for (const code of APPOINTMENT_EMAIL_CODES) {
    const entry = PLATFORM_TEMPLATES.find((t) => t.code === code && t.channel === 'EMAIL');

    it(`${code} has a rich HTML body using the shared layout`, () => {
      expect(entry?.bodyHtml).toBeTruthy();
      // Layout markers: readable heading/link colour on the client's own background
      expect(entry!.bodyHtml).toContain('#21566E');
      // Conditional agency logo footer
      expect(entry!.bodyHtml).toContain('{{#if properfyLogoUrl}}');
    });

    it(`${code} paints no background on the body or the layout tables`, () => {
      // Emails must inherit the mail client's own background instead of forcing
      // one. Matched loosely on purpose: the `background` shorthand and the
      // legacy `bgcolor` attribute would reintroduce a canvas just as well as
      // `background-color`, so a regression cannot slip through a synonym.
      expect(entry!.bodyHtml).not.toMatch(/<body[^>]*\bbackground/i);
      expect(entry!.bodyHtml).not.toMatch(/<table[^>]*\bbackground/i);
      expect(entry!.bodyHtml).not.toMatch(/<(?:body|table)[^>]*\bbgcolor/i);
      // Only inline call-outs may carry a background of their own.
      expect(entry!.bodyHtml).not.toContain('background-image');
    });

    it(`${code} carries none of the retired dark-layout colours`, () => {
      for (const darkColour of ['rgb(47,47,47)', 'rgb(41,41,41)', 'rgb(219,151,255)', 'rgb(94,86,54)']) {
        expect(entry!.bodyHtml, `dark colour ${darkColour} still present`).not.toContain(darkColour);
      }
      // Pure white only ever made sense as text on the dark canvas. The amber
      // call-out fill (#FFF8E1) is deliberately not matched by this pattern.
      expect(entry!.bodyHtml).not.toMatch(/#fff(?:fff)?\b/i);
      // Same colour by keyword rather than hex. Anchored on the CSS property so
      // prose like "Note: white walls" in a future template cannot trip it.
      expect(entry!.bodyHtml).not.toMatch(/(?:color|background)\s*:\s*white\b/i);
    });

    it(`${code} bodyHtml passes the save-time sanitizer unchanged`, () => {
      const result = sanitizer.validateForSave(entry!.bodyHtml!);
      expect(result.rejectedReason).toBeUndefined();
      expect(result.safe).toBe(true);
    });

    it(`${code} bodyHtml only uses variables allowed by its template spec`, () => {
      const spec = TEMPLATE_VARIABLES[code];
      const allowed = new Set([...spec.required, ...spec.optional]);
      const used = renderer.extractVariables(`${entry!.subject ?? ''} ${entry!.bodyHtml!}`);
      for (const variable of used) {
        expect(allowed, `variable "${variable}" not allowed for ${code}`).toContain(variable);
      }
    });

    it(`${code} bodyHtml renders with SAMPLE_DATA leaving no unresolved placeholders`, () => {
      const rendered = renderer.render(entry!.bodyHtml!, { ...SAMPLE_DATA });
      expect(rendered).not.toMatch(/\{\{/);
      const sanitized = sanitizer.sanitizeForRender(rendered);
      // Most tenant emails greet by name; the F06 arrival-time bodies intentionally
      // omit the greeting (the copy was reviewed without one), so only assert the
      // name rendered when the body actually references it.
      if (entry!.bodyHtml!.includes('{{rentalTenantName}}')) {
        expect(sanitized).toContain(SAMPLE_DATA.rentalTenantName);
      }
    });
  }

  it('INSPECTION_CANCELLED_AGENCY addresses the agency, not the rental tenant', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'INSPECTION_CANCELLED_AGENCY' && t.channel === 'EMAIL',
    )!;

    // The tenant-facing wrapper opens with "Dear {{rentalTenantName}}" — reusing it
    // here would greet the agency by the tenant's name.
    expect(entry.bodyHtml).not.toContain('Dear {{rentalTenantName}}');
    // The tenant copy closes with a reassurance that makes no sense to the agency.
    expect(entry.bodyHtml).not.toContain('No further action is required from you');
    // Agency-facing heading, mirroring PROPERTY_MANAGER_ESCALATION.
    expect(entry.bodyHtml).toContain('{{#if branchName}}');
    // The reason is the whole point of telling the agency.
    expect(entry.bodyHtml).toContain('{{cancellationReason}}');
  });

  it('INSPECTION_CANCELLED_AGENCY seeds as TRANSACTIONAL so the agency is never consent-blocked', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'INSPECTION_CANCELLED_AGENCY' && t.channel === 'EMAIL',
    )!;

    // Derived from the catalogue now, not restated on the entry.
    expect(resolvePlatformTemplateClass(entry)).toBe('TRANSACTIONAL');
    expect(getProtectedClass('INSPECTION_CANCELLED_AGENCY')).toBe('TRANSACTIONAL');
  });

  it('INSPECTION_CANCELLED_AGENCY has no SMS variant', () => {
    expect(
      PLATFORM_TEMPLATES.find(
        (t) => t.code === 'INSPECTION_CANCELLED_AGENCY_SMS',
      ),
    ).toBeUndefined();
  });

  it('INSPECTION_NOTICE mirrors the client example (sections, CTA, phone)', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'INSPECTION_NOTICE' && t.channel === 'EMAIL',
    )!;
    expect(entry.bodyHtml).toContain('Inspection Process');
    expect(entry.bodyHtml).toContain('Action Required');
    expect(entry.bodyHtml).toContain('Inspection Scheduling');
    expect(entry.bodyHtml).toContain('href="{{confirmationLink}}"');
    expect(entry.bodyHtml).toContain('{{agencyPhone}}');
    expect(entry.bodyHtml).toContain('{{serviceTypeName}}');
    expect(entry.subject).toContain('{{propertyAddress}}');
  });
});

// ── System emails (Properfy-branded light layout, not tenant-customizable) ──

// The Properfy logo is injected by the send path for every email, so it is
// always available to a system template's body regardless of the sender.
const SYSTEM_EMAIL_SAMPLES: Record<string, Record<string, string>> = {
  PASSWORD_RESET: { userName: 'Admin User', resetLink: 'https://app.properfy.me/reset?token=x', properfyLogoUrl: PROPERFY_LOGO_URL },
  REPORT_READY: { userName: 'Admin User', reportType: 'Appointments', downloadLink: 'https://app.properfy.me/reports/1', properfyLogoUrl: PROPERFY_LOGO_URL },
  REPORT_FAILED: { userName: 'Admin User', reportType: 'Appointments', errorMessage: 'Server timeout', downloadLink: 'https://app.properfy.me/reports', properfyLogoUrl: PROPERFY_LOGO_URL },
  INSPECTION_STUCK_ALERT: { appointmentId: 'appt-1', inspectorId: 'insp-1', startedAt: '2026-07-23 09:00', hoursStuck: '5', properfyLogoUrl: PROPERFY_LOGO_URL },
  INSPECTOR_UNABLE_ALERT: { appointmentId: 'appt-1', inspectorName: 'Jane Doe', fieldIssueReason: "Key didn't work", fieldIssueNote: 'Lockbox code wrong', properfyLogoUrl: PROPERFY_LOGO_URL },
};

describe('PLATFORM_TEMPLATES system email HTML bodies', () => {
  const sanitizer = new SanitizeHtmlService();
  const renderer = new TemplateRendererService();

  for (const code of Object.keys(SYSTEM_EMAIL_SAMPLES)) {
    const entry = PLATFORM_TEMPLATES.find((t) => t.code === code && t.channel === 'EMAIL');

    it(`${code} has a rich Properfy-branded HTML body`, () => {
      expect(entry?.bodyHtml).toBeTruthy();
      // Light system layout markers: env-resolved Properfy logo placeholder + coral accent
      expect(entry!.bodyHtml).toContain('{{properfyLogoUrl}}');
      expect(entry!.bodyHtml).toContain('#F37A76');
    });

    it(`${code} bodyHtml passes the save-time sanitizer unchanged`, () => {
      const result = sanitizer.validateForSave(entry!.bodyHtml!);
      expect(result.rejectedReason).toBeUndefined();
      expect(result.safe).toBe(true);
    });

    it(`${code} bodyHtml only uses variables its sender provides`, () => {
      const allowed = new Set(Object.keys(SYSTEM_EMAIL_SAMPLES[code]!));
      const used = renderer.extractVariables(`${entry!.subject ?? ''} ${entry!.bodyHtml!}`);
      for (const variable of used) {
        expect(allowed, `variable "${variable}" not provided for ${code}`).toContain(variable);
      }
    });

    it(`${code} renders leaving no unresolved placeholders`, () => {
      const rendered = renderer.render(entry!.bodyHtml!, SYSTEM_EMAIL_SAMPLES[code]!);
      expect(rendered).not.toMatch(/\{\{/);
    });
  }

  it('PASSWORD_RESET has a reset CTA and stays platform-only (not tenant-editable)', async () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'PASSWORD_RESET' && t.channel === 'EMAIL',
    )!;
    expect(entry.bodyHtml).toContain('href="{{resetLink}}"');
    const shared = await import('@properfy/shared');
    expect(shared.PLATFORM_ONLY_TEMPLATE_CODES).toContain('PASSWORD_RESET');
    expect(shared.MANDATORY_TEMPLATE_CODES).not.toContain('PASSWORD_RESET');
  });

  it('REPORT_READY/FAILED link to the report and STUCK_ALERT shows execution facts', () => {
    const ready = PLATFORM_TEMPLATES.find((t) => t.code === 'REPORT_READY' && t.channel === 'EMAIL')!;
    const failed = PLATFORM_TEMPLATES.find((t) => t.code === 'REPORT_FAILED' && t.channel === 'EMAIL')!;
    const stuck = PLATFORM_TEMPLATES.find((t) => t.code === 'INSPECTION_STUCK_ALERT' && t.channel === 'EMAIL')!;
    expect(ready.bodyHtml).toContain('href="{{downloadLink}}"');
    expect(failed.bodyHtml).toContain('{{errorMessage}}');
    expect(stuck.bodyHtml).toContain('{{appointmentId}}');
    expect(stuck.bodyHtml).toContain('{{hoursStuck}}');
  });
});

describe('INSPECTION_REJECTED_AGENCY inspector-driven copy (F03, D26)', () => {
  const renderer = new TemplateRendererService();
  const entry = PLATFORM_TEMPLATES.find(
    (t) => t.code === 'INSPECTION_REJECTED_AGENCY' && t.channel === 'EMAIL',
  )!;

  const baseVars = {
    appointmentCode: 'INS-0042',
    propertyAddress: '12 King St, Newtown',
    scheduledDate: '03/11/2026',
    properfyLogoUrl: PROPERFY_LOGO_URL,
  };

  it('renders the inspector message and omits the tenant-availability copy when rejectedByInspector', () => {
    const rendered = renderer.render(entry.bodyHtml!, {
      ...baseVars,
      rejectedByInspector: 'true',
      inspectorName: 'Jane Doe',
      rejectionReason: "Key didn't work — Lockbox code wrong",
    });
    expect(rendered).toContain(
      "The inspector (Jane Doe) reported from the property that they couldn't complete this inspection",
    );
    expect(rendered).toContain("you don't need to do anything unless we contact you");
    expect(rendered).not.toContain('Where the tenant told us when they are available');
    expect(rendered).not.toMatch(/\{\{/);
  });

  it('keeps the standard rearrange copy when it is not an inspector rejection', () => {
    const rendered = renderer.render(entry.bodyHtml!, { ...baseVars, rejectedByInspector: '' });
    expect(rendered).toContain('Where the tenant told us when they are available');
    expect(rendered).not.toContain('reported from the property');
    expect(rendered).not.toMatch(/\{\{/);
  });
});

describe('every seeded template is presentable on the templates list', () => {
  // The seeded catalog is larger than MANDATORY_TEMPLATE_CODES, and AM/OP see all of it.
  // These guards fail when a template is added to PLATFORM_TEMPLATES without also declaring
  // who receives it and how it should read in the UI.
  const seededCodes = [...new Set(PLATFORM_TEMPLATES.map((t) => t.code))];

  it('covers the whole seeded catalog, not just a sample', () => {
    // Floor lowered by 4 when the occupant-action SMS twins were retired.
    expect(seededCodes.length).toBeGreaterThanOrEqual(25);
  });

  for (const code of seededCodes) {
    it(`${code} declares a notification target`, () => {
      expect(getTemplateTarget(code)).toBeDefined();
    });

    it(`${code} resolves to a human-readable label`, () => {
      expect(getTemplateCodeLabel(code)).not.toBe(code);
    });
  }
});

describe('legacy INSPECTION_NOTICE assertions', () => {
  it('INSPECTION_NOTICE keeps client-example sections', () => {
    const entry = PLATFORM_TEMPLATES.find(
      (t) => t.code === 'INSPECTION_NOTICE' && t.channel === 'EMAIL',
    )!;
    expect(entry.bodyHtml).toContain('Inspection Process');
    expect(entry.bodyHtml).toContain('Action Required');
    expect(entry.bodyHtml).toContain('Inspection Scheduling');
    expect(entry.bodyHtml).toContain('href="{{confirmationLink}}"');
    expect(entry.bodyHtml).toContain('{{agencyPhone}}');
    expect(entry.bodyHtml).toContain('{{serviceTypeName}}');
    expect(entry.subject).toContain('{{propertyAddress}}');
  });
});

describe('INSPECTOR_NOTICE_SMS platform template (F02-1)', () => {
  const entry = PLATFORM_TEMPLATES.find(
    (t) => t.code === 'INSPECTOR_NOTICE_SMS' && t.channel === 'SMS',
  );

  it('is seeded as an SMS template with the triple-stash message body', () => {
    expect(entry).toBeDefined();
    expect(entry!.subject).toBeNull();
    expect(entry!.body).toBe('{{{message}}}');
    expect(entry!.notificationClass).toBe('TRANSACTIONAL');
  });

  it('resolves to the protected TRANSACTIONAL class', () => {
    expect(resolvePlatformTemplateClass(entry!)).toBe(getProtectedClass('INSPECTOR_NOTICE_SMS'));
    expect(resolvePlatformTemplateClass(entry!)).toBe('TRANSACTIONAL');
  });

  it('renders the free operator text unescaped (no &amp;)', () => {
    const renderer = new TemplateRendererService();
    expect(renderer.render(entry!.body, { message: 'Tom & Jerry <test>' })).toBe('Tom & Jerry <test>');
  });
});

describe('tenant arrival-time templates (F06)', () => {
  const renderer = new TemplateRendererService();
  const sanitizer = new SanitizeHtmlService();
  const ETA_CODES = ['TENANT_ETA_MORNING', 'TENANT_ETA_ON_THE_WAY', 'TENANT_ETA_DELAY'] as const;

  it('seeds exactly six TENANT_ETA_* rows (3 codes x EMAIL/SMS)', () => {
    const rows = PLATFORM_TEMPLATES.filter((t) => t.code.startsWith('TENANT_ETA_'));
    expect(rows).toHaveLength(6);
    for (const code of ETA_CODES) {
      expect(rows.filter((t) => t.code === code).map((t) => t.channel).sort()).toEqual(['EMAIL', 'SMS']);
    }
  });

  it('every row resolves to OPERATIONAL', () => {
    for (const t of PLATFORM_TEMPLATES.filter((t) => t.code.startsWith('TENANT_ETA_'))) {
      expect(resolvePlatformTemplateClass(t), `${t.code} (${t.channel})`).toBe('OPERATIONAL');
    }
  });

  it('uses no timeSlot or confirmationLink (D4, D12)', () => {
    for (const t of PLATFORM_TEMPLATES.filter((t) => t.code.startsWith('TENANT_ETA_'))) {
      const content = `${t.subject ?? ''} ${t.body} ${t.bodyHtml ?? ''}`;
      expect(content).not.toContain('{{timeSlot}}');
      expect(content).not.toContain('{{confirmationLink}}');
    }
  });

  it('each SMS body is a single GSM-7 part with SAMPLE_DATA and has no en dash or apostrophe', () => {
    for (const code of ETA_CODES) {
      const sms = PLATFORM_TEMPLATES.find((t) => t.code === code && t.channel === 'SMS')!;
      const measured = measureSmsTemplate(sms.body, SAMPLE_DATA);
      expect(measured.encoding, `${code} encoding`).toBe('GSM-7');
      expect(measured.parts, `${code} parts`).toBe(1);
      expect(sms.body).not.toContain('–'); // en dash
      expect(sms.body).not.toContain('’'); // curly apostrophe
    }
  });

  it('on-the-way EMAIL never claims the previous visit finished (L-F06-08)', () => {
    const entry = PLATFORM_TEMPLATES.find((t) => t.code === 'TENANT_ETA_ON_THE_WAY' && t.channel === 'EMAIL')!;
    expect(entry.body).not.toContain('finished the previous visit');
    expect(entry.bodyHtml).not.toContain('finished the previous visit');
    expect(entry.body).toContain('is on the way');
    const rendered = sanitizer.sanitizeForRender(renderer.render(entry.bodyHtml!, { ...SAMPLE_DATA }));
    expect(rendered).toContain('is on the way');
  });
});
