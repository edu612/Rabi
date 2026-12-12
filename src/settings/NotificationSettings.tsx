import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { Bell, Moon, ShieldCheck, Timer } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { getLocale, t, useTranslation } from "../i18n";
import { useWindowsNoticePreferences } from "../hooks/useWindowsNoticePreferences";
import { SettingRow } from "./SettingRow";
import { SettingsChoice } from "./ThemeSelector";
import "./NotificationSettings.css";

export function NotificationSettings() {
	useTranslation();
	const reduceMotion = useReducedMotion();
	const { enabled, pause, saveEnabled, savePause } = useWindowsNoticePreferences();
	const [apps, setApps] = useState<string[]>([]);
	const [access, setAccess] = useState<string | null>(null);
	const [minutes, setMinutes] = useState("30");
	const [scope, setScope] = useState("all");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(false);

	const fetchApps = useCallback(async () => {
		try {
			const next = await invoke<string[]>("windows_notice_apps");
			setApps(next);
			setAccess("allowed");
		} catch (reason) {
			setApps([]);
			setAccess(typeof reason === "string" ? reason : "failed");
		}
	}, []);
	useEffect(() => {
		if (enabled) void fetchApps();
	}, [enabled, fetchApps]);

	async function update(action: () => Promise<void>) {
		setBusy(true);
		setError(false);
		try {
			await action();
		} catch {
			setError(true);
		} finally {
			setBusy(false);
		}
	}

	async function requestAccess() {
		const result = await invoke<string>("island_notifications_request");
		setAccess(result);
		if (result === "allowed") await fetchApps();
		await emit("windows-notice-access-changed");
	}

	const activePause = pause && pause.until > Date.now() ? pause : null;
	const time = activePause ? new Intl.DateTimeFormat(getLocale(), { hour: "numeric", minute: "2-digit" }).format(activePause.until) : "";
	const accessHint = access === "denied" ? t("islandNotifications.denied") :
		access === "unsupported" ? t("islandNotifications.unsupported") :
		access === "prompt" ? t("islandNotifications.settingsPermission") : t("islandNotifications.failed");
	const scopeChoices = [
		{ id: "all", name: t("islandNotifications.allApps") },
		...apps.map((app) => ({ id: `app:${app}`, name: app }))
	];

	return <section className="rabi-notice-settings" aria-labelledby="windows-notice-settings">
		<div className="setting-group-label" id="windows-notice-settings">{t("islandNotifications.title")}</div>
		<div className="setting-group">
			<SettingRow icon={Bell} label={t("islandNotifications.settingsToggle")} desc={t("islandNotifications.settingsToggleHint")} divider={false}>
				<label className="toggle-switch">
					<input type="checkbox" role="switch" aria-label={t("islandNotifications.settingsToggle")} checked={enabled} disabled={busy} onChange={(event) => {
						const next = event.target.checked;
						void update(async () => {
							await saveEnabled(next);
							if (!next && pause) await savePause(null);
							if (next && access === "prompt") await requestAccess();
						});
					}} />
					<span className="slider" />
				</label>
			</SettingRow>
			<AnimatePresence initial={false}>
				{enabled && <motion.div className="rabi-notice-settings-body"
					initial={reduceMotion ? false : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}
					exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : .18 }}>
					{access && access !== "allowed" && <SettingRow icon={ShieldCheck}
						label={t("islandNotifications.settingsAccess")} desc={accessHint} divider={false}>
						{access === "prompt" && <button type="button" className="settings-inline-action" disabled={busy}
							onClick={() => void update(requestAccess)}>{t("islandNotifications.connect")}</button>}
						{access === "denied" && <button type="button" className="settings-inline-action" disabled={busy}
							onClick={() => void update(fetchApps)}>{t("islandNotifications.settingsRefresh")}</button>}
					</SettingRow>}
					{activePause ? <SettingRow icon={Moon} label={activePause.app ? t("islandNotifications.quietApp", { app: activePause.app }) : t("islandNotifications.quietActive")}
						desc={t("islandNotifications.settingsUntil", { time })} divider={false}>
						<button type="button" className="settings-inline-action" disabled={busy}
							onClick={() => void update(() => savePause(null))}>{t("islandNotifications.resume")}</button>
					</SettingRow> : <SettingRow icon={Timer} label={t("islandNotifications.quiet")} desc={t("islandNotifications.settingsPauseHint")} divider={false}>
						<div className="rabi-notice-settings-actions">
							{apps.length > 0 && <SettingsChoice label={t("islandNotifications.settingsScope")} value={scope} choices={scopeChoices}
								onSelect={setScope} disabled={busy} />}
							<SettingsChoice label={t("islandNotifications.settingsDuration")} value={minutes}
								choices={["15", "30", "60", "120"].map((id) => ({ id, name: t("islandNotifications.minutes", { minutes: id }) }))}
								onSelect={setMinutes} disabled={busy} />
							<button type="button" className="settings-inline-action" disabled={busy} onClick={() => void update(() => savePause({
								until: Date.now() + Number(minutes) * 60_000,
								app: apps.find((app) => `app:${app}` === scope) ?? null
							}))}>{t("islandNotifications.settingsPauseAction")}</button>
						</div>
					</SettingRow>}
				</motion.div>}
			</AnimatePresence>
			{error && <small role="status" className="rabi-notice-settings-error">{t("islandNotifications.settingsSaveError")}</small>}
		</div>
	</section>;
}
