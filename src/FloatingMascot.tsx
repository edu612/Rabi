import { useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { emitTo, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Mascot } from "./components/Mascot";
import { mascotPositionSetting, type MascotState } from "./mascot";
import "./FloatingMascot.css";

const DRAG_PX = 4;

function FloatingMascot() {
	const [state, setState] = useState<MascotState>({ mood: "calm", headphones: false });
	const [covered, setCovered] = useState(false);
	const [petted, setPetted] = useState(0);
	const press = useRef<{ x: number; y: number } | null>(null);
	const dragged = useRef(false);

	useEffect(() => {
		// Subscribe before asking, so the first answer cannot be missed.
		const unlisten = listen<MascotState>("mascot-state", ({ payload }) => setState(payload));
		void unlisten.then(() => emitTo("main", "mascot-ready"));
		return () => void unlisten.then((stop) => stop());
	}, []);

	useEffect(() => {
		const check = () => void invoke<boolean>("mascot_avoid_fullscreen").then(setCovered).catch(console.error);
		const interval = window.setInterval(check, 1500);
		return () => window.clearInterval(interval);
	}, []);

	// Windows owns the drag, so the page only sees the window move. Only moves
	// made by hand are saved; resizing and placing also move it.
	useEffect(() => {
		let timer = 0;
		const current = getCurrentWindow();
		const unlisten = current.onMoved(() => {
			if (!dragged.current) return;
			window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				dragged.current = false;
				void Promise.all([current.outerPosition(), current.outerSize()])
					.then(([at, size]) => invoke("save_setting", {
						key: mascotPositionSetting,
						value: `${Math.round(at.x + size.width / 2)},${at.y + size.height}`
					}))
					.catch(console.error);
			}, 500);
		});
		return () => {
			window.clearTimeout(timer);
			void unlisten.then((stop) => stop());
		};
	}, []);

	return (
		<div
			className="floating-mascot"
			onContextMenu={(event) => event.preventDefault()}
			onPointerDown={(event) => {
				if (event.button === 0) press.current = { x: event.clientX, y: event.clientY };
			}}
			onPointerMove={(event) => {
				const from = press.current;
				if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) < DRAG_PX) return;
				press.current = null;
				dragged.current = true;
				void getCurrentWindow().startDragging().catch(console.error);
			}}
			onPointerUp={() => {
				if (press.current) setPetted((count) => count + 1);
				press.current = null;
			}}
			onPointerLeave={() => { press.current = null; }}
		>
			<Mascot mood={state.mood} headphones={state.headphones} active={!covered} petted={petted} shadow />
			{petted > 0 && (
				<svg key={petted} className="mascot-heart" viewBox="0 0 24 22" aria-hidden="true">
					<path d="M12 21C-6 9 4-3 12 5c8-8 18 4 0 16z" fill="#ff5d7d" />
				</svg>
			)}
		</div>
	);
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(<FloatingMascot />);
