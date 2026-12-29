import { Platform } from 'react-native';
import Storage from 'expo-sqlite/kv-store';

const KEY = 'serverUrl';

/** Where an emulator finds a server running on the computer hosting it. */
export const DEFAULT_SERVER = process.env.EXPO_PUBLIC_API_URL
  ?? (Platform.OS === 'android' ? 'http://10.0.2.2:4010' : 'http://localhost:4010');

export const loadServerUrl = async () => (await Storage.getItem(KEY)) ?? DEFAULT_SERVER;
export const saveServerUrl = (url: string) => Storage.setItem(KEY, url);

/** "192.168.1.20:4010/" -> "http://192.168.1.20:4010". Null if it cannot be an address. */
export function cleanServerUrl(input: string): string | null {
  const text = input.trim().replace(/\/+$/, '');
  const url = /^https?:\/\//i.test(text) ? text : `http://${text}`;
  return /^https?:\/\/[^\s/:]+(:\d{1,5})?(\/\S*)?$/i.test(url) ? url : null;
}

/** Each server gets its own database, so trying another never mixes or loses data. */
export const databaseNameFor = (url: string) =>
  `track-${url.toLowerCase().replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/g, '-')}.db`;
