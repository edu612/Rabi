import type { ComponentProps, ComponentType, Dispatch, RefObject, SetStateAction } from "react";
import { motion } from "framer-motion";
import { Pause, Play, RotateCcw } from "lucide-react";
import type { useGoogleCalendar } from "../hooks/useGoogleCalendar";
import type { useReminders } from "../hooks/useReminders";
import { t, useTranslation } from "../i18n";
import { Calendar } from "./Calendar";
import { CalendarAgenda, appointmentsForDay } from "./CalendarAgenda";
import { RemindersPanel } from "./RemindersPanel";

interface CalendarTimerPanelProps {
	calendar: {
		calendarMondayFirst: boolean;
		calendarMonth: Date;
		setCalendarMonth: (month: Date) => void;
		agendaDay: number | undefined;
		setAgendaDay: (day: number | undefined) => void;
		calendarEventDays: ComponentProps<typeof Calendar>["eventDays"];
		settingsGoogleCalendarEnabled: boolean;
		googleCalendar: ReturnType<typeof useGoogleCalendar>;
	};
	timer: {
		timerState: string;
		isEditingTimer: boolean;
		isTimerFinished: boolean;
		timerEndTime: string | null;
		timerEditValid: boolean;
		isTimerRunning: boolean;
		beginTimerEdit: () => void;
		minuteDigitItems: { digit: string; key: string }[];
		secondDigitItems: { digit: string; key: string }[];
		RollDigit: ComponentType<{ value: string; compact?: boolean }>;
		clockCompact: boolean;
		timerInputRef: RefObject<HTMLInputElement | null>;
		timerEditDigits: string;
		setTimerEditDigits: (digits: string) => void;
		commitTimerEdit: (start: boolean) => void;
		timerEditActiveRef: RefObject<boolean>;
		setIsEditingTimer: (editing: boolean) => void;
		handlePrimaryTimerAction: () => void;
		primaryTimerLabel: string;
		resetTimer: () => void;
		timerSeconds: number;
		startTimer: (duration: number) => void;
		lastDurationSeconds: number;
	};
	reminders: ReturnType<typeof useReminders>;
	remindersOpen: boolean;
	setRemindersOpen: Dispatch<SetStateAction<boolean>>;
	setNotchPinned: (pinned: boolean) => void;
}

