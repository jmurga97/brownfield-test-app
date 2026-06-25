import { TurboModuleRegistry } from 'react-native';
import type { Spec } from './specs/NativeHostNavigation';

/**
 * Safe accessor for the native `HostNavigation` TurboModule.
 *
 * We resolve it with the *nullable* `TurboModuleRegistry.get` (not
 * `getEnforcing`) on purpose: the standalone React Native app (`bun run android`)
 * builds the `android/app` module, which does NOT register this custom module,
 * so an enforcing lookup would throw at import time. In the brownfield host the
 * module IS registered (see ReactNativeHostManager), so `isAvailable` is true
 * and the calls reach native.
 */
const native = TurboModuleRegistry.get<Spec>('HostNavigation');

export const HostNavigation = {
  /** True only when running inside a host that registered the module. */
  isAvailable: native != null,
  navigate: (route: string) => native?.navigate(route),
  goBack: () => native?.goBack(),
};
