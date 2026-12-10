import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { CalendarAppointment } from "../googleCalendar";

export const googleCalendarPanelSetting = "bloom-notch-google-calendar-enabled";

type GoogleTime = { date: string | null; dateTime: string | null };
type GoogleEvent = { id: string; summary: string | null; start: GoogleTime | null; end: GoogleTime | null };

function eventDate(value: GoogleTime | null) {
	if (value?.date) {
		const [year, month, day] = value.date.split("-").map(Number);
		return new Date(year, month - 1, day);
	}
	return new Date(value?.dateTime ?? NaN);
}

export function useGoogleCalendar(active: boolean, month: Date) {
	const [connected, setConnected] = useState(false);
	const [appointments, setAppointments] = useState<CalendarAppointment[]>([]);
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	const [needsSignIn, setNeedsSignIn] = useState(false);
	const request = useRef(0);
	const start = new Date(month.getFullYear(), month.getMonth(), 1).toISOString();
	const end = new Date(month.getFullYear(), month.getMonth() + 1, 1).toISOString();
	const reload = useCallback(async (refresh = false) => {
		const id = ++request.current;
		setBusy(true);
		setFailed(false);
		setNeedsSignIn(false);
		try {
			const account = await invoke<GoogleEvent[] | null>("calendar_account_events", { start, end });
			if (account) {
				const events = account.flatMap((item) => {
					const start = eventDate(item.start);
					const end = eventDate(item.end);
					return Number.isFinite(start.getTime()) ? [{
						id: item.id, title: item.summary?.trim() ?? "", start,
						end: Number.isFinite(end.getTime()) ? end : start, allDay: !!item.start?.date
					}] : [];
				});
				if (id === request.current) { setConnected(true); setAppointments(events); }
			} else {
				const feed = await invoke<string | null>("calendar_feed", { refresh });
				const events = feed ? (await import("../googleCalendar")).readCalendarMonth(feed, new Date(start)) : [];
				if (id === request.current) { setConnected(!!feed); setAppointments(events); }
			}
		} catch (error) {
			if (id === request.current) {
				setFailed(true);
				setNeedsSignIn(error === "reconnect");
			}
		} finally {
			if (id === request.current) setBusy(false);
		}
	}, [start, end]);

	useEffect(() => {
		if (!active) { setBusy(false); setAppointments([]); return; }
		void reload();
		const listener = listen("google-calendar-changed", () => void reload());
		const timer = window.setInterval(() => void reload(), 600_000);
		return () => {
			request.current++;
			window.clearInterval(timer);
			void listener.then((dispose) => dispose()).catch(console.error);
		};
	}, [active, reload]);

	return { appointments, connected, busy, failed, needsSignIn, reload };
}
