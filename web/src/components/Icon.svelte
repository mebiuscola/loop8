<script lang="ts">
 // Small line icons drawn inline so the build needs no icon font.
 let {name,size=18}:{name:'book'|'chevron-left'|'chevron-right'|'chevron-down'|'plus'|'gear'|'tasks'|'ask'|'close'|'external'|'note'|'link'|'loop'|'more'|'home'|'spark'|'panel'|'graph'|'search'|'play'|'pause'|'back10'|'fwd10'|'check'|'upload'|'calendar'|'question'|'text'|'slides'|'doc'|'mic'|'history';size?:number}=$props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
 {#if name==='question'}<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.3-2.5 3.9M12 17.2h.01"/>
 {:else if name==='text'}<path d="M5 6h14M5 10h14M5 14h10M5 18h7"/>
 {:else if name==='slides'}<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/>
 {:else if name==='doc'}<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>
 {:else if name==='mic'}<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>
 {:else if name==='history'}<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>
 {:else if name==='loop'}<path d="M12 12c-2-2.7-3.5-4-5.5-4a4 4 0 0 0 0 8c2 0 3.5-1.3 5.5-4s3.5-4 5.5-4a4 4 0 0 1 0 8c-2 0-3.5-1.3-5.5-4z"/>
 {:else if name==='more'}<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>
 {:else if name==='spark'}<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>
 {:else if name==='panel'}<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>
 {:else if name==='graph'}<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="8" r="2.5"/><circle cx="9" cy="18" r="2.5"/><path d="M8.3 7.1l7.4.6M7 8.3l1.4 7.3M16.3 9.9l-5.6 6.4"/>
 {:else if name==='home'}<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>
 {:else if name==='book'}<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/>
 {:else if name==='chevron-left'}<path d="m15 6-6 6 6 6"/>
 {:else if name==='chevron-right'}<path d="m9 6 6 6-6 6"/>
 {:else if name==='chevron-down'}<path d="m6 9 6 6 6-6"/>
 {:else if name==='plus'}<path d="M12 5v14M5 12h14"/>
 {:else if name==='gear'}<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>
 {:else if name==='tasks'}<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>
 {:else if name==='ask'}<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
 {:else if name==='play'}<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>
 {:else if name==='pause'}<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>
 {:else if name==='back10'}<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>
 {:else if name==='fwd10'}<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>
 {:else if name==='check'}<path d="m5 12.5 4.5 4.5L19 7.5"/>
 {:else if name==='calendar'}<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>
 {:else if name==='upload'}<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>
 {:else if name==='search'}<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>
 {:else if name==='link'}<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>
 {:else if name==='note'}<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>
 {:else if name==='close'}<path d="M18 6 6 18M6 6l12 12"/>
 {:else if name==='external'}<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
 {/if}
</svg>
