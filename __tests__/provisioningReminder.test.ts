import {
  PROVISIONING_REMIND_BEFORE_MS,
  evaluateProvisioningReminder,
  formatProvisioningExpirySummary,
  formatRemainingDuration,
} from '../src/utils/provisioningReminder';

describe('provisioningReminder', () => {
  const baseExpiry = new Date(2026, 11, 15, 10, 49, 0, 0).getTime();

  test('non-free or missing provisioning info does not remind', () => {
    expect(evaluateProvisioningReminder(null, baseExpiry - 1000)).toEqual({
      shouldRemind: false,
    });

    expect(
      evaluateProvisioningReminder(
        {
          expirationTimestampMs: baseExpiry,
          creationTimestampMs: baseExpiry - 365 * 24 * 3600 * 1000,
          isFreeProvisioning: false,
        },
        baseExpiry - 60 * 1000,
      ),
    ).toEqual({ shouldRemind: false });
  });

  test('does not remind when more than 12 hours remain', () => {
    const info = {
      expirationTimestampMs: baseExpiry,
      creationTimestampMs: baseExpiry - 7 * 24 * 3600 * 1000,
      isFreeProvisioning: true,
    };

    const result = evaluateProvisioningReminder(
      info,
      baseExpiry - PROVISIONING_REMIND_BEFORE_MS - 60 * 1000,
    );
    expect(result.shouldRemind).toBe(false);
  });

  test('reminds at exactly 12 hours before expiry and within 12 hours', () => {
    const info = {
      expirationTimestampMs: baseExpiry,
      creationTimestampMs: baseExpiry - 7 * 24 * 3600 * 1000,
      isFreeProvisioning: true,
    };

    const atBoundary = evaluateProvisioningReminder(
      info,
      baseExpiry - PROVISIONING_REMIND_BEFORE_MS,
    );
    expect(atBoundary.shouldRemind).toBe(true);
    expect(atBoundary.title).toBe('免费签名即将到期');
    expect(atBoundary.message).toContain('12 小时');
    expect(atBoundary.message).toContain('2026-12-15 10:49');

    const withinWindow = evaluateProvisioningReminder(
      info,
      baseExpiry - (3 * 60 + 25) * 60 * 1000,
    );
    expect(withinWindow.shouldRemind).toBe(true);
    expect(withinWindow.message).toContain('3 小时 25 分钟');
  });

  test('reminds with expired copy when remainingMs <= 0', () => {
    const info = {
      expirationTimestampMs: baseExpiry,
      creationTimestampMs: baseExpiry - 7 * 24 * 3600 * 1000,
      isFreeProvisioning: true,
    };

    const result = evaluateProvisioningReminder(info, baseExpiry + 60 * 1000);
    expect(result.shouldRemind).toBe(true);
    expect(result.title).toBe('免费签名即将失效');
    expect(result.message).toContain('2026-12-15 10:49');
  });

  test('formatRemainingDuration handles minutes, hours and days', () => {
    expect(formatRemainingDuration(0)).toBe('不足 1 分钟');
    expect(formatRemainingDuration(25 * 60 * 1000)).toBe('25 分钟');
    expect(formatRemainingDuration(2 * 3600 * 1000)).toBe('2 小时');
    expect(formatRemainingDuration((2 * 60 + 15) * 60 * 1000)).toBe(
      '2 小时 15 分钟',
    );
    expect(formatRemainingDuration((6 * 24 + 5) * 3600 * 1000)).toBe(
      '6 天 5 小时',
    );
  });

  test('formatProvisioningExpirySummary returns summary for free provisioning', () => {
    expect(formatProvisioningExpirySummary(null, baseExpiry)).toBeNull();

    const info = {
      expirationTimestampMs: baseExpiry,
      creationTimestampMs: baseExpiry - 7 * 24 * 3600 * 1000,
      isFreeProvisioning: true,
    };

    const normal = formatProvisioningExpirySummary(
      info,
      baseExpiry - 3 * 24 * 3600 * 1000,
    );
    expect(normal).not.toBeNull();
    expect(normal?.isExpiringSoon).toBe(false);
    expect(normal?.description).toContain('2026-12-15 10:49 到期');
    expect(normal?.description).toContain('3 天');

    const soon = formatProvisioningExpirySummary(
      info,
      baseExpiry - 5 * 3600 * 1000,
    );
    expect(soon?.isExpiringSoon).toBe(true);
    expect(soon?.description).toContain('还剩 5 小时');
  });
});
