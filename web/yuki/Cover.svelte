<script lang="ts">
 let {id}:{id:string}=$props();
 import {store} from '../src/lib/store.svelte';
 // 按创建顺序轮换封面。搜索、重命名、切换页面均不改变对应关系。
 const cover=$derived.by(()=>{
  const ordered=store.courses.slice().sort((a,b)=>(a.created||'').localeCompare(b.created||'')||a.id.localeCompare(b.id));
  return Math.max(0,ordered.findIndex(c=>c.id===id))%5;
 });
</script>
<svg class={'cover c'+cover} aria-hidden="true" viewBox="0 0 52 66" fill="none">
 <rect width="52" height="66" rx="4" fill="var(--sky)"/>
 {#if cover===0||cover===3}
  <circle cx="34" cy="23" r="10" fill="var(--sun)"/>
  <path d="M0 41 25 24 40 35 52 30V64H0Z" fill="var(--mid)"/>
  <path d="M0 50 22 41 34 42 52 34V64H0Z" fill="var(--dark)"/>
  <path d="M0 53 29 47 52 52V64H0Z" fill="var(--mid)"/>
  <path d="M12 18q4-1 5 2 1-3 5-3m-5-4q3 0 4 2 1-3 5-3" stroke="var(--dark)"/>
 {:else if cover===1||cover===4}
  <circle cx="26" cy="33" r="17" stroke="var(--sun)"/>
  <circle cx="26" cy="33" r="13" stroke="var(--sun)" opacity=".6"/>
  <circle cx="26" cy="33" r="7" fill="var(--sun)"/>
  <path d="M0 2h52v8H0zm0 51q23-20 52-11v22H0Z" fill="var(--mid)"/>
  <path d="M0 43q18 13 52 5v16H0Z" fill="var(--dark)"/>
 {:else}
  <circle cx="20" cy="25" r="12" fill="var(--sun)"/>
  <path d="M0 35Q17 43 52 26V64H0Z" fill="var(--mid)"/>
  <path d="M0 47Q18 36 52 44V64H0Z" fill="var(--dark)"/>
  <path d="M9 52Q29 43 52 48M9 56Q29 47 52 52" stroke="var(--sun)" opacity=".6"/>
 {/if}
 <path d="M3 1v63M7 1v63" stroke="var(--dark)" stroke-width="2" opacity=".36"/>
 <path d="M5 1v63" stroke="var(--sun)" opacity=".5"/>
 <path d="M52 62H5q-3 0-3 2h49" stroke="var(--paper-50)" stroke-width="2"/>
</svg>
<style>
 .cover{width:var(--cover,46px);flex:none;box-shadow:var(--shadow-cover);border-radius:3px 5px 5px 3px}
 .c0{--sky:#bec6ed;--mid:#8587bb;--dark:#4f527f;--sun:#fff4d4}
 .c1{--sky:#d1dfce;--mid:#87aba1;--dark:#396769;--sun:#fff7db}
 .c2{--sky:#f1c9a6;--mid:#d9906e;--dark:#924d49;--sun:#fff2d4}
 .c3{--sky:#b9d9ed;--mid:#7fa7c2;--dark:#3f5b85;--sun:#fff5e4}
 .c4{--sky:#c4abc6;--mid:#975e80;--dark:#633e5d;--sun:#fff0dc}
</style>
