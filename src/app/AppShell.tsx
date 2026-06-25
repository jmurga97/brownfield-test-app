import type { ReactNode } from 'react';
import { StatusBar, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { enableScreens } from 'react-native-screens';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import '../../global.css';
import '../i18n';

enableScreens();

// One QueryClient shared by every surface mounted on this JS runtime. Both
// "ScreenA" and "ScreenB" run on the same brownfield ReactHost, so they reuse it.
const queryClient = new QueryClient();

/**
 * The provider shell every RN surface needs (gestures, safe-area insets, data
 * fetching, i18n + Tailwind side-effects). The cohesive `FullApp` keeps its own
 * equivalent providers (plus the NavigationContainer); the standalone ScreenA /
 * ScreenB surfaces wrap their single screen in this.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const isDarkMode = useColorScheme() === 'dark';
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
          {children}
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
