import { Pressable, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Rect } from 'react-native-svg';
import { useHostNav } from '../navigation/HostNavContext';

export default function DetailsScreen() {
  const { t } = useTranslation();
  const nav = useHostNav();

  return (
    <View className="flex-1 items-center justify-center bg-slate-100 p-6">
      <Svg width={80} height={80} viewBox="0 0 100 100">
        <Rect x="10" y="10" width="80" height="80" rx="18" fill="#6366f1" />
      </Svg>
      <Text className="mt-4 text-lg font-bold text-slate-900">{t('details')}</Text>
      <Text className="mt-1 text-center text-sm text-slate-500">
        @react-navigation/stack · react-native-screens
      </Text>

      <Pressable
        onPress={() => nav.openFunds()}
        className="mt-6 rounded-xl bg-indigo-600 px-5 py-3 active:opacity-80">
        <Text className="font-semibold text-white">{t('funds')}</Text>
      </Pressable>

      <Pressable
        onPress={() => nav.goBack()}
        className="mt-3 rounded-xl bg-slate-300 px-5 py-2 active:opacity-80">
        <Text className="font-semibold text-slate-700">{t('back')}</Text>
      </Pressable>
    </View>
  );
}
