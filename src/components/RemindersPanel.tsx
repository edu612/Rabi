import { useEffect, useRef, useState } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { ArrowLeft, Bell, Check, Clock3, Plus } from "lucide-react";
import { t, useTranslation } from "../i18n";
import type { Reminder } from "../reminders";
import type { useReminders } from "../hooks/useReminders";
import "./RemindersPanel.css";

type ReminderState = ReturnType<typeof useReminders>;

export function RemindersPanel({
	reminders,
	expanded,
	onToggle,
	onPinChange
}: {
	reminders: ReminderState;
	expanded: boolean;
	onToggle: () => void;
	onPinChange: (pinned: boolean) => void;
}) {
	const { locale } = useTranslation();
	const [draft, setDraft] = useState("");
	const [error, setError] = useState<"format" | "storage" | null>(null);
	const input = useRef<HTMLInputElement>(null);
	const dateFormat = new Intl.DateTimeFormat(locale, {
		weekday: "short",
		hour: "numeric",
		minute: "2-digit"
	});
	const timeFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });

	useEffect(() => {
		if (!expanded) return;
		return () => onPinChange(false);
	}, [expanded, onPinChange]);

	function focusInput() {
		onPinChange(true);
		void getCurrentWebviewWindow()
			.setFocus()
			.then(() => input.current?.focus())
			.catch(() => onPinChange(false));
	}

	if (!expanded) {
		const next = reminders.due ?? reminders.next;
		return (
			<button
				type="button"
				className="rabi-reminders-strip"
				onClick={onToggle}
				aria-label={t("reminders.open")}
			>
				<Bell size={14} aria-hidden="true" />
				<span className="rabi-reminders-next">{next?.text ?? t("reminders.title")}</span>
				{next && (
					<time dateTime={new Date(next.dueAt).toISOString()}>{timeFormat.format(next.dueAt)}</time>
				)}
				<Plus size={15} aria-hidden="true" />
			</button>
		);
	}

	return (
		<section
			className="rabi-reminders-panel"
			aria-label={t("reminders.title")}
			onWheel={(event) => event.stopPropagation()}
			onKeyDown={(event) => {
				if (event.key !== "Escape") return;
				event.stopPropagation();
				onToggle();
			}}
		>
			<header>
				<button
					type="button"
					onClick={onToggle}
					aria-label={t("reminders.backToCalendar")}
					title={t("reminders.backToCalendar")}
				>
					<ArrowLeft size={15} />
				</button>
				<strong>{t("reminders.title")}</strong>
			</header>
			<form
				onSubmit={(event) => {
					event.preventDefault();
					const result = reminders.add(draft);
					setError(result);
					if (!result) {
						setDraft("");
						input.current?.blur();
					}
				}}
			>
				<input
					ref={input}
					onPointerDown={focusInput}
					onFocus={() => onPinChange(true)}
					onBlur={() => onPinChange(false)}
					type="text"
					value={draft}
					onChange={(event) => {
						setDraft(event.target.value);
						setError(null);
					}}
					maxLength={240}
					placeholder={t("reminders.example")}
					aria-label={t("reminders.new")}
					aria-invalid={error === "format"}
				/>
				<button type="submit" disabled={!draft.trim()}>
					{t("reminders.add")}
				</button>
			</form>
			{error && (
				<p className="rabi-reminders-note" role="alert">
					{error === "format" ? t("reminders.invalid") : t("reminders.storageError")}
				</p>
			)}
			{reminders.items.length ? (
				<ul>
					{reminders.items.map((item) => (
						<li key={item.id}>
							<time dateTime={new Date(item.dueAt).toISOString()}>
								{dateFormat.format(item.dueAt)}
							</time>
							<span title={item.text}>{item.text}</span>
							<button
								type="button"
								aria-label={t("reminders.doneWithName", { name: item.text })}
								title={t("reminders.done")}
								onClick={() => setError(reminders.complete(item.id) ? null : "storage")}
							>
								<Check size={14} />
							</button>
						</li>
					))}
				</ul>
			) : (
				<p className="rabi-reminders-note">{t("reminders.empty")}</p>
			)}
		</section>
	);
}

export function ReminderAlert({
	item,
	onDone,
	onSnooze,
	leading
}: {
	item: Reminder;
	leading?: React.ReactNode;
	onDone: (id: string) => boolean;
	onSnooze: (id: string) => boolean;
}) {
	useTranslation();
	const [failed, setFailed] = useState(false);
	return (
		<>
			<div className="rabi-reminder-message" role="status">
				{leading ?? <Bell size={15} aria-hidden="true" />}
				<strong title={item.text}>{item.text}</strong>
			</div>
			<div className="rabi-reminder-actions">
				<button type="button" onClick={() => setFailed(!onSnooze(item.id))}>
					<Clock3 size={13} aria-hidden="true" />
					{t("reminders.snooze")}
				</button>
				<button type="button" onClick={() => setFailed(!onDone(item.id))}>
					<Check size={13} aria-hidden="true" />
					{t("reminders.done")}
				</button>
			</div>
			{failed && (
				<span className="rabi-reminders-note" role="alert">
					{t("reminders.storageError")}
				</span>
			)}
		</>
	);
}
