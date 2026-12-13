<script lang="ts">
 import {statusWord,shortStatus,type StatusKind} from '../lib/status';
 let {kind,text,compact=false}:{kind:StatusKind;text?:string;compact?:boolean}=$props();
 // In a list's status column only the state itself fits ("解析失败", "建议更新"); the details stay in the
 // tooltip and in the row's own sub-line.
 const full=$derived(text||statusWord[kind]);
 // A progress count ("1/22") is the state itself, so it stays visible. The rest is kept for screen
 // readers (visually hidden) so the badge still reads as the whole sentence.
 const parts=$derived(full.split(' · '));
 const keep=$derived(/^\d+\/\d+$/.test(parts[1]||'')?2:1);
 const shown=$derived(!compact?full:keep===2?parts.slice(0,2).join(' · '):shortStatus(full));
 const hidden=$derived(!compact||shown===full?'':/^新增《/.test(full)?'（'+full+'）':' · '+parts.slice(keep).join(' · '));
</script>

<span class="badge {kind}" title={full}><span class="dot" aria-hidden="true"></span><span class="t">{shown}{#if hidden}{' '}<span class="more">{hidden.trimStart()}</span>{/if}</span></span>

<style>
 /* Read by screen readers and kept in the text, but takes no room (inline, so the text stays one line). */
 .more{display:inline-block;width:1px;height:1px;margin-left:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;vertical-align:top;}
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
