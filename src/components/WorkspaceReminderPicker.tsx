import { useState } from "react";
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { getLocale, t, useTranslation } from "../i18n";
import { calendarOffset } from "./Calendar";

export function WorkspaceReminderPicker({ initial, onSave, onCancel, onFocus, onBlur }: {
	initial: string;
	onSave: (due: number) => void;
	onCancel: () => void;
	onFocus: () => void;
	onBlur: () => void;
}) {
	useTranslation();
	const [day, setDay] = useState(() => new Date(initial));
	const [month, setMonth] = useState(() => new Date(day.getFullYear(), day.getMonth(), 1));
	const [hour, setHour] = useState(initial.slice(11, 13));
	const [minute, setMinute] = useState(initial.slice(14, 16));
	const today = new Date();
	const earliest = new Date(today.getFullYear(), today.getMonth(), 1);
	const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
	const year = month.getFullYear();
	const monthIndex = month.getMonth();
	const offset = calendarOffset(month, true);
	const days = new Date(year, monthIndex + 1, 0).getDate();
	const sameMonth = day.getFullYear() === year && day.getMonth() === monthIndex;
	const time = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(hour), Number(minute));
	const valid = !!hour && Number(hour) < 24 && !!minute && Number(minute) < 60 &&
		time.getHours() === Number(hour) && time.getMinutes() === Number(minute) && time.getTime() > Date.now();

	return (
		<form className="rabi-reminder-picker" onSubmit={(event) => {
			event.preventDefault();
			if (valid) onSave(time.getTime());
		}}>
			<header className="island-tool-heading">
				<button type="button" className="island-tool-icon" onClick={onCancel} aria-label={t("workspace.back")}><ArrowLeft size={15} /></button>
				<strong>{t("workspace.remind")}</strong>
			</header>
			<div className="rabi-reminder-month">
				<button type="button" className="island-tool-icon" disabled={month <= earliest} aria-label={t("ui.calendar.previousMonth")}
					onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><ChevronLeft size={15} /></button>
				<strong>{month.toLocaleDateString(getLocale(), { month: "long", year: "numeric" })}</strong>
				<button type="button" className="island-tool-icon" aria-label={t("ui.calendar.nextMonth")}
					onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><ChevronRight size={15} /></button>
			</div>
			<div className="rabi-reminder-calendar">
				{Array.from({ length: 7 }, (_, index) => (
					<small key={index}>{new Date(2024, 0, 1 + index).toLocaleDateString(getLocale(), { weekday: "narrow" })}</small>
				))}
				{Array.from({ length: offset }, (_, index) => <span key={`offset-${index}`} />)}
				{Array.from({ length: days }, (_, index) => {
					const date = new Date(year, monthIndex, index + 1);
					return <button type="button" key={index} disabled={date < midnight}
						aria-label={date.toLocaleDateString(getLocale(), { dateStyle: "full" })}
						aria-pressed={sameMonth && day.getDate() === index + 1} onClick={() => setDay(date)}>{index + 1}</button>;
				})}
			</div>
			<footer className="rabi-reminder-time">
				<span className="rabi-reminder-time-label"><CalendarDays size={14} />{t("workspace.reminderTime")}</span>
				<input aria-label={t("workspace.hour")} inputMode="numeric" maxLength={2} value={hour}
					onFocus={onFocus} onBlur={() => { if (hour) setHour(hour.padStart(2, "0")); onBlur(); }}
					onChange={(event) => setHour(event.target.value.replace(/\D/g, ""))} />
				<span>:</span>
				<input aria-label={t("workspace.minute")} inputMode="numeric" maxLength={2} value={minute}
					onFocus={onFocus} onBlur={() => { if (minute) setMinute(minute.padStart(2, "0")); onBlur(); }}
					onChange={(event) => setMinute(event.target.value.replace(/\D/g, ""))} />
				<button className="island-tool-primary" type="submit" disabled={!valid}>{t("workspace.save")}</button>
			</footer>
		</form>
	);
}
