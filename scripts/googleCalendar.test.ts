import { expect, test } from "bun:test";
import { readCalendarMonth } from "../src/googleCalendar";

const month = new Date(2026, 11, 1);

function calendar(...lines: string[]) {
	return ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR"].join("\r\n");
}

test("a repeated Google event respects exclusions and moves", () => {
	const appointments = readCalendarMonth(calendar(
		"BEGIN:VEVENT",
		"UID:series",
		"DTSTART;VALUE=DATE:20261201",
		"RRULE:FREQ=DAILY;COUNT=4",
		"EXDATE;VALUE=DATE:20261202",
		"SUMMARY:Standup",
		"END:VEVENT",
		"BEGIN:VEVENT",
		"UID:series",
		"RECURRENCE-ID;VALUE=DATE:20261203",
		"DTSTART;VALUE=DATE:20261205",
		"SUMMARY:Moved standup",
		"END:VEVENT"
	), month);

	expect(appointments.map(({ start, title }) => [start.getDate(), title])).toEqual([
		[1, "Standup"], [4, "Standup"], [5, "Moved standup"]
	]);
});

test("all-day events keep their dates across month boundaries", () => {
	const [appointment] = readCalendarMonth(calendar(
		"BEGIN:VEVENT",
		"UID:all-day",
		"DTSTART;VALUE=DATE:20261130",
		"DTEND;VALUE=DATE:20261203",
		"SUMMARY:Conference",
		"END:VEVENT"
	), month);

	expect(appointment.allDay).toBe(true);
	expect(appointment.start).toEqual(new Date(2026, 10, 30));
	expect(appointment.end).toEqual(new Date(2026, 11, 3));
});
