import { THEME_STORAGE_KEY } from "@/lib/theme/constants"

/** Inline bootstrap script: align localStorage with SSR theme cookie before React hydrates. */
export const THEME_STORAGE_SYNC_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|;\\s*)${THEME_STORAGE_KEY}=([^;]*)/);if(!m)return;var v=decodeURIComponent(m[1]);if(v==="dark"||v==="light"){localStorage.setItem("${THEME_STORAGE_KEY}",v)}}catch(e){}})();`
