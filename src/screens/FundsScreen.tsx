import { Text, View } from 'react-native';

/**
 * RN placeholder mirroring the native "carga de fondos" screen.
 *
 * In the cohesive `FullApp` there is no native host, so `openFunds()` pushes
 * this screen instead — keeping the standalone app self-contained and testable.
 * In the brownfield host, `openFunds()` routes to the *native* FundsLoadingActivity.
 */
export default function FundsScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-slate-100 p-6">
      <Text className="text-lg font-bold text-slate-900">carga de fondos</Text>
    </View>
  );
}
