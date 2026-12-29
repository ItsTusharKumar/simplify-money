import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DEFAULT_SERVER, loadServerUrl, saveServerUrl } from './src/data/settings';
import { TrackScreen } from './src/ui/TrackScreen';

export default function App() {
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  useEffect(() => { loadServerUrl().then(setServerUrl, () => setServerUrl(DEFAULT_SERVER)); }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      {serverUrl ? (
        <TrackScreen
          key={serverUrl}
          serverUrl={serverUrl}
          onServerChange={(url) => { setServerUrl(url); void saveServerUrl(url); }}
        />
      ) : null}
    </SafeAreaProvider>
  );
}
