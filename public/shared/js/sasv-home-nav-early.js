/**
 * Early HOME binder. Include BEFORE the page's own module script:
 *   <script type="module" src="./js/sasv-home-nav-early.js" data-sasv-home-early></script>
 * Optional `data-home-target="index.html"` keeps an Electron root page's historical relative destination.
 * Imports only platform.js + sasv-home-nav.js so HOME works while data, auth, PDF or access checks are pending/failed.
 */
import { installHomeNavigation } from "./sasv-home-nav.js";
const tag = document.querySelector("script[data-sasv-home-early]");
installHomeNavigation({ target: tag?.getAttribute("data-home-target") || undefined });
