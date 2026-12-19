import {mount} from 'svelte';
// 思源宋体 (Noto Serif SC, OFL 1.1), bundled: the build copies its files beside the app; never loaded from the network.
import '@fontsource-variable/source-serif-4';
import '@fontsource-variable/noto-serif-sc';
import '@fontsource-variable/noto-sans-sc';
import '@fontsource-variable/inter';
import './styles/tokens.css';
import './styles/base.css';
import App from './App.svelte';

mount(App,{target:document.getElementById('app')!});
