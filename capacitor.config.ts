import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.pixelengine.studio',
  appName: 'Pixel Studio Pictures',
  webDir: 'dist',
  android: {
    backgroundColor: '#070709',
    allowMixedContent: true,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
