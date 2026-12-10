export interface MediaInfo {
	session_id?: number | null;
	title: string;
	artist: string;
	is_playing: boolean;
	has_media: boolean;
	artwork?: string[] | null;
	position_ms?: number;
	duration_ms?: number;
	seek_enabled?: boolean;
	position_updated_at?: number;
	play_pause_enabled?: boolean;
	next_enabled?: boolean;
	previous_enabled?: boolean;
}

export function artworkTransition(reducedMotion: boolean | null) {
	const move = !reducedMotion;
	return {
		initial: { opacity: 0, scale: move ? 1.12 : 1, x: move ? 5 : 0 },
		animate: { opacity: 1, scale: 1, x: 0 },
		exit: { opacity: 0, scale: move ? 0.94 : 1, x: move ? -4 : 0 },
		transition: { duration: move ? 0.32 : 0, ease: [0.22, 1, 0.36, 1] as const }
	};
}

