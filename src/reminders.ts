export interface Reminder {
	id: string;
	text: string;
	dueAt: number;
}

export function parseReminder(input: string, now: Date): Pick<Reminder, "text" | "dueAt"> | null {
	const request = input.trim();
	const relative = request.match(
		/^(?:en|in)\s+(\d+)\s*(minutos?|minutes?|mins?|m|horas?|hours?|hrs?|h)\b[\s,;:]+(.+)$/iu
	);
	if (relative) {
		const amount = Number(relative[1]);
		const unit = /^[h]/i.test(relative[2]) ? 3_600_000 : 60_000;
		const dueAt = now.getTime() + amount * unit;
		return amount > 0 && Number.isFinite(new Date(dueAt).getTime())
			? { dueAt, text: relative[3].trim() }
			: null;
	}
	const absolute = request.match(
		/^(?:(hoy|mañana|today|tomorrow)\s+)?(?:(?:a\s+las?|at)\s+)?(\d{1,2}):(\d{2})[\s,;-]+(.+)$/iu
	);
	if (!absolute) return null;
	const [, day, hours, minutes, text] = absolute;
	if (Number(hours) > 23 || Number(minutes) > 59) return null;
	const time = new Date(now);
	if (/^(mañana|tomorrow)$/iu.test(day ?? "")) time.setDate(time.getDate() + 1);
	time.setHours(Number(hours), Number(minutes), 0, 0);
	if (time <= now && !day) time.setDate(time.getDate() + 1);
	return time > now ? { dueAt: time.getTime(), text: text.trim() } : null;
}
