import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

const resources = {
  en: {
    translation: {
      title: 'Library demo',
      subtitle: 'Every installed library, in one screen',
      langButton: 'Español',
      counter: 'Persisted counter (AsyncStorage)',
      increment: 'Increment',
      device: 'Device (react-native-device-info)',
      env: 'Env (react-native-dotenv)',
      query: 'Data fetch (TanStack Query)',
      loading: 'Loading…',
      animate: 'Tap the box (Gesture Handler + Reanimated)',
      form: {
        title: 'Form (react-hook-form + zod)',
        name: 'Name',
        email: 'Email',
        submit: 'Validate',
        ok: 'Looks valid ✅',
        nameErr: 'Name needs at least 2 characters',
        emailErr: 'Invalid email address',
      },
      browser: 'Open in-app browser',
      native: 'Native integrations',
      details: 'Go to details screen',
      funds: 'Go to funds loading',
      back: '← Back',
    },
  },
  es: {
    translation: {
      title: 'Demo de librerías',
      subtitle: 'Todas las librerías instaladas, en una pantalla',
      langButton: 'English',
      counter: 'Contador persistido (AsyncStorage)',
      increment: 'Incrementar',
      device: 'Dispositivo (react-native-device-info)',
      env: 'Entorno (react-native-dotenv)',
      query: 'Carga de datos (TanStack Query)',
      loading: 'Cargando…',
      animate: 'Toca la caja (Gesture Handler + Reanimated)',
      form: {
        title: 'Formulario (react-hook-form + zod)',
        name: 'Nombre',
        email: 'Correo',
        submit: 'Validar',
        ok: 'Parece válido ✅',
        nameErr: 'El nombre necesita al menos 2 caracteres',
        emailErr: 'Correo electrónico no válido',
      },
      browser: 'Abrir navegador integrado',
      native: 'Integraciones nativas',
      details: 'Ir a la pantalla de detalle',
      funds: 'Ir a carga de fondos',
      back: '← Volver',
    },
  },
};

i18n.use(initReactI18next).init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  compatibilityJSON: 'v4',
  interpolation: { escapeValue: false },
});

export default i18n;
