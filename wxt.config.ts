import { defineConfig } from 'wxt';

const icons = {
  16: 'icon/16.png',
  24: 'icon/24.png',
  32: 'icon/32.png',
  48: 'icon/48.png',
  128: 'icon/128.png',
};

export default defineConfig({
  srcDir: 'src',
  outDir: 'dist',
  browser: 'chrome',
  targetBrowsers: ['chrome'],
  manifestVersion: 3,
  modules: ['@wxt-dev/module-react'],
  manifest: {
    icons,
    action: { default_icon: icons },
    default_locale: 'en',
    name: '__MSG_extensionName__',
    short_name: '__MSG_extensionShortName__',
    description: '__MSG_extensionDescription__',
    permissions: ['activeTab', 'scripting', 'storage'],
  },
});
