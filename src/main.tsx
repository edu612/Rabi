import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initI18n } from "./i18n";

localStorage.removeItem("bloom-whatsapp-alerts");
localStorage.removeItem("rabi-whatsapp-previews");
localStorage.removeItem("bloom-music-pinned-playlists");

initI18n();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
	<React.StrictMode>
		<App />
	</React.StrictMode>
);
