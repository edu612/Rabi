import { expect, test } from "bun:test";
import { readCalendarMonth, readCalendarRange } from "../src/googleCalendar";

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

test("the seven-day agenda carries event details across New Year and excludes its end date", () => {
	const appointments = readCalendarRange(calendar(
		"BEGIN:VEVENT",
		"UID:planning",
		"DTSTART:20270102T110000",
		"DTEND:20270102T120000",
		"SUMMARY:Planning",
		"LOCATION:Room 3",
		"DESCRIPTION:Plan the release",
		"URL:https://meet.google.com/abc-defg-hij",
		"END:VEVENT",
		"BEGIN:VEVENT",
		"UID:out-of-range",
		"DTSTART;VALUE=DATE:20270105",
		"SUMMARY:Out of range",
		"END:VEVENT"
	), new Date(2026, 11, 29), new Date(2027, 0, 5));

	expect(appointments).toHaveLength(1);
	expect(appointments[0]).toMatchObject({
		title: "Planning", location: "Room 3", description: "Plan the release", meetUrl: "https://meet.google.com/abc-defg-hij"
	});
});
