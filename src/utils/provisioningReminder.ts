import type { ProvisioningInfoData } from '../native/ProvisioningInfo';

/** 到期前 12 小时开始在 App 内提醒重新安装续签。 */
export const PROVISIONING_REMIND_BEFORE_MS = 12 * 60 * 60 * 1000;

export interface ProvisioningReminderResult {
  shouldRemind: boolean;
  title?: string;
  message?: string;
  remainingMs?: number;
  expirationTimestampMs?: number;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** 将时间戳格式化为本地 YYYY-MM-DD HH:mm。 */
export function formatLocalDateTime(timestampMs: number): string {
  const date = new Date(timestampMs);
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

/** 格式化剩余时间，例如“6 天 23 小时”、“11 小时 35 分钟”或“25 分钟”。 */
export function formatRemainingDuration(remainingMs: number): string {
  if (remainingMs <= 0) {
    return '不足 1 分钟';
  }
  const totalMinutes = Math.max(1, Math.floor(remainingMs / 60000));
  const totalHours = Math.floor(totalMinutes / 60);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
  }
  if (hours <= 0) {
    return `${minutes} 分钟`;
  }
  if (minutes === 0) {
    return `${hours} 小时`;
  }
  return `${hours} 小时 ${minutes} 分钟`;
}

export interface ProvisioningExpirySummary {
  expiryText: string;
  remainingText: string;
  description: string;
  isExpiringSoon: boolean;
  isExpired: boolean;
}

/** 生成用于“我的 -> 关于”展示的免费签名有效期摘要；非免费签名返回 null。 */
export function formatProvisioningExpirySummary(
  info: ProvisioningInfoData | null,
  nowMs: number = Date.now(),
): ProvisioningExpirySummary | null {
  if (!info || !info.isFreeProvisioning) {
    return null;
  }

  const remainingMs = info.expirationTimestampMs - nowMs;
  const expiryText = formatLocalDateTime(info.expirationTimestampMs);
  if (remainingMs <= 0) {
    return {
      expiryText,
      remainingText: '已到有效期',
      description: `${expiryText}（已到有效期，请尽快重新安装续签）`,
      isExpiringSoon: true,
      isExpired: true,
    };
  }

  const remainingText = formatRemainingDuration(remainingMs);
  const isExpiringSoon = remainingMs <= PROVISIONING_REMIND_BEFORE_MS;
  return {
    expiryText,
    remainingText,
    description: isExpiringSoon
      ? `${expiryText} 到期（还剩 ${remainingText}，请尽快续签）`
      : `${expiryText} 到期（还剩 ${remainingText}）`,
    isExpiringSoon,
    isExpired: false,
  };
}

/**
 * 判断是否需要弹出免费签名续期提醒。
 * 仅在免费个人签名且距离到期不足 12 小时时提醒。
 */
export function evaluateProvisioningReminder(
  info: ProvisioningInfoData | null,
  nowMs: number = Date.now(),
): ProvisioningReminderResult {
  if (!info || !info.isFreeProvisioning) {
    return { shouldRemind: false };
  }

  const remainingMs = info.expirationTimestampMs - nowMs;
  if (remainingMs > PROVISIONING_REMIND_BEFORE_MS) {
    return { shouldRemind: false };
  }

  const expiryText = formatLocalDateTime(info.expirationTimestampMs);
  if (remainingMs <= 0) {
    return {
      shouldRemind: true,
      remainingMs,
      expirationTimestampMs: info.expirationTimestampMs,
      title: '免费签名即将失效',
      message: `当前真机测试包的免费签名已到有效期（${expiryText}），随时可能无法打开。\n\n请尽快连接电脑重新安装续签（覆盖安装会保留书架与阅读进度）。`,
    };
  }

  const remainingText = formatRemainingDuration(remainingMs);
  return {
    shouldRemind: true,
    remainingMs,
    expirationTimestampMs: info.expirationTimestampMs,
    title: '免费签名即将到期',
    message: `当前真机测试包的免费签名还剩 ${remainingText}到期（到期时间：${expiryText}）。\n\n请在到期前连接电脑重新安装续签，覆盖安装会保留书架与阅读进度。`,
  };
}
