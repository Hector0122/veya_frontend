// Varias libs de RN (navegación, gesture-handler, etc.) se publican como ESM
// y necesitan pasar por Babel en tests; por default el preset solo transforma
// react-native/@react-native.
const modulesToTransform = [
  '(jest-)?react-native',
  '@react-native(-community)?',
  '@react-navigation',
  'react-native-gesture-handler',
  'react-native-screens',
  'react-native-safe-area-context',
  'react-native-toast-message',
  'react-native-vector-icons',
  'react-native-reanimated',
  'react-native-worklets',
  '@react-native-async-storage',
].join('|');

module.exports = {
  preset: '@react-native/jest-preset',
  // pnpm guarda todo bajo node_modules/.pnpm/; hay que dejarlo pasar o se ignora todo.
  transformIgnorePatterns: [`node_modules/(?!(\\.pnpm|${modulesToTransform})/)`],
  setupFiles: ['react-native-gesture-handler/jestSetup'],
  // worker/ (Cloudflare Worker) y web/ (PWA) son otros paquetes con sus propios tests en vitest.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/worker/', '<rootDir>/web/'],
  modulePathIgnorePatterns: ['<rootDir>/worker/', '<rootDir>/web/'],
  // Reanimated/Worklets necesitan el módulo nativo; en tests van sus mocks oficiales.
  moduleNameMapper: {
    '^react-native-reanimated$': 'react-native-reanimated/mock',
    '^react-native-worklets$': 'react-native-worklets/src/mock',
  },
};
