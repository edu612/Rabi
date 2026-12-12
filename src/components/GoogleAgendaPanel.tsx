import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { ArrowRight, Bell, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Copy, Link2, MapPin, RefreshCw, Settings2, Video } from "lucide-react";
import { getLocale, t, useTranslation } from "../i18n";
import { calendarAlertOptions, calendarDay, useGoogleCalendar } from "../hooks/useGoogleCalendar";
import { appointmentsForDay } from "./CalendarAgenda";
import type { CalendarAppointment } from "../googleCalendar";

type SignInState = "idle" | "working" | "client" | "account";
let signInState: SignInState = "idle";
const signInListeners = new Set<() => void>();
function setSignInState(next: SignInState) {
	signInState = next;
	signInListeners.forEach((notify) => notify());
}
function subscribeSignIn(notify: () => void) {
	signInListeners.add(notify);
	return () => { signInListeners.delete(notify); };
}
const readSignIn = () => signInState;

function plainDescription(event: CalendarAppointment) {
	if (!event.description || !event.descriptionIsHtml) return event.description;
	const template = document.createElement("template");
	template.innerHTML = event.description;
	template.content.querySelectorAll("script, style").forEach((node) => node.remove());
	template.content.querySelectorAll("p, div, li, br").forEach((node) => node.after("\n"));
	return template.content.textContent?.trim();
}

function googleMeetUrl(value: string | undefined): string | undefined {
	if (!value) return;
	try {
		const url = new URL(value);
		if (url.origin === "https://meet.google.com" && !url.username && !url.password) return url.href;
	} catch {
		// Older calendar feeds can include an invalid URL.
	}
}

