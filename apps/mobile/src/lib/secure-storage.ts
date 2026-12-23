import * as SecureStore from 'expo-secure-store';

const ACCESS_TOKEN_KEY = 'avara_access_token_v1';
const REFRESH_TOKEN_KEY = 'avara_refresh_token_v1';

/**
 * Tokens MUST reside strictly in OS hardware-backed secure storage
 * (Android Keystore / iOS Keychain) — never in plaintext AsyncStorage.
 */
export async function saveTokens(accessToken: string, refreshToken: string): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken),
    SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken),
  ]);
}

export async function getAccessToken(): Promise<string | null> {
  return SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
}

export async function getRefreshToken(): Promise<string | null> {
  return SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
}

export async function clearTokens(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY),
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
  ]);
}
