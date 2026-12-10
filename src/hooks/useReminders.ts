import { useEffect, useRef, useState } from "react";
import { parseReminder, type Reminder } from "../reminders";

const storageKey = "rabi-reminders";
const snoozeDelay = 5 * 60_000;

function loadReminders(): Reminder[] {
	try {
		const items: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
		return Array.isArray(items)
			? items.filter(
					(item): item is Reminder =>
						item &&
						typeof item.id === "string" &&
						typeof item.text === "string" &&
						Number.isFinite(item.dueAt) &&
						Number.isFinite(new Date(item.dueAt).getTime())
				)
			: [];
	} catch {
		return [];
	}
}

export function useReminders() {
	const [items, setItems] = useState(loadReminders);
	const current = useRef(items);
	const [now, setNow] = useState(Date.now);
	const sorted = [...items].sort((a, b) => a.dueAt - b.dueAt);
	const due = sorted.find((item) => item.dueAt <= now);
	const next = sorted.find((item) => item.dueAt > now);

	useEffect(() => {
		if (next === undefined) return;
		const wake = () => setNow(Date.now());
		// Recheck the clock after sleep and periodically while a reminder is pending.
		const timer = window.setTimeout(wake, Math.max(0, Math.min(30_000, next.dueAt - Date.now())));
		window.addEventListener("focus", wake);
		document.addEventListener("visibilitychange", wake);
		return () => {
			window.clearTimeout(timer);
			window.removeEventListener("focus", wake);
			document.removeEventListener("visibilitychange", wake);
		};
	}, [next, now]);

	function persist(updated: Reminder[]) {
		try {
			localStorage.setItem(storageKey, JSON.stringify(updated));
		} catch {
			return false;
		}
		current.current = updated;
		setItems(updated);
		setNow(Date.now());
		return true;
	}

	function schedule(text: string, dueAt: number) {
		if (!text.trim() || !Number.isFinite(dueAt) || dueAt <= Date.now()) return "format";
		return persist([...current.current, { id: crypto.randomUUID(), text: text.trim(), dueAt }]) ? null : "storage";
	}

	function add(input: string) {
		const parsed = parseReminder(input, new Date());
		return parsed ? schedule(parsed.text, parsed.dueAt) : "format";
	}

	return {
		items: sorted,
		due,
		next,
		add,
		schedule,
		complete: (id: string) => persist(current.current.filter((item) => item.id !== id)),
		snooze: (id: string) =>
			persist(
				current.current.map((item) =>
					item.id === id ? { ...item, dueAt: Date.now() + snoozeDelay } : item
				)
			)
	};
}
