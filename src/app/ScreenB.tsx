import AppShell from './AppShell';
import DetailsScreen from '../screens/DetailsScreen';
import { HostNavProvider, type HostNav } from '../navigation/HostNavContext';
import { HostNavigation } from '../native/HostNavigation';

/**
 * Standalone "ScreenB" brownfield surface = DetailsScreen driven by the native host.
 *
 *  - openFunds -> host pushes the native "carga de fondos" screen on top
 *    (Android back returns here).
 *  - goBack -> host pops this surface, back to the native menu.
 */
const nav: HostNav = {
  openDetails: () => HostNavigation.goBack(),
  openFunds: () => HostNavigation.navigate('FundsLoading'),
  goBack: () => HostNavigation.goBack(),
};

export default function ScreenB() {
  return (
    <AppShell>
      <HostNavProvider value={nav}>
        <DetailsScreen />
      </HostNavProvider>
    </AppShell>
  );
}
