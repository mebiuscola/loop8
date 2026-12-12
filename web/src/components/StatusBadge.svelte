<script lang="ts">
 import {statusWord,type StatusKind} from '../lib/status';
 let {kind,text}:{kind:StatusKind;text?:string}=$props();
</script>

<span class="badge {kind}" title={text||statusWord[kind]}><span class="dot" aria-hidden="true"></span><span class="t">{text||statusWord[kind]}</span></span>

<style>
 .badge{display:inline-flex;align-items:center;gap:6px;max-width:100%;height:24px;padding:0 10px 0 8px;border-radius:var(--radius-pill);font-size:var(--text-xs);font-weight:var(--weight-bold);line-height:1;white-space:nowrap;}
 .dot{flex:none;width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.85;}
 .t{overflow:hidden;text-overflow:ellipsis;}
 .idle{color:var(--status-idle-fg);background:var(--status-idle-bg);}
 .running{color:var(--status-running-fg);background:var(--status-running-bg);}
 .stopped{color:var(--status-stopped-fg);background:var(--status-stopped-bg);}
 .failed{color:var(--status-failed-fg);background:var(--status-failed-bg);}
 .done{color:var(--status-done-fg);background:var(--status-done-bg);}
 .stale{color:var(--status-stale-fg);background:var(--status-stale-bg);}
</style>
