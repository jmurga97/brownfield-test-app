import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the host navigation TurboModule.
 *
 * `navigate(route)` asks the native host to push a native screen (e.g. the
 * "carga de fondos" flow). `goBack()` asks the host to pop the current RN
 * surface (finishing the hosting Activity, returning to the native menu).
 *
 * NOTE: the default `getEnforcing` export exists purely so React Native codegen
 * picks this file up (see `codegenConfig` in package.json). It is intentionally
 * NOT imported anywhere — see `../HostNavigation.ts`, which resolves the module
 * with the *nullable* `TurboModuleRegistry.get` so the standalone app (whose
 * host module isn't registered) doesn't crash at import time.
 */
export interface Spec extends TurboModule {
  navigate(route: string): void;
  goBack(): void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('HostNavigation');
