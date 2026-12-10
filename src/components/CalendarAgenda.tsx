import { CalendarDays, ChevronLeft, RefreshCw } from "lucide-react";
import { getLocale, t, useTranslation } from "../i18n";
import type { CalendarAppointment } from "../googleCalendar";

export function appointmentsForDay(appointments: CalendarAppointment[], day: Date) {
	const start = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
	const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
	return appointments.filter((item) => item.start.getTime() < end &&
		Math.max(item.end.getTime(), item.start.getTime() + 1) > start);
}

export function CalendarAgenda({ day, appointments, busy, failed, onRefresh, onBack }: {
	day: Date;
	appointments: CalendarAppointment[];
	busy: boolean;
	failed: boolean;
	onRefresh: () => void;
	onBack: () => void;
}) {
	useTranslation();
	const time = new Intl.DateTimeFormat(getLocale(), { hour: "numeric", minute: "2-digit" });
	return (
		<div className="rabi-agenda">
			<header>
				<button type="button" onClick={onBack} aria-label={t("workspace.back")} title={t("workspace.back")}><ChevronLeft size={15} /></button>
				<strong>{day.toLocaleDateString(getLocale(), { day: "numeric", month: "short" })}</strong>
				<button type="button" onClick={onRefresh} disabled={busy} aria-label={t("googleCalendar.refresh")} title={t("googleCalendar.refresh")}>
					<RefreshCw size={13} className={busy ? "rabi-agenda-spinning" : ""} />
				</button>
			</header>
			<div className="rabi-agenda-list">
				{appointments.map((event) => (
					<div key={event.id} className="rabi-agenda-event">
						<small>{event.allDay ? t("googleCalendar.allDay") : time.format(event.start)}</small>
						<strong title={event.title}>{event.title || t("googleCalendar.untitled")}</strong>
					</div>
				))}
				{!appointments.length && <p><CalendarDays size={19} />{t(busy ? "googleCalendar.loading" : "googleCalendar.empty")}</p>}
				{failed && <p role="status">{t("googleCalendar.refreshFailed")}</p>}
			</div>
		</div>
	);
}
