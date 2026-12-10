import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, Copy, Link2, RefreshCw, Settings2 } from "lucide-react";
import { getLocale, t, useTranslation } from "../i18n";
import { useGoogleCalendar } from "../hooks/useGoogleCalendar";
import { appointmentsForDay } from "./CalendarAgenda";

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

export function GoogleAgendaPanel() {
	useTranslation();
	const [connected, setConnected] = useState<boolean | null>(null);
	const [manage, setManage] = useState(false);
	const [showLink, setShowLink] = useState(false);
	const [account, setAccount] = useState({ configured: false, connected: false });
	const [address, setAddress] = useState("");
	const [busy, setBusy] = useState(false);
	const signin = useSyncExternalStore(subscribeSignIn, readSignIn);
	const working = busy || signin === "working";
	const [failed, setFailed] = useState("");
	const [copyStatus, setCopyStatus] = useState<"copied" | "error" | null>(null);
	const [day, setDay] = useState(() => new Date());
	const year = day.getFullYear();
	const monthIndex = day.getMonth();
	const month = useMemo(() => new Date(year, monthIndex, 1), [year, monthIndex]);
	const agenda = useGoogleCalendar(connected === true, month);
	const events = appointmentsForDay(agenda.appointments, day);
	const dateLabel = day.toLocaleDateString(getLocale(), { weekday: "short", month: "short", day: "numeric" });
	const time = new Intl.DateTimeFormat(getLocale(), { hour: "numeric", minute: "2-digit" });

	useEffect(() => {
		let disposed = false;
		const update = () => Promise.all([
			invoke<boolean>("calendar_connected"),
			invoke<typeof account>("calendar_account_status")
		]).then(([value, status]) => {
			if (!disposed) { setConnected(value === true); setAccount(status); }
		}).catch(() => {
			if (!disposed) { setConnected(false); setFailed("connection"); }
		});
		void update();
		const listener = listen("google-calendar-changed", () => void update());
		return () => { disposed = true; void listener.then((dispose) => dispose()).catch(console.error); };
	}, []);

	function changeDay(offset: number) {
		setCopyStatus(null);
		setDay(new Date(year, monthIndex, day.getDate() + offset));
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
			setManage(false);
			setAddress("");
		} catch { setFailed("connection"); }
		finally { setBusy(false); }
	}

	async function copyDay() {
		const lines = events.map((event) =>
			`${event.allDay ? t("googleCalendar.allDay") : time.format(event.start)} · ${event.title || t("googleCalendar.untitled")}`
		);
		try {
			await writeText([dateLabel, ...lines].join("\n"));
			setCopyStatus("copied");
		} catch { setCopyStatus("error"); }
	}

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
					<div className="rabi-google-connect">
						<div className="rabi-google-connect-mark"><CalendarDays size={24} /></div>
						<strong>{t(account.connected ? "googleCalendar.connectedAccount" : "googleCalendar.accountTitle")}</strong>
						<p>{t(agenda.needsSignIn ? "googleCalendar.reconnect" : "googleCalendar.readOnly")}</p>
						{!showLink && (!account.connected || agenda.needsSignIn) && <button className="island-tool-primary rabi-google-signin" type="button"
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
								<button className="island-tool-primary" type="submit" disabled={busy || !address.trim()}><Link2 size={13} />{t("googleCalendar.connect")}</button>
							</div>
						</form>}
						<div className="island-tool-actions">
							{!account.connected && <button type="button" className="island-tool-quiet" disabled={working} onClick={() => setShowLink(!showLink)}>
								{t(showLink ? "workspace.back" : "googleCalendar.useLink")}
							</button>}
							{connected && <button type="button" className="island-tool-quiet" disabled={working} onClick={() => void changeConnection(true)}>
								{t("googleCalendar.disconnect")}
							</button>}
						</div>
						{(failed || signin === "client" || signin === "account") &&
							<small role="alert">{t(failed ? "googleCalendar.connectionFailed" : signin === "client" ? "googleCalendar.clientInvalid" : "googleCalendar.signInFailed")}</small>}
					</div>
				) : (
					<>
						<div className="rabi-google-date">
							<button className="island-tool-icon" type="button" onClick={() => changeDay(-1)} aria-label={t("googleCalendar.previousDay")}><ChevronLeft size={14} /></button>
							<strong>{dateLabel}</strong>
							<button className="island-tool-icon" type="button" onClick={() => changeDay(1)} aria-label={t("googleCalendar.nextDay")}><ChevronRight size={14} /></button>
							<button className="island-tool-quiet" type="button" onClick={() => { setCopyStatus(null); setDay(new Date()); }}>{t("ui.calendar.today")}</button>
						</div>
						<div className="rabi-agenda-list" onWheel={(event) => event.stopPropagation()}>
							{events.map((event) => <div key={event.id} className="rabi-agenda-event">
								<small>{event.allDay ? t("googleCalendar.allDay") : time.format(event.start)}</small>
								<strong title={event.title}>{event.title || t("googleCalendar.untitled")}</strong>
							</div>)}
							{!events.length && <p>{t(agenda.busy ? "googleCalendar.loading" : "googleCalendar.empty")}</p>}
						</div>
						<div className="island-tool-actions rabi-google-footer">
							{(agenda.failed || copyStatus === "error") && <small role="status">{t(agenda.failed ? "googleCalendar.refreshFailed" : "googleCalendar.copyFailed")}</small>}
							<button className="island-tool-quiet" type="button" disabled={!events.length} onClick={() => void copyDay()}>
								{copyStatus === "copied" ? <Check size={13} /> : <Copy size={13} />}
								{t(copyStatus === "copied" ? "googleCalendar.copied" : "googleCalendar.copyDay")}
							</button>
						</div>
					</>
				)}
		</section>
	);
}
