import {defineConfig} from 'vite';
import {svelte} from '@sveltejs/vite-plugin-svelte';
import {readFileSync} from 'node:fs';

const version=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8')).version;
export default defineConfig({
 root:'yuki',
 base:'/yuki/',
 plugins:[svelte()],
 define:{__APP_VERSION__:JSON.stringify(version)},
 build:{outDir:'../../public/yuki',emptyOutDir:true,assetsInlineLimit:0,modulePreload:{polyfill:false}},
});
