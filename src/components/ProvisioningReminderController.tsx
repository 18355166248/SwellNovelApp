import React from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { getProvisioningInfo } from '../native/ProvisioningInfo';
import { evaluateProvisioningReminder } from '../utils/provisioningReminder';

/**
 * 在 iOS 真机免费签名快到期前 12 小时内，于启动或切回前台时提醒重新安装续签。
 * 同一次应用运行周期内点击确认后不再重复弹窗，避免反复打扰。
 */
export function ProvisioningReminderController() {
  const acknowledgedExpiryRef = React.useRef<number | null>(null);
  const checkingRef = React.useRef(false);

  const checkAndRemind = React.useCallback(async () => {
    if (Platform.OS !== 'ios' || checkingRef.current) {
      return;
    }
    checkingRef.current = true;
    try {
      const info = await getProvisioningInfo();
      const result = evaluateProvisioningReminder(info, Date.now());
      if (
        !result.shouldRemind ||
        !result.title ||
        !result.message ||
        result.expirationTimestampMs == null
      ) {
        return;
      }

      if (acknowledgedExpiryRef.current === result.expirationTimestampMs) {
        return;
      }

      const expiryTs = result.expirationTimestampMs;
      acknowledgedExpiryRef.current = expiryTs;
      Alert.alert(result.title, result.message, [
        {
          text: '知道了',
          style: 'default',
        },
      ]);
    } finally {
      checkingRef.current = false;
    }
  }, []);

  React.useEffect(() => {
    if (Platform.OS !== 'ios') {
      return;
    }

    const timer = setTimeout(() => {
      checkAndRemind().catch(() => {});
    }, 900);

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkAndRemind().catch(() => {});
      }
    });

    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [checkAndRemind]);

  return null;
}
