import { defineConfig } from 'vite';
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const characterFiles = ['protagonist.glb', 'eli-turner.glb', 'mara-quinn.glb', 'jonah-reed.glb']
  .filter(file => existsSync(resolve('public/assets/characters', file)));
const shippingAssets = [
  ...characterFiles.map(file => `assets/characters/${file}`),
  'assets/environment/bellweather-harbor-v6.glb',
  'assets/environment/bellweather-dusk.hdr'
];
const portalArt = 'assets/portal/bellweather-plate.png';

export default defineConfig(({ command }) => {
  let assetBase = '/english-beta/world-game/';
  return {
    base: '/english-beta/world-game/',
    define: { 'import.meta.env.WORLD_GAME_CHARACTER_FILES': JSON.stringify(characterFiles) },
    publicDir: command === 'build' ? false : 'public',
    plugins: [{
      name: 'shipping-assets',
      configResolved(config) { assetBase = config.base; },
      transformIndexHtml(_html, context) {
        if (command !== 'build') return [];
        const dynamicChunks = Object.values(context.bundle || {}).flatMap(item =>
          item.type === 'chunk' && item.isDynamicEntry ? [item.fileName] : []);
        return [...shippingAssets.map(file => ({ file, name: 'world-scene-asset' })),
          ...dynamicChunks.map(file => ({ file, name: 'world-scene-module' }))].map(({ file, name }) => ({
            tag: 'meta', attrs: { name, content: assetBase + file }, injectTo: 'head' as const
          }));
      },
      closeBundle() {
        if (command !== 'build') return;
        for (const asset of shippingAssets) {
          const target = resolve('dist', asset);
          mkdirSync(dirname(target), { recursive: true });
          copyFileSync(resolve('public', asset), target);
        }
        const portalTarget = resolve('dist', portalArt);
        mkdirSync(dirname(portalTarget), { recursive: true });
        copyFileSync(resolve('../img/grimoire/bellweather-plate.png'), portalTarget);
      }
    }],
    build: {
      commonjsOptions: { include: [/node_modules/, /shared/] },
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
      assetsDir: 'assets'
    },
    server: {
      fs: { strict: true }
    }
  };
});
