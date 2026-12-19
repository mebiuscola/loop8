<script lang="ts">
 import Entry from '../../src/components/concepts/ConceptEntry.svelte';
 let {entryId}:{entryId:string}=$props();
 let compact=$state(false);
</script>

<div class="y-entry" class:compact>
 <label class="y-density">
  <input type="checkbox" role="switch" bind:checked={compact}/>仅看出处
 </label>
 <Entry {entryId}/>
</div>
