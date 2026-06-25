module.exports = {
  presets: [
    ['module:@react-native/babel-preset'],
    'nativewind/babel',
  ],
  plugins: [
    // Required by zod v4 (uses `export * as ns from`).
    '@babel/plugin-transform-export-namespace-from',
    [
      'module:react-native-dotenv',
      {
        envName: 'APP_ENV',
        moduleName: '@env',
        path: '.env',
        safe: false,
        allowUndefined: true,
      },
    ],
    // react-native-worklets/plugin must be listed LAST (required by Reanimated 4).
    'react-native-worklets/plugin',
  ],
};