export function GoogleAgendaPanel({ initialEvent, alertMinutes, onChangeAlertMinutes, timeFormat24h, onPinChange }: {
	initialEvent: CalendarAppointment | null;
	alertMinutes: number;
	onChangeAlertMinutes: (minutes: number) => Promise<void>;
	timeFormat24h: boolean;
	onPinChange: (pinned: boolean) => void;
}) {
	useTranslation();
	const [connected, setConnected] = useState<boolean | null>(null);
	const [manage, setManage] = useState(false);
	const [showLink, setShowLink] = useState(false);
	const [source, setSource] = useState<"account" | "ical" | null>(null);
	const [account, setAccount] = useState({ configured: false, connected: false });
	const [address, setAddress] = useState("");
	const [busy, setBusy] = useState(false);
	useLayoutEffect(() => {
		if (!busy) return;
		onPinChange(true);
		return () => onPinChange(false);
	}, [busy, onPinChange]);
	const signin = useSyncExternalStore(subscribeSignIn, readSignIn);
	const working = busy || signin === "working";
	const [failed, setFailed] = useState("");
	const [copyStatus, setCopyStatus] = useState<"copied" | "error" | null>(null);
	const [alertFailed, setAlertFailed] = useState(false);
	const [alertSaving, setAlertSaving] = useState(false);
	const [meetFailed, setMeetFailed] = useState(false);
	const [selected, setSelected] = useState(initialEvent);
	const [upcoming, setUpcoming] = useState(false);
	const [chosenDay, setChosenDay] = useState<Date | null>(() => initialEvent && calendarDay(initialEvent.start));
	const today = calendarDay(new Date());
	const day = upcoming ? today : chosenDay ?? today;
	const end = calendarDay(day, upcoming ? 7 : 1);
	const agenda = useGoogleCalendar(connected === true, day, end);
	const days = Array.from({ length: upcoming ? 7 : 1 }, (_, index) => {
		const date = calendarDay(day, index);
		const events = appointmentsForDay(agenda.appointments, date)
			.filter((event) => index === 0 || event.start >= date)
			.sort((a, b) => Number(b.allDay) - Number(a.allDay) || +a.start - +b.start);
		return { date, events };
	});
	const dateFormat = new Intl.DateTimeFormat(getLocale(), { weekday: "short", month: "short", day: "numeric" });
	const time = new Intl.DateTimeFormat(getLocale(), { hour: "numeric", minute: "2-digit", hour12: !timeFormat24h });
	const dateLabel = dateFormat.format(day);
	const eventTitle = (event: CalendarAppointment) => event.title || t("googleCalendar.untitled");
	const eventTime = (event: CalendarAppointment) => event.allDay ? t("googleCalendar.allDay") : time.format(event.start);

	useEffect(() => {
		let disposed = false;
		const update = () => Promise.all([
			invoke<boolean>("calendar_connected"),
			invoke<typeof account>("calendar_account_status").catch(() => ({ configured: false, connected: false })),
			invoke<typeof source>("calendar_source")
		]).then(([value, status, method]) => {
			if (!disposed) { setConnected(value === true); setAccount(status); setSource(method); }
		}).catch(() => {
			if (!disposed) { setConnected(false); setFailed("connection"); }
		});
		void update();
		const listener = listen("google-calendar-changed", () => void update());
		return () => { disposed = true; void listener.then((dispose) => dispose()).catch(console.error); };
	}, []);

	function changeDay(offset: number) {
		setCopyStatus(null);
		setChosenDay(calendarDay(day, offset));
	}

	function changeView(next: boolean) {
		setCopyStatus(null);
		setUpcoming(next);
		setChosenDay(null);
	}

	async function signIn() {
		if (busy || signInState === "working") return;
		setSignInState("working");
		setFailed("");
		let next: SignInState = "idle";
		try {
			if (!account.configured) {
				const file = await open({ title: t("googleCalendar.importClient"), multiple: false, directory: false,
					filters: [{ name: t("googleCalendar.googleClient"), extensions: ["json"] }] });
				if (!file) return;
				await invoke("calendar_import_client", { file });
			}
			await invoke("calendar_sign_in", { returnMessage: t("googleCalendar.returnToRabi") });
			setManage(false);
			setShowLink(false);
		} catch (error) {
			next = error === "desktopClient" ? "client" : "account";
		} finally {
			setSignInState(next);
		}
	}

	async function changeConnection(disconnect = false) {
		if (working) return;
		setBusy(true);
		setFailed("");
		setSignInState("idle");
		try {
			if (disconnect) await invoke("calendar_disconnect");
			else await invoke("calendar_connect", { address });
			setConnected(!disconnect);
			setSelected(null);
			setManage(false);
			setAddress("");
		} catch (error) {
			setFailed(error === "address" || error === "access" || error === "size" || error === "format" || error === "network" || error === "storage" ? error : "connection");
		}
		finally { setBusy(false); }
	}

	async function copyDay() {
		const lines = days.filter((item) => item.events.length).flatMap(({ date, events }) =>
			[dateFormat.format(date), ...events.map((event) => `${eventTime(event)} · ${eventTitle(event)}`), ""]
		);
		try {
			await writeText(lines.join("\n").trimEnd());
			setCopyStatus("copied");
		} catch { setCopyStatus("error"); }
	}

	async function changeAlert(minutes: number) {
		setAlertFailed(false);
		setAlertSaving(true);
		try {
			await onChangeAlertMinutes(minutes);
		} catch {
			setAlertFailed(true);
		} finally {
			setAlertSaving(false);
		}
	}

	const description = useMemo(() => selected && plainDescription(selected), [selected]);
	const meet = googleMeetUrl(selected?.meetUrl);
	const detailEnd = selected && selected.end > selected.start
		? selected.allDay ? calendarDay(selected.end, -1) : selected.end
		: selected?.start;
	const detailDate = selected && detailEnd && (
		selected.allDay
			? `${dateFormat.formatRange(selected.start, detailEnd)} · ${t("googleCalendar.allDay")}`
			: new Intl.DateTimeFormat(getLocale(), {
				weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: !timeFormat24h
			}).formatRange(selected.start, detailEnd)
	);

	return (
		<section className="rabi-google-panel">
			<header className="island-tool-heading">
				<CalendarDays size={17} /><strong>Google Calendar</strong>
				{connected && <>
					<button className="island-tool-icon" type="button" onClick={() => void agenda.reload(true)} disabled={agenda.busy}
						title={t("googleCalendar.refresh")} aria-label={t("googleCalendar.refresh")}>
						<RefreshCw size={13} className={agenda.busy ? "rabi-agenda-spinning" : ""} />
					</button>
					<button className="island-tool-icon" type="button" aria-pressed={manage}
						aria-label={t("googleCalendar.manage")} title={t("googleCalendar.manage")} onClick={() => setManage(!manage)}><Settings2 size={15} /></button>
				</>}
			</header>
			{connected === null ? <p className="island-tool-status" role="status">{t("googleCalendar.loading")}</p>
				: !connected || manage || agenda.needsSignIn ? (
					<div className="rabi-google-connect" onWheel={(event) => event.stopPropagation()}>
						<div className="rabi-google-connect-mark"><CalendarDays size={24} /></div>
						<strong>{t(source === "ical" ? "googleCalendar.connectedLink" : account.connected ? "googleCalendar.connectedAccount" : "googleCalendar.accountTitle")}</strong>
						<p>{t(agenda.needsSignIn ? "googleCalendar.reconnect" : "googleCalendar.readOnly")}</p>
						{!showLink && (!account.connected || source === "ical" || agenda.needsSignIn) && <button className="island-tool-primary rabi-google-signin" type="button"
							disabled={working} onClick={() => void signIn()}>
							{signin === "working" ? <RefreshCw size={14} className="rabi-agenda-spinning" /> : <ArrowRight size={14} />}
							{t(signin === "working" ? "googleCalendar.confirmBrowser" : account.configured ? "googleCalendar.googleSignIn" : "googleCalendar.importClient")}
						</button>}
						{!account.configured && !showLink && <small>{t("googleCalendar.clientHint")}</small>}
						{showLink && <form className="rabi-google-link" onSubmit={(event) => { event.preventDefault(); void changeConnection(); }}>
							<label>{t("googleCalendar.secretAddress")}
							<input type="password" value={address} autoComplete="off" spellCheck={false}
								onFocus={() => {
									void getCurrentWebviewWindow().setFocus().catch(() => {});
								}}
								onChange={(event) => setAddress(event.target.value)} required />
							</label>
							<div className="island-tool-actions">
								<button type="button" className="island-tool-quiet" onClick={() => void openUrl("https://support.google.com/calendar/answer/37648").catch(() => setFailed("connection"))}>{t("googleCalendar.findAddress")}</button>
								<button className="island-tool-primary" type="submit" disabled={busy || !address.trim()}>{busy ? <RefreshCw size={13} className="rabi-agenda-spinning" /> : <Link2 size={13} />}{t(busy ? "googleCalendar.connectingLink" : "googleCalendar.connect")}</button>
							</div>
						</form>}
						<div className="island-tool-actions">
							{(!account.connected || manage || agenda.needsSignIn) && <button type="button" className="island-tool-quiet" disabled={working} onClick={() => setShowLink(!showLink)}>
								{t(showLink ? "workspace.back" : "googleCalendar.useLink")}
							</button>}
							{connected && <button type="button" className="island-tool-quiet" disabled={working} onClick={() => void changeConnection(true)}>
								{t("googleCalendar.disconnect")}
							</button>}
						</div>
						{connected && manage && !showLink && <fieldset className="rabi-google-alert-options" disabled={alertSaving || working}>
							<legend><Bell size={13} />{t("googleCalendar.alerts")}</legend>
							<div className="rabi-island-segments">
								{calendarAlertOptions.map((minutes) => <button key={minutes} type="button" aria-pressed={alertMinutes === minutes}
									onClick={() => void changeAlert(minutes)}>
									{minutes ? t("googleCalendar.alertLead", { minutes }) : t("googleCalendar.alertOff")}
								</button>)}
							</div>
							{alertFailed && <small role="alert">{t("googleCalendar.alertSaveFailed")}</small>}
						</fieldset>}
						{(failed || signin === "client" || signin === "account") &&
							<small role="alert">{t(failed === "address" ? "googleCalendar.linkAddressError" : failed === "access" ? "googleCalendar.linkAccessError" :
									failed === "format" ? "googleCalendar.linkFormatError" : failed === "size" ? "googleCalendar.linkSizeError" :
									failed === "network" ? "googleCalendar.linkNetworkError" : failed === "storage" ? "googleCalendar.linkStorageError" :
									failed ? "googleCalendar.connectionFailed" : signin === "client" ? "googleCalendar.clientInvalid" : "googleCalendar.signInFailed")}</small>}
					</div>
				) : selected ? (
					<>
						<div className="rabi-google-detail-nav">
							<button type="button" className="island-tool-quiet" onClick={() => setSelected(null)}><ChevronLeft size={14} />{t("googleCalendar.backToAgenda")}</button>
						</div>
						<div className="rabi-google-detail" onWheel={(event) => event.stopPropagation()}>
							<h2>{eventTitle(selected)}</h2>
							<p><Clock3 size={14} aria-hidden="true" />{detailDate}</p>
							{selected.location && <p><MapPin size={14} aria-hidden="true" />{selected.location}</p>}
							{description && <div className="rabi-google-description">{description}</div>}
						</div>
						{meet && <div className="island-tool-actions rabi-google-footer">
							{meetFailed && <small role="alert">{t("googleCalendar.meetFailed")}</small>}
							<button className="island-tool-primary" type="button" onClick={() => {
								setMeetFailed(false);
								void openUrl(meet).catch(() => setMeetFailed(true));
							}}><Video size={14} />{t("googleCalendar.joinMeet")}</button>
						</div>}
					</>
				) : (
					<>
						<div className="rabi-google-toolbar">
							<div className="rabi-island-segments">
								<button type="button" aria-pressed={!upcoming && +day === +today} onClick={() => changeView(false)}>{t("ui.calendar.today")}</button>
								<button type="button" aria-pressed={upcoming} onClick={() => changeView(true)}>{t("googleCalendar.upcoming")}</button>
							</div>
							<div className="rabi-google-date">
								{!upcoming && <button className="island-tool-icon" type="button" onClick={() => changeDay(-1)} aria-label={t("googleCalendar.previousDay")}><ChevronLeft size={14} /></button>}
								<strong>{upcoming ? dateFormat.formatRange(day, calendarDay(end, -1)) : dateLabel}</strong>
								{!upcoming && <button className="island-tool-icon" type="button" onClick={() => changeDay(1)} aria-label={t("googleCalendar.nextDay")}><ChevronRight size={14} /></button>}
							</div>
						</div>
						<div key={`${+day}/${upcoming}`} className="rabi-agenda-list rabi-google-list" onWheel={(event) => event.stopPropagation()}>
							{days.filter((item) => item.events.length).map(({ date, events }) => <div className="rabi-google-day" key={+date}>
								{upcoming && <h2>{dateFormat.format(date)}</h2>}
								{events.map((event) => <button key={`${event.id}/${+event.start}`} type="button" className="rabi-agenda-event"
									onClick={() => { setMeetFailed(false); setSelected(event); }}>
									<small>{eventTime(event)}</small>
									<strong title={event.title}>{eventTitle(event)}</strong>
									<ChevronRight size={14} aria-hidden="true" />
								</button>)}
							</div>)}
							{!days.some((item) => item.events.length) && <p role="status"><CalendarDays size={18} />{t(agenda.busy ? "googleCalendar.loading" : upcoming ? "googleCalendar.emptyUpcoming" : "googleCalendar.empty")}</p>}
						</div>
						<div className="island-tool-actions rabi-google-footer">
							{(agenda.failed || copyStatus === "error") && <small role="status">{t(agenda.failed ? "googleCalendar.refreshFailed" : "googleCalendar.copyFailed")}</small>}
							<button className="island-tool-quiet" type="button" disabled={!days.some((item) => item.events.length)} onClick={() => void copyDay()}>
								{copyStatus === "copied" ? <Check size={13} /> : <Copy size={13} />}
								{t(copyStatus === "copied" ? "googleCalendar.copied" : "googleCalendar.copyDay")}
							</button>
						</div>
					</>
				)}
		</section>
	);
}
