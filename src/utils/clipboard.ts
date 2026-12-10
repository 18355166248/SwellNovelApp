import { NativeModules, Platform } from 'react-native';

interface ClipboardNativeModule {
  setString?: (content: string) => void;
}

/** 将文本复制到系统剪贴板；原生端优先走 RN CoreModule RCTClipboard，Web 端走 navigator.clipboard。 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (Platform.OS === 'web') {
    try {
      const nav =
        typeof navigator !== 'undefined'
          ? (navigator as Navigator & {
              clipboard?: { writeText?: (value: string) => Promise<void> };
            })
          : undefined;
      if (nav?.clipboard?.writeText) {
        await nav.clipboard.writeText(text);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  try {
    const nativeClipboard = NativeModules.Clipboard as
      | ClipboardNativeModule
      | undefined;
    if (typeof nativeClipboard?.setString === 'function') {
      nativeClipboard.setString(text);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
