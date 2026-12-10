/**
 * 视频源密码只进系统安全存储（Android Keystore / iOS Keychain），不进 SQLite。
 * Web 没有安全存储：开发期退化到 localStorage，仅供本机调试。
 */
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const keyOf = (accountId: number) => `account_secret_${accountId}`;

/**
 * 读取视频源密码。
 */
export async function loadSecret(accountId: number): Promise<string> {
  // Web 调试环境
  if (Platform.OS === 'web') {
    return globalThis.localStorage?.getItem(keyOf(accountId)) ?? '';
  }

  return (await SecureStore.getItemAsync(keyOf(accountId))) ?? '';
}

/**
 * 保存视频源密码；空串表示删除。
 */
export async function saveSecret(accountId: number, secret: string): Promise<void> {
  // Web 调试环境
  if (Platform.OS === 'web') {
    if (secret) {
      globalThis.localStorage?.setItem(keyOf(accountId), secret);
    } else {
      globalThis.localStorage?.removeItem(keyOf(accountId));
    }

    return;
  }

  // 清空
  if (!secret) {
    await SecureStore.deleteItemAsync(keyOf(accountId));

    return;
  }

  await SecureStore.setItemAsync(keyOf(accountId), secret);
}
