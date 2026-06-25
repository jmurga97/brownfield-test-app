/**
 * @format
 */

import 'react-native-gesture-handler';
import { AppRegistry } from 'react-native';
import { name as appName } from './app.json';

// Cohesive app (react-navigation) — used for standalone development/testing.
import App from './App';
// Standalone brownfield surfaces — orchestrated natively by the host.
import ScreenA from './src/app/ScreenA';
import ScreenB from './src/app/ScreenB';

AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerComponent('ScreenA', () => ScreenA);
AppRegistry.registerComponent('ScreenB', () => ScreenB);
