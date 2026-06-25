import { createContext, useContext, type ReactNode } from 'react';

/**
 * The navigation surface a screen needs, independent of *who* fulfils it.
 *
 * The exact same screen components (HomeScreen / DetailsScreen) are mounted in
 * two very different hosts:
 *
 *  - Inside the cohesive `FullApp` (registered as "BrownfieldApp"), where these
 *    calls are backed by @react-navigation/stack.
 *  - As standalone brownfield surfaces ("ScreenA" / "ScreenB"), where these
 *    calls are backed by the native host via the `HostNavigation` TurboModule.
 *
 * Screens depend only on this context, so they don't care which host they run in.
 */
export type HostNav = {
  /** Forward navigation from Home (full app: push Details; standalone: host decides). */
  openDetails: () => void;
  /** Open the native "carga de fondos" screen (full app: an RN placeholder). */
  openFunds: () => void;
  /** Go back to whatever launched this surface (the native menu when standalone). */
  goBack: () => void;
};

const HostNavCtx = createContext<HostNav | null>(null);

export function HostNavProvider({
  value,
  children,
}: {
  value: HostNav;
  children: ReactNode;
}) {
  return <HostNavCtx.Provider value={value}>{children}</HostNavCtx.Provider>;
}

export function useHostNav(): HostNav {
  const value = useContext(HostNavCtx);
  if (!value) {
    throw new Error('useHostNav must be used inside a <HostNavProvider>');
  }
  return value;
}
