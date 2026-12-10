import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";

/** Keep the real surface visible while its walkthrough card is nearby. */
export function useOnboardingReveal() {
	const [revealed, setRevealed] = useState(false);
	useEffect(() => {
		const unlisten = listen<string>("onboarding-surface", ({ payload }) => {
			setRevealed(payload === "island");
		});
		return () => {
			void unlisten.then((stop) => stop());
		};
	}, []);
	return revealed;
}
