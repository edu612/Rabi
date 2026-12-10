import ICAL from "ical.js";

export type CalendarAppointment = {
	id: string;
	title: string;
	start: Date;
	end: Date;
	allDay: boolean;
	description?: string;
	descriptionIsHtml?: boolean;
	location?: string;
	meetUrl?: string;
};

function localDate(time: ICAL.Time): Date {
	return time.isDate ? new Date(time.year, time.month - 1, time.day) : time.toJSDate();
}

export function readCalendarMonth(feed: string, month: Date): CalendarAppointment[] {
	return readCalendarRange(feed, new Date(month.getFullYear(), month.getMonth(), 1),
		new Date(month.getFullYear(), month.getMonth() + 1, 1));
}

export function readCalendarRange(feed: string, first: Date, last: Date): CalendarAppointment[] {
	const calendar = new ICAL.Component(ICAL.parse(feed));
	for (const zone of calendar.getAllSubcomponents("vtimezone")) {
		const timezone = new ICAL.Timezone({ component: zone });
		if (timezone.tzid) ICAL.TimezoneService.register(timezone);
	}
	const entries = calendar.getAllSubcomponents("vevent");
	const results = new Map<string, CalendarAppointment>();
	const append = (event: ICAL.Event, startTime: ICAL.Time, endTime: ICAL.Time) => {
		if (event.component.getFirstPropertyValue("status") === "CANCELLED") return;
		const start = localDate(startTime);
		const end = localDate(endTime);
		if (start >= last || Math.max(start.getTime() + 1, end.getTime()) <= first.getTime()) return;
		const id = event.uid + "/" + start.getTime();
		results.set(id, {
			id, title: event.summary?.trim() ?? "", start, end, allDay: startTime.isDate,
			location: event.location?.trim(), description: event.description?.trim(),
			meetUrl: event.component.getFirstPropertyValue("url")?.toString()
		});
	};
	const exceptions = new Map<string, ICAL.Component[]>();
	for (const entry of entries) {
		const uid = entry.getFirstPropertyValue("uid");
		if (typeof uid !== "string" || !entry.hasProperty("recurrence-id")) continue;
		const existing = exceptions.get(uid);
		if (existing) existing.push(entry);
		else exceptions.set(uid, [entry]);
	}
	for (const entry of entries) {
		if (entry.getFirstPropertyValue("status") === "CANCELLED" || !entry.hasProperty("dtstart")) continue;
		try {
			const uid = entry.getFirstPropertyValue("uid");
			if (typeof uid !== "string") continue;
			const event = new ICAL.Event(entry, { exceptions: entry.hasProperty("recurrence-id") ? [] : exceptions.get(uid) ?? [] });
			if (event.isRecurrenceException() || !event.isRecurring()) {
				append(event, event.startDate, event.endDate);
				continue;
			}
			const iterator = event.iterator();
			for (let index = 0; index < 20_000; index++) {
				const time = iterator.next();
				if (!time || localDate(time) >= last) break;
				const occurrence = event.getOccurrenceDetails(time);
				append(occurrence.item, occurrence.startDate, occurrence.endDate);
				if (results.size >= 1500) break;
			}
		} catch {
			// One malformed event should not hide the rest of the calendar.
		}
		if (results.size >= 1500) break;
	}
	return [...results.values()].sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime());
}
