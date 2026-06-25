/**
 * BrownfieldApp — cohesive app (registered as "BrownfieldApp").
 *
 * This is the standalone, self-contained version used to develop/test the two
 * screens together with @react-navigation/stack. The brownfield host does NOT
 * use this surface; it mounts "ScreenA" / "ScreenB" instead and orchestrates
 * navigation natively. Here, the HostNav seam is fulfilled by react-navigation
 * so the screens behave identically without a native host.
 * @format
 */

import './global.css';
import './src/i18n';

import { StatusBar, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { enableScreens } from 'react-native-screens';
import { NavigationContainer, useNavigation } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import HomeScreen from './src/screens/HomeScreen';
import DetailsScreen from './src/screens/DetailsScreen';
import FundsScreen from './src/screens/FundsScreen';
import { HostNavProvider, type HostNav } from './src/navigation/HostNavContext';

enableScreens();

const queryClient = new QueryClient();
const Stack = createStackNavigator();

/** Backs the HostNav seam with react-navigation for the cohesive app. */
function withStackNav(Screen: () => React.JSX.Element) {
  return function StackScreen() {
    const navigation = useNavigation<any>();
    const nav: HostNav = {
      openDetails: () => navigation.navigate('Details'),
      openFunds: () => navigation.navigate('Funds'),
      goBack: () => navigation.goBack(),
    };
    return (
      <HostNavProvider value={nav}>
        <Screen />
      </HostNavProvider>
    );
  };
}

const HomeRoute = withStackNav(HomeScreen);
const DetailsRoute = withStackNav(DetailsScreen);

function App() {
  const isDarkMode = useColorScheme() === 'dark';

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
          <NavigationContainer>
            <Stack.Navigator screenOptions={{ headerShown: false }}>
              <Stack.Screen name="Home" component={HomeRoute} />
              <Stack.Screen name="Details" component={DetailsRoute} />
              <Stack.Screen name="Funds" component={FundsScreen} />
            </Stack.Navigator>
          </NavigationContainer>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

export default App;
