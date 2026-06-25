import AppShell from './AppShell';
import HomeScreen from '../screens/HomeScreen';
import { HostNavProvider, type HostNav } from '../navigation/HostNavContext';
import { HostNavigation } from '../native/HostNavigation';

/**
 * Standalone "ScreenA" brownfield surface = HomeScreen driven by the native host.
 *
 * Navigation is delegated to the host via the HostNavigation TurboModule:
 *  - openDetails -> ask the host to open the ScreenB surface (the Details screen),
 *    pushed on top of this one (Android back returns here).
 *  - openFunds -> ask the host to push the native "carga de fondos" screen.
 *  - goBack -> pop this surface, back to the native menu.
 */
const nav: HostNav = {
  openDetails: () => HostNavigation.navigate('ScreenB'),
  openFunds: () => HostNavigation.navigate('FundsLoading'),
  goBack: () => HostNavigation.goBack(),
};

export default function ScreenA() {
  return (
    <AppShell>
      <HostNavProvider value={nav}>
        <HomeScreen />
      </HostNavProvider>
    </AppShell>
  );
}