export function CalendarTimerPanel({ calendar, timer, reminders, remindersOpen, setRemindersOpen, setNotchPinned }: CalendarTimerPanelProps) {
	useTranslation();
	const { calendarMondayFirst, calendarMonth, setCalendarMonth, agendaDay, setAgendaDay, calendarEventDays,
		settingsGoogleCalendarEnabled, googleCalendar } = calendar;
	const { timerState, isEditingTimer, isTimerFinished, timerEndTime, timerEditValid, beginTimerEdit, isTimerRunning,
		minuteDigitItems, secondDigitItems, RollDigit, clockCompact, timerInputRef, timerEditDigits, setTimerEditDigits,
		commitTimerEdit, timerEditActiveRef, setIsEditingTimer, handlePrimaryTimerAction, primaryTimerLabel, resetTimer,
		timerSeconds, startTimer, lastDurationSeconds } = timer;
	return (
	<motion.div
		className={`calendar-timer-content split-view ${remindersOpen ? "is-reminders-open" : ""}`}
		onClick={(e) =>
			e.stopPropagation()
		} /* Block mode switches when clicking inside */
		initial={{ opacity: 0 }}
		animate={{ opacity: 1 }}
		exit={{ opacity: 0, filter: "blur(4px)", transition: { duration: 0.1 } }}
		transition={{ type: "spring", stiffness: 400, damping: 30 }}
	>
		<div className="calendar-column">
			<Calendar
				mondayFirst={calendarMondayFirst}
				month={calendarMonth}
				onMonthChange={(month) => { setCalendarMonth(month); setAgendaDay(undefined); }}
				selectedDay={agendaDay}
				eventDays={calendarEventDays}
				onSelectDay={settingsGoogleCalendarEnabled && (googleCalendar.connected || googleCalendar.failed) ? (day) => {
					setRemindersOpen(false);
					setAgendaDay(day);
				} : undefined}
			/>
		</div>

		<div className="timer-column">
		{settingsGoogleCalendarEnabled && agendaDay !== undefined && (googleCalendar.connected || googleCalendar.failed) ? (
			<CalendarAgenda day={new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), agendaDay)}
				appointments={appointmentsForDay(googleCalendar.appointments, new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), agendaDay))}
				busy={googleCalendar.busy} failed={googleCalendar.failed}
				onRefresh={() => void googleCalendar.reload(true)} onBack={() => setAgendaDay(undefined)} />
		) : <div className={`timer-section-new state-${timerState}`}>
				<div className="timer-main">
					<div className="timer-status">
						{isEditingTimer
							? t("ui.app.typeToSetDuration")
							: isTimerFinished
								? t("notch.calendar.timesUp")
								: timerEndTime
									? t(
											timerState === "paused"
												? "notch.calendar.pausedEndsAt"
												: "notch.calendar.endsAt",
											{ time: timerEndTime }
										)
									: t("notch.calendar.clickToEdit")}
					</div>

					<div className={`timer-clock-row ${isEditingTimer ? "editing" : ""}`}>
						<div
							className={`timer-clock ${isEditingTimer && !timerEditValid ? "invalid" : ""}`}
							onClick={beginTimerEdit}
							title={
								isTimerRunning
									? undefined
									: t("notch.calendar.clickToSetDuration")
							}
						>
							{minuteDigitItems.map(({ digit, key }) => (
								<RollDigit key={key} value={digit} compact={clockCompact} />
							))}
							<span className="timer-colon">:</span>
							{secondDigitItems.map(({ digit, key }) => (
								<RollDigit key={key} value={digit} compact={clockCompact} />
							))}
						</div>
						<span className="timer-edit-underline" aria-hidden="true" />
						{isEditingTimer && (
							<input
								ref={timerInputRef}
								className="timer-edit-input"
								type="text"
								inputMode="numeric"
								aria-label={t(
									"ui.app.setTimerDurationAsMinutesAndSecondsForExample1230"
								)}
								maxLength={5}
								aria-invalid={!timerEditValid}
								value={timerEditDigits}
								onChange={(e) =>
									setTimerEditDigits(
										e.target.value.replace(/\D/g, "").slice(0, 5)
									)
								}
								onKeyDown={(e) => {
									if (e.key === "Enter") commitTimerEdit(true);
									if (e.key === "Escape") {
										timerEditActiveRef.current = false;
										setIsEditingTimer(false);
									}
								}}
								onBlur={() => commitTimerEdit(false)}
								onWheel={(e) => e.stopPropagation()}
							/>
						)}
					</div>
				</div>

				<div className="timer-controls-row">
					<span className="timer-controls-spacer" aria-hidden="true" />
					<button
						onClick={handlePrimaryTimerAction}
						onMouseDown={(e) => e.preventDefault()}
						className="timer-btn-play"
						title={primaryTimerLabel}
					>
						{isTimerRunning ? (
							<Pause size={14} strokeWidth={2} fill="currentColor" />
						) : (
							<Play size={14} strokeWidth={2} fill="currentColor" />
						)}
						<span>{primaryTimerLabel}</span>
					</button>
					<button
						onClick={resetTimer}
						className="timer-btn-reset"
						disabled={timerSeconds === 0 && !isTimerFinished}
						title={t("notch.calendar.reset")}
					>
						<RotateCcw size={14} strokeWidth={2.5} />
					</button>
				</div>

				<div className="timer-preset-group">
					{[5, 15, 25, 50].map((mins) => (
						<button
							key={mins}
							onClick={() => startTimer(mins * 60)}
							className={`timer-preset-segment ${lastDurationSeconds === mins * 60 && !isTimerFinished ? "active" : ""}`}
						>
							{t("notch.calendar.presetMinutes", { count: mins })}
						</button>
					))}
				</div>
			</div>}
		</div>
		<RemindersPanel
			reminders={reminders}
			expanded={remindersOpen}
			onToggle={() => setRemindersOpen((open) => !open)}
			onPinChange={setNotchPinned}
		/>
	</motion.div>
	);
}
