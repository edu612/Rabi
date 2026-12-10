import { expect, test } from "bun:test";
import { parseReminder } from "../src/reminders";

test("reminder phrases preserve the title and calculate local times", () => {
	const now = new Date(2026, 11, 8, 23, 50);
	expect(parseReminder("En 20 minutos, revisar el horno", now)).toEqual({
		text: "revisar el horno",
		dueAt: new Date(2026, 11, 9, 0, 10).getTime()
	});
	expect(parseReminder("mañana a las 18:30, sacar la ropa", now)).toEqual({
		text: "sacar la ropa",
		dueAt: new Date(2026, 11, 9, 18, 30).getTime()
	});
	expect(parseReminder("18:30, sacar la ropa", now)?.dueAt).toBe(
		new Date(2026, 11, 9, 18, 30).getTime()
	);
});

test("invalid or already elapsed explicit times do not become reminders", () => {
	const now = new Date(2026, 11, 8, 23, 50);
	expect(parseReminder("hoy 18:30, llamada", now)).toBeNull();
	expect(parseReminder("mañana 25:00, llamada", now)).toBeNull();
	expect(parseReminder("en 0 horas, llamada", now)).toBeNull();
	expect(parseReminder("en 20 minutos", now)).toBeNull();
});
