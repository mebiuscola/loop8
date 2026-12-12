// One floating layer at a time (card 028): opening a menu or a dialog closes the menu that was open.
let closeCurrent:(()=>void)|null=null;
export const layers={
 /** Registers a newly opened menu; closes the previous one. Returns a function to call when it closes. */
 openMenu(close:()=>void){if(closeCurrent&&closeCurrent!==close)closeCurrent();closeCurrent=close;return ()=>{if(closeCurrent===close)closeCurrent=null;};},
 /** Closes the open menu, if any (a dialog is opening). */
 closeMenus(){const c=closeCurrent;closeCurrent=null;c?.();},
};
