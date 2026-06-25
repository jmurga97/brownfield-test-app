import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DeviceInfo from 'react-native-device-info';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { InAppBrowser } from 'react-native-inappbrowser-reborn';
import ReactNativeBrownfield from '@callstack/react-native-brownfield';
import { Dynatrace } from '@dynatrace/react-native-plugin';
import remoteConfig from '@react-native-firebase/remote-config';
import { APP_ENV } from '@env';
import i18n from '../i18n';
import { useHostNav } from '../navigation/HostNavContext';

// ---- zod schema for the react-hook-form demo ----
const formSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
});
type FormValues = z.infer<typeof formSchema>;

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="mb-3 rounded-2xl bg-white/90 p-4 shadow-sm">
      <Text className="mb-2 text-xs font-semibold uppercase tracking-wide text-indigo-500">
        {title}
      </Text>
      {children}
    </View>
  );
}

function Btn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      className="items-center rounded-xl bg-indigo-600 px-4 py-2 active:opacity-80">
      <Text className="font-semibold text-white">{label}</Text>
    </Pressable>
  );
}

export default function HomeScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const nav = useHostNav();

  // --- AsyncStorage persisted counter ---
  const [count, setCount] = useState(0);
  useEffect(() => {
    AsyncStorage.getItem('demo_count').then(v => {
      if (v != null) setCount(parseInt(v, 10) || 0);
    });
  }, []);
  const increment = () => {
    setCount(prev => {
      const next = prev + 1;
      AsyncStorage.setItem('demo_count', String(next));
      return next;
    });
  };

  // --- react-native-device-info (sync getters) ---
  const device = `${DeviceInfo.getBrand()} · ${DeviceInfo.getModel()} · ${DeviceInfo.getSystemName()} ${DeviceInfo.getSystemVersion()}`;

  // --- TanStack Query ---
  const { data, isLoading } = useQuery({
    queryKey: ['demo-todo'],
    queryFn: async (): Promise<{ title: string }> => {
      const res = await fetch('https://jsonplaceholder.typicode.com/todos/1');
      return res.json();
    },
  });

  // --- Reanimated + Gesture Handler (runs on the UI thread / worklets) ---
  const scale = useSharedValue(1);
  const rotate = useSharedValue(0);
  const boxStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }, { rotate: `${rotate.value}deg` }],
  }));
  const tap = Gesture.Tap().onStart(() => {
    'worklet';
    scale.value = withSpring(scale.value > 1 ? 1 : 1.3);
    rotate.value = withTiming(rotate.value + 90, { duration: 300 });
  });

  // --- react-hook-form + zod ---
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: '', email: '' },
  });
  const [formMsg, setFormMsg] = useState('');
  const onSubmit = (values: FormValues) =>
    setFormMsg(`${t('form.ok')} (${values.name})`);

  // --- Firebase Remote Config (guarded: needs native config to fully work) ---
  const [fbStatus, setFbStatus] = useState('…');
  useEffect(() => {
    (async () => {
      try {
        await remoteConfig().setDefaults({ demo_flag: 'default' });
        const val = remoteConfig().getValue('demo_flag').asString();
        setFbStatus(`linked · demo_flag="${val}"`);
      } catch {
        setFbStatus('linked — needs google-services config');
      }
    })();
  }, []);

  // --- Dynatrace + Brownfield (just prove they are linked) ---
  const dynatraceLinked = typeof Dynatrace !== 'undefined';
  const brownfieldLinked =
    typeof ReactNativeBrownfield?.postMessage === 'function';

  const openBrowser = async () => {
    const url = 'https://reactnative.dev';
    try {
      if (await InAppBrowser.isAvailable()) {
        await InAppBrowser.open(url, { dismissButtonStyle: 'close' });
      } else {
        Linking.openURL(url);
      }
    } catch {
      Linking.openURL(url);
    }
  };

  const toggleLang = () => i18n.changeLanguage(i18n.language === 'en' ? 'es' : 'en');

  return (
    <ScrollView
      className="flex-1 bg-slate-100"
      contentContainerStyle={{ padding: 16, paddingTop: insets.top + 8, paddingBottom: 32 }}>
      {/* Header with SVG logo (react-native-svg) */}
      <View className="mb-4 flex-row items-center">
        <Svg width={44} height={44} viewBox="0 0 100 100">
          <Circle cx="50" cy="50" r="48" fill="#6366f1" />
          <Path
            d="M30 55 L45 70 L72 32"
            stroke="white"
            strokeWidth={8}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
        <View className="ml-3 flex-1">
          <Text className="text-xl font-bold text-slate-900">{t('title')}</Text>
          <Text className="text-xs text-slate-500">{t('subtitle')}</Text>
        </View>
        <Btn label={t('langButton')} onPress={toggleLang} />
      </View>

      {/* AsyncStorage */}
      <Card title={t('counter')}>
        <View className="flex-row items-center justify-between">
          <Text className="text-3xl font-bold text-slate-900">{count}</Text>
          <Btn label={t('increment')} onPress={increment} />
        </View>
      </Card>

      {/* Device info + env */}
      <Card title={t('device')}>
        <Text className="text-sm text-slate-700">{device}</Text>
        <Text className="mt-2 text-xs text-slate-500">
          {t('env')}: <Text className="font-semibold text-slate-700">{APP_ENV}</Text>
        </Text>
      </Card>

      {/* TanStack Query */}
      <Card title={t('query')}>
        {isLoading ? (
          <View className="flex-row items-center">
            <ActivityIndicator color="#6366f1" />
            <Text className="ml-2 text-sm text-slate-500">{t('loading')}</Text>
          </View>
        ) : (
          <Text className="text-sm text-slate-700">“{data?.title}”</Text>
        )}
      </Card>

      {/* Reanimated + Gesture Handler */}
      <Card title={t('animate')}>
        <View className="items-center py-2">
          <GestureDetector gesture={tap}>
            <Animated.View
              style={[
                {
                  width: 72,
                  height: 72,
                  borderRadius: 16,
                  backgroundColor: '#6366f1',
                },
                boxStyle,
              ]}
            />
          </GestureDetector>
        </View>
      </Card>

      {/* react-hook-form + zod */}
      <Card title={t('form.title')}>
        <Controller
          control={control}
          name="name"
          render={({ field: { onChange, value } }) => (
            <TextInput
              placeholder={t('form.name')}
              value={value}
              onChangeText={onChange}
              className="mb-1 rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
            />
          )}
        />
        {errors.name && (
          <Text className="mb-2 text-xs text-red-500">{t('form.nameErr')}</Text>
        )}
        <Controller
          control={control}
          name="email"
          render={({ field: { onChange, value } }) => (
            <TextInput
              placeholder={t('form.email')}
              value={value}
              onChangeText={onChange}
              autoCapitalize="none"
              keyboardType="email-address"
              className="mb-1 rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
            />
          )}
        />
        {errors.email && (
          <Text className="mb-2 text-xs text-red-500">{t('form.emailErr')}</Text>
        )}
        <View className="mt-2">
          <Btn label={t('form.submit')} onPress={handleSubmit(onSubmit)} />
        </View>
        {!!formMsg && (
          <Text className="mt-2 text-sm font-semibold text-green-600">{formMsg}</Text>
        )}
      </Card>

      {/* Native integrations status */}
      <Card title={t('native')}>
        <Text className="text-sm text-slate-700">🔥 Firebase: {fbStatus}</Text>
        <Text className="mt-1 text-sm text-slate-700">
          📊 Dynatrace: {dynatraceLinked ? 'linked' : 'missing'}
        </Text>
        <Text className="mt-1 text-sm text-slate-700">
          🧩 Brownfield: {brownfieldLinked ? 'linked' : 'missing'}
        </Text>
        <View className="mt-3">
          <Btn label={t('browser')} onPress={openBrowser} />
        </View>
      </Card>

      <View className="mt-1">
        <Btn label={t('details')} onPress={() => nav.openDetails()} />
      </View>
    </ScrollView>
  );
}
