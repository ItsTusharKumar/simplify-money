import { useColorScheme } from 'react-native';

const light = {
  background: '#FFFFFF', raised: '#F3F5F8', line: '#E3E7ED', ink: '#141A24', muted: '#586173',
  accent: '#2747C7', onAccent: '#FFFFFF', income: '#0A7348', warning: '#8A4B00', warningFill: '#FFF3DF',
};
const dark: typeof light = {
  background: '#0F131A', raised: '#1A202A', line: '#2A323F', ink: '#EDF1F7', muted: '#A0AABA',
  accent: '#9DB2FF', onAccent: '#0F131A', income: '#5FD3A0', warning: '#FFCB80', warningFill: '#33260F',
};

export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);
