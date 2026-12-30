import type { ForgeConfig } from '@electron-forge/shared-types';
import { VitePlugin } from '@electron-forge/plugin-vite';
import path from 'node:path';

const config: ForgeConfig = {
  publishers: [
    {
      name: '@electron-forge/publisher-github',
      config: {
        repository: {
          owner: 'john-need',
          name: 'gmc-shelters',
        },
        prerelease: false,
        draft: true,
      },
    },
  ],
  packagerConfig: {
    name: 'GMC Shelters',
    appBundleId: 'tech.inulabs.gmc-shelters',
    extendInfo: {
      CFBundleDisplayName: 'GMC Shelters',
      CFBundleName: 'GMC Shelters',
    },
    icon: path.join(__dirname, 'assets', 'icon'),
    extraResource: [path.join(__dirname, 'assets', 'gmc-btv-logo.png')],
    ignore: (file) => {
      if (!file) return false;
      if (/^\/\.vite($|\/)/.test(file)) return false;
      if (/^\/node_modules($|\/)/.test(file)) return false;
      if (file === '/package.json') return false;
      return true;
    },
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-dmg',
      config: {
        format: 'ULFO',
      },
      platforms: ['darwin'],
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ['linux', 'win32'],
    },
  ],
  plugins: [
    new VitePlugin({
      build: [
        {
          entry: 'src/main/index.ts',
          config: 'vite.main.config.ts',
          target: 'main',
        },
        {
          entry: 'src/main/preload.ts',
          config: 'vite.preload.config.ts',
          target: 'preload',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'vite.renderer.config.ts',
        },
      ],
    }),
  ],
};

export default config;
