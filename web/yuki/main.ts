import {mount} from 'svelte';
import '../src/styles/tokens.css';
import '../src/styles/base.css';
import './theme.css';
import './tools/tools.css';
import App from './App.svelte';

mount(App,{target:document.getElementById('app')!});
