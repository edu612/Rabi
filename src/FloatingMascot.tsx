import { useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { emitTo, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Mascot } from "./components/Mascot";
import { mascotPositionSetting, timerAlarmDismissedEvent, type MascotState } from "./mascot";
import { initI18n, resolveLanguage, setLocale, t, useTranslation } from "./i18n";
import { useSettingsSync } from "./hooks/useSettingsSync";
import "./FloatingMascot.css";

const DRAG_PX = 4;

function FloatingMascot() {
	useTranslation();
	useSettingsSync({ "bloom-language": { set: (value) => setLocale(resolveLanguage(String(value))), defaultValue: "system" } });
	const [state, setState] = useState<MascotState>({
		mood: "calm", headphones: false, character: "rabbit", reducedMotion: false, timerGesture: false
	});
	const [covered, setCovered] = useState(false);
	const [petted, setPetted] = useState(0);
	const [feeding, setFeeding] = useState(0);
	const [settled, setSettled] = useState(false);
	const settleTimer = useRef(0);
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
		check();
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
				window.clearTimeout(settleTimer.current);
				settleTimer.current = window.setTimeout(() => setSettled(true), 1800);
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
			window.clearTimeout(settleTimer.current);
			void unlisten.then((stop) => stop());
		};
	}, []);

	useEffect(() => {
		if (!feeding) return;
		const timer = window.setTimeout(() => setFeeding(0), 1000);
		return () => window.clearTimeout(timer);
	}, [feeding]);
	const wake = () => {
		window.clearTimeout(settleTimer.current);
		setSettled(false);
	};
	const pet = () => {
		wake();
		setPetted((count) => count + 1);
	};
	const feed = () => {
		wake();
		setFeeding((count) => count + 1);
	};
	const dismissAlarm = () => void emitTo("main", timerAlarmDismissedEvent).catch(console.error);
	const mood = state.timerGesture ? "calm" : settled && state.mood === "calm" ? "sleeping" : state.mood;
	const label = t(state.timerGesture ? "mascot.dismissTimer" : "mascot.interact");

	return (
		<div
			className="floating-mascot"
			data-reduced-motion={state.reducedMotion}
			role="button"
			tabIndex={0}
			aria-label={label}
			title={label}
			onContextMenu={(event) => event.preventDefault()}
			onDoubleClick={() => { if (!state.timerGesture) feed(); }}
			onClick={() => { if (state.timerGesture) dismissAlarm(); }}
			onKeyDown={(event) => {
				if (event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
				event.preventDefault();
				if (state.timerGesture) dismissAlarm();
				else if (event.key === "Enter") feed();
				else pet();
			}}
			onPointerDown={(event) => {
				if (event.button !== 0 || state.timerGesture) return;
				wake();
				press.current = { x: event.clientX, y: event.clientY };
			}}
			onPointerMove={(event) => {
				const from = press.current;
				if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) < DRAG_PX) return;
				press.current = null;
				dragged.current = true;
				void getCurrentWindow().startDragging().catch((error) => {
					dragged.current = false;
					console.error(error);
				});
			}}
			onPointerUp={() => {
				if (press.current) pet();
				press.current = null;
			}}
			onPointerLeave={() => { press.current = null; }}
			onPointerCancel={() => { press.current = null; }}
		>
			<Mascot mood={mood} character={state.character} headphones={state.headphones} active={!covered}
				reducedMotion={state.reducedMotion} petted={petted} shadow cue={state.timerGesture ? "timer" : feeding ? "feed" : undefined}
				cueRevision={feeding} />
			{petted > 0 && (
				<svg key={petted} className="mascot-heart" viewBox="0 0 24 22" aria-hidden="true">
					<path d="M12 21C-6 9 4-3 12 5c8-8 18 4 0 16z" fill="#ff5d7d" />
				</svg>
			)}
		</div>
	);
}

initI18n();
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(<FloatingMascot />);
