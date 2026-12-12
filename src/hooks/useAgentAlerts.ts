import { useEffect, useReducer, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import {
	agentAlertReducer,
	agentSessions,
	EMPTY_ALERTS,
	MASCOT_AGENT_DELAY_MS,
	MASCOT_AGENT_REVEAL_MS,
	shouldHoldSoleUnread,
	unreadSessions,
	type AgentAlert,
	type QueuedAlert
} from "../agentAlerts";
import { useSettingsSync } from "./useSettingsSync";

export function useAgentAlerts(mainWindow: boolean, blocked: boolean, hold = false, mascot = false) {
	const [enabled, setEnabled] = useState(
		() => localStorage.getItem("bloom-agent-alerts-enabled") !== "false"
	);
	const [state, dispatch] = useReducer(agentAlertReducer, EMPTY_ALERTS);
	const enabledRef = useRef(enabled);
	enabledRef.current = enabled;
	useSettingsSync({ "bloom-agent-alerts-enabled": setEnabled });
	useEffect(() => {
		if (!enabled) dispatch({ type: "clear" });
	}, [enabled]);
	useEffect(() => {
		if (!mainWindow) return;
		let disposed = false;
		const unlisten = listen<AgentAlert>("agent-alert", ({ payload }) => {
			if (!disposed && enabledRef.current)
				dispatch({ type: "receive", alert: payload, now: Date.now() });
		});
		return () => {
			disposed = true;
			void unlisten.then((fn) => fn());
		};
	}, [mainWindow]);
	const hasEntries = state.entries.length > 0;
	const liveSessionCount = state.entries.reduce(
		(count, entry) => count + (entry.ended ? 0 : 1),
		0
	);
	useEffect(() => {
		if (!hasEntries) return;
		const timer = setInterval(() => dispatch({ type: "prune", now: Date.now() }), 30_000);
		return () => clearInterval(timer);
	}, [hasEntries]);
	useEffect(() => {
		if (!mainWindow || !enabled || blocked || !hasEntries || state.active) return;
		let disposed = false;
		let checking = false;
		const present = async () => {
			if (checking) return;
			checking = true;
			try {
				const quiet = await invoke<boolean>("agent_alerts_quiet");
				if (!disposed && !quiet) dispatch({ type: "present", now: Date.now() });
			} catch {
				/* Retry while the app starts up. */
			} finally {
				checking = false;
			}
		};
		void present();
		const timer = setInterval(() => void present(), 2000);
		return () => {
			disposed = true;
			clearInterval(timer);
		};
	}, [mainWindow, enabled, blocked, hasEntries, state.active]);
	useEffect(() => {
		// An expanded live activity owns the pill until the user collapses it.
		const soleUnread = shouldHoldSoleUnread(state.entries, state.active);
		// A single unfinished session stays in the pill instead of moving into
		// the side bubble. Focusing its row acknowledges it and releases the pill.
		if (
			!state.active ||
			state.active.kind === "working" ||
			blocked ||
			hold ||
			soleUnread
		)
			return;
		const timer = setTimeout(
			() => dispatch({ type: "finish" }),
			state.active.kind === "attention" ? 8000 : 4000
		);
		return () => clearTimeout(timer);
	}, [state.active, liveSessionCount, blocked, hold]);
	const active = blocked ? null : state.active;
	const [expiredReveal, setExpiredReveal] = useState<QueuedAlert | null>(null);
	useEffect(() => {
		if (!active || hold) return;
		// A missing completion hook must not take over the island indefinitely.
		const duration = active.kind === "working"
			? MASCOT_AGENT_DELAY_MS + (mascot ? MASCOT_AGENT_REVEAL_MS : 0)
			: active.kind === "attention" ? 8_000 : 4_000;
		// Tool updates retain the starting time of the current turn.
		const anchor = active.kind === "working" ? active.started : active.received;
		const remaining = anchor + duration - Date.now();
		if (remaining <= 0) {
			setExpiredReveal(active);
			return;
		}
		setExpiredReveal(null);
		const timer = window.setTimeout(() => setExpiredReveal(active), remaining);
		return () => window.clearTimeout(timer);
	}, [active, hold, mascot]);
	const sessions = agentSessions(state.entries);
	const unread = unreadSessions(state.entries);
	return {
		active,
		revealsIsland: active !== null && (hold || active !== expiredReveal),
		sessions,
		unread,
		dismiss: () => {
			if (state.active) dispatch({ type: "dismiss", entry: state.active });
		},
		focus: (entry: AgentAlert) => dispatch({ type: "focus", entry })
	};
}
