import { useEffect, useRef, useState } from "react";
import type { CalendarAppointment } from "../googleCalendar";
import { calendarDay, useGoogleCalendar } from "./useGoogleCalendar";

export function useGoogleCalendarAlert(enabled: boolean, minutes: number, visible: boolean) {
	const active = enabled && minutes > 0;
	const [today, setToday] = useState(() => calendarDay(new Date()).getTime());
	const { appointments, connected, needsSignIn } = useGoogleCalendar(active, new Date(today), calendarDay(new Date(today), 2));
	const seen = useRef(new Map<string, number>());
	const [notice, setNotice] = useState<CalendarAppointment | null>(null);

	useEffect(() => {
		if (!active) return;
		let timer: number;
		const checkDay = () => {
			window.clearTimeout(timer);
			const now = new Date();
			setToday(calendarDay(now).getTime());
			timer = window.setTimeout(checkDay, Math.min(60_000, calendarDay(now, 1).getTime() - now.getTime()));
		};
		checkDay();
		window.addEventListener("focus", checkDay);
		return () => {
			window.clearTimeout(timer);
			window.removeEventListener("focus", checkDay);
		};
	}, [active]);

	useEffect(() => {
		if (!active || !connected || needsSignIn) {
			setNotice(null);
			return;
		}
		if (notice && !appointments.some((item) => item.id === notice.id && +item.start === +notice.start)) {
			setNotice(null);
			return;
		}
		if (!visible || notice) return;
		let timer: number;
		const check = () => {
			const now = Date.now();
			for (const [key, end] of seen.current) {
				if (end <= now) seen.current.delete(key);
			}
			const next = appointments.reduce<CalendarAppointment | undefined>((candidate, event) => {
				if (event.allDay || +event.start <= now || seen.current.has(`${event.id}/${+event.start}`)) return candidate;
				return !candidate || event.start < candidate.start ? event : candidate;
			}, undefined);
			if (!next) return;
			const delay = +next.start - now - minutes * 60_000;
			if (delay > 0) {
				timer = window.setTimeout(check, Math.min(60_000, delay));
			} else {
				seen.current.set(`${next.id}/${+next.start}`, +next.start);
				setNotice(next);
			}
		};
		check();
		return () => window.clearTimeout(timer);
	}, [active, appointments, connected, minutes, needsSignIn, notice, visible]);

	useEffect(() => {
		if (!notice) return;
		const timer = window.setTimeout(() => setNotice(null), 12_000);
		return () => window.clearTimeout(timer);
	}, [notice]);

	return {
		notice: active && connected && !needsSignIn && visible ? notice : null,
		dismiss: () => setNotice(null)
	};
}
