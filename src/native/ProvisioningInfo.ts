/**
 * iOS 描述文件（embedded.mobileprovision）信息读取。
 *
 * - iOS 真机：读取应用包内 embedded.mobileprovision 的 ExpirationDate 与签名类型。
 * - iOS 模拟器 / Android / Web：返回 null。
 */

import { NativeModules, Platform } from 'react-native';

export interface ProvisioningInfoData {
  expirationTimestampMs: number;
  creationTimestampMs: number | null;
  isFreeProvisioning: boolean;
}

interface ProvisioningInfoNative {
  getProvisioningInfo(): Promise<ProvisioningInfoData | null>;
}

const native: ProvisioningInfoNative | undefined =
  Platform.OS === 'ios'
    ? (NativeModules.ProvisioningInfo as ProvisioningInfoNative | undefined)
    : undefined;

export async function getProvisioningInfo(): Promise<ProvisioningInfoData | null> {
  if (!native || typeof native.getProvisioningInfo !== 'function') {
    return null;
  }
  try {
    const info = await native.getProvisioningInfo();
    if (
      !info ||
      typeof info.expirationTimestampMs !== 'number' ||
      !Number.isFinite(info.expirationTimestampMs)
    ) {
      return null;
    }
    return {
      expirationTimestampMs: info.expirationTimestampMs,
      creationTimestampMs:
        typeof info.creationTimestampMs === 'number' &&
        Number.isFinite(info.creationTimestampMs)
          ? info.creationTimestampMs
          : null,
      isFreeProvisioning: Boolean(info.isFreeProvisioning),
    };
  } catch {
    return null;
  }
}
