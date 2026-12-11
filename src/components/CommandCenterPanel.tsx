import { useEffect, useRef, type MouseEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { ChevronLeft, ChevronRight, Ellipsis, Inbox, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { t, tCount, useTranslation } from "../i18n";
import { AppVolumeMixer } from "./AppVolumeMixer";
import { BoostAction, type useBoost } from "./BoostAction";
import { CommandCenterTray } from "./CommandCenterTray";
import { WifiIcon, BluetoothIcon, MoonIcon, BellIcon, BatterySaverIcon, ReloadIcon, TrayIcon, SettingsIcon } from "./ControlIcons";

export const CONTROL_VIEW_TRANSITION = { duration: 0.22, ease: [0.22, 1, 0.36, 1] } as const;

interface CommandCenterPanelProps {
	isCommandCenterOpen: boolean;
	reduceMotion: boolean | null;
	mixerOpen: boolean;
	setMixerOpen: (open: boolean) => void;
	commandTrayOpen: boolean;
	setCommandTrayOpen: (open: boolean) => void;
	commandExtrasOpen: boolean;
	setCommandExtrasOpen: (open: boolean) => void;
	setNotchPinned: (pinned: boolean) => void;
	batterySaverEnabled: boolean;
	openBatterySaverSettings: () => void;
	wifi: { wifiEnabled: boolean; wifiConnected: boolean; wifiStatus: { ssid: string | null } | null; handleWifiRightClick: (event: MouseEvent) => void; toggleWifi: () => void };
	bluetooth: { bluetoothEnabled: boolean; btConnectedNames: string[]; handleBluetoothRightClick: (event: MouseEvent) => void; toggleBluetooth: () => void };
	volume: { displayVolume: number; CommandVolumeIcon: LucideIcon; toggleVolumeLevel: () => void; handleVolumeChange: (volume: number) => void };
	brightness: { brightnessAvailable: boolean; currentBrightness: number; CommandBrightnessIcon: LucideIcon; toggleBrightnessLevel: () => void; handleBrightnessChange: (level: number) => void };
	setBloomMode: (mode: "wifi" | "bluetooth") => void;
	workspaceActionLabel: string;
	openWorkspace: (event: MouseEvent<HTMLButtonElement>) => void;
	updateDotVisible: boolean;
	boost: ReturnType<typeof useBoost>;
	openSettingsWindow: () => void;
}

export function CommandCenterPanel({ isCommandCenterOpen, reduceMotion, mixerOpen, setMixerOpen, commandTrayOpen, setCommandTrayOpen,
	commandExtrasOpen, setCommandExtrasOpen, setNotchPinned, batterySaverEnabled, openBatterySaverSettings, wifi, bluetooth, volume, brightness,
	setBloomMode, workspaceActionLabel, openWorkspace, updateDotVisible, boost, openSettingsWindow }: CommandCenterPanelProps) {
	useTranslation();
	const { wifiEnabled, wifiConnected, wifiStatus, handleWifiRightClick, toggleWifi } = wifi;
	const { bluetoothEnabled, btConnectedNames, handleBluetoothRightClick, toggleBluetooth } = bluetooth;
	const { displayVolume, CommandVolumeIcon, toggleVolumeLevel, handleVolumeChange } = volume;
	const { brightnessAvailable, currentBrightness, CommandBrightnessIcon, toggleBrightnessLevel, handleBrightnessChange } = brightness;
	const mixerButton = useRef<HTMLButtonElement>(null);
	const restoreMixerFocus = useRef(false);
	const commandExtrasButtonRef = useRef<HTMLButtonElement>(null);
	const restoreCommandExtrasFocus = useRef(false);
	const commandTrayButtonRef = useRef<HTMLButtonElement>(null);
	const restoreCommandTrayFocus = useRef(false);
	useEffect(() => {
		if (isCommandCenterOpen) return;
		restoreMixerFocus.current = false;
		restoreCommandTrayFocus.current = false;
		restoreCommandExtrasFocus.current = false;
	}, [isCommandCenterOpen]);
	return (
		<AnimatePresence>
		{isCommandCenterOpen && (
			<motion.div
				className="command-center-content"
				onClick={(e) => e.stopPropagation()}
				onWheel={(event) => event.stopPropagation()}
				initial={reduceMotion ? false : { opacity: 0, y: 5 }}
				animate={{ opacity: 1, y: 0 }}
				exit={
					reduceMotion
						? undefined
						: { opacity: 0, y: 3, pointerEvents: "none", transition: { duration: 0.12 } }
				}
				transition={reduceMotion ? { duration: 0 } : CONTROL_VIEW_TRANSITION}
			>
				<AnimatePresence initial={false} mode="wait">
					{mixerOpen ? (
						<motion.div className="cc-view" key="app-mixer"
							initial={reduceMotion ? false : { opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }}
							exit={{ opacity: 0, x: reduceMotion ? 0 : 6 }} transition={CONTROL_VIEW_TRANSITION}>
							<AppVolumeMixer onPinChange={setNotchPinned} onBack={() => {
								restoreMixerFocus.current = true;
								setMixerOpen(false);
							}} />
						</motion.div>
					) : commandTrayOpen ? (
						<motion.div
							className="cc-view"
							key="system-tray"
							initial={reduceMotion ? false : { opacity: 0, x: 10 }}
							animate={{ opacity: 1, x: 0 }}
							exit={reduceMotion ? undefined : { opacity: 0, x: 8, transition: { duration: 0.12 } }}
							transition={reduceMotion ? { duration: 0 } : CONTROL_VIEW_TRANSITION}
						>
							<CommandCenterTray
								onBack={() => {
									restoreCommandTrayFocus.current = true;
									setCommandTrayOpen(false);
								}}
								onPinChange={setNotchPinned}
							/>
						</motion.div>
					) : commandExtrasOpen ? (
						<motion.div className="cc-view cc-extra-view" key="more-controls"
							initial={reduceMotion ? false : { opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }}
							exit={{ opacity: 0, x: reduceMotion ? 0 : 6 }} transition={CONTROL_VIEW_TRANSITION}>
							<header className="cc-extra-header">
								<button type="button" className="cc-action" aria-label={t("workspace.back")}
									onClick={() => { restoreCommandExtrasFocus.current = true; setCommandExtrasOpen(false); }}>
									<ChevronLeft size={15} />
								</button>
								<strong>{t("notch.commandCenter.moreControls")}</strong>
							</header>
							<div className="cc-extra-actions">
								<button type="button" className="cc-action" onClick={() => void invoke("open_app", { appName: "ms-settings:notifications" }).catch(console.error)}>
									<MoonIcon /><span>{t("notch.commandCenter.doNotDisturb")}</span>
								</button>
								<button type="button" className={`cc-action ${batterySaverEnabled ? "active" : ""}`} onClick={openBatterySaverSettings}
									title={t("notch.commandCenter.energySaver", { state: batterySaverEnabled ? t("notch.commandCenter.on") : t("notch.commandCenter.off") })}>
									<BatterySaverIcon /><span>{t("notch.commandCenter.energySaverLabel")}</span>
								</button>
								<button type="button" className="cc-action" onClick={() => void invoke("open_notification_center")}>
									<BellIcon /><span>{t("notch.commandCenter.notificationCenter")}</span>
								</button>
								<button type="button" className="cc-action" onClick={() => void invoke("restart_bloom")}>
									<ReloadIcon /><span>{t("notch.commandCenter.restartBloom")}</span>
								</button>
							</div>
						</motion.div>
					) : (
						<motion.div
							className="cc-view cc-controls-view"
							key="quick-controls"
							initial={reduceMotion ? false : { opacity: 0, x: -10 }}
							animate={{ opacity: 1, x: 0 }}
							exit={reduceMotion ? undefined : { opacity: 0, x: -8, transition: { duration: 0.12 } }}
							transition={reduceMotion ? { duration: 0 } : CONTROL_VIEW_TRANSITION}
							onAnimationComplete={() => {
								if (restoreMixerFocus.current) {
									restoreMixerFocus.current = false;
									mixerButton.current?.focus({ preventScroll: true });
								}
								if (!commandTrayOpen && restoreCommandTrayFocus.current) {
									restoreCommandTrayFocus.current = false;
									commandTrayButtonRef.current?.focus({ preventScroll: true });
								}
								if (restoreCommandExtrasFocus.current) {
									restoreCommandExtrasFocus.current = false;
									commandExtrasButtonRef.current?.focus({ preventScroll: true });
								}
							}}
						>
							<div className="cc-pills-grid">
								{/* Wi-Fi Pill */}
								<div
								className={`cc-pill-tile ${wifiEnabled ? "active" : ""}`}
									onContextMenu={handleWifiRightClick}
								>
									<button
										type="button"
										className="cc-pill-button"
										aria-labelledby="cc-wifi-title"
										aria-describedby="cc-wifi-status"
										aria-pressed={wifiEnabled}
										onClick={toggleWifi}
										title={t("ui.app.leftClickToToggleRightClickForNetworks")}
									>
										<span className="cc-pill-icon-wrapper">
											<WifiIcon enabled={wifiEnabled} connected={wifiConnected} />
										</span>
										<span className="cc-pill-info">
											<span id="cc-wifi-title" className="cc-pill-title">
												Wi-Fi
											</span>
											<span id="cc-wifi-status" className="cc-pill-status">
												{wifiStatus === null
													? "…"
													: !wifiEnabled
														? t("notch.commandCenter.off")
														: wifiConnected
															? (wifiStatus?.ssid ?? t("notch.commandCenter.connected"))
															: t("notch.commandCenter.notConnected")}
											</span>
										</span>
									</button>
									<button
										type="button"
										className="cc-pill-more"
										aria-label={t("ui.app.wiFiNetworks")}
										title={t("ui.app.wiFiNetworks")}
										onClick={(e) => {
											e.stopPropagation();
											setBloomMode("wifi");
										}}
									>
										<ChevronRight />
									</button>
								</div>

								{/* Bluetooth Pill */}
								<div
								className={`cc-pill-tile ${bluetoothEnabled ? "active" : ""}`}
									onContextMenu={handleBluetoothRightClick}
								>
									<button
										type="button"
										className="cc-pill-button"
										aria-labelledby="cc-bluetooth-title"
										aria-describedby="cc-bluetooth-status"
										aria-pressed={bluetoothEnabled}
										onClick={toggleBluetooth}
										title={t("ui.app.leftClickToToggleRightClickForDevices")}
									>
										<span className="cc-pill-icon-wrapper">
											<BluetoothIcon />
										</span>
										<span className="cc-pill-info">
											<span id="cc-bluetooth-title" className="cc-pill-title">
												Bluetooth
											</span>
											<span id="cc-bluetooth-status" className="cc-pill-status">
												{!bluetoothEnabled
													? t("notch.commandCenter.off")
													: btConnectedNames.length === 1
														? btConnectedNames[0]
														: btConnectedNames.length > 1
															? tCount("ui.app.connectedCount", btConnectedNames.length)
															: t("notch.commandCenter.on")}
											</span>
										</span>
									</button>
									<button
										type="button"
										className="cc-pill-more"
										aria-label={t("ui.app.bluetoothDevices")}
										title={t("ui.app.bluetoothDevices")}
										onClick={(e) => {
											e.stopPropagation();
											setBloomMode("bluetooth");
										}}
									>
										<ChevronRight />
									</button>
								</div>

							</div>

							{/* Level controls */}
							<div className="cc-sliders-area">
								{/* Volume Slider */}
								<div className="cc-slider-row">
									<div className="cc-slider-label">
										<button
											type="button"
											className="cc-level-toggle"
											onClick={toggleVolumeLevel}
											aria-label={
												displayVolume > 0
													? t("ui.app.muteVolume")
													: t("ui.app.restoreVolume")
											}
											aria-pressed={displayVolume === 0}
											title={
												displayVolume > 0
													? t("ui.app.muteVolume")
													: t("ui.app.restoreVolume")
											}
										>
											<CommandVolumeIcon />
										</button>
										<button type="button" ref={mixerButton} className="cc-mixer-trigger"
											title={t("mixer.title")} aria-label={t("mixer.title")}
											onClick={() => setMixerOpen(true)}>
											<span>{t("notch.music.volume")}</span><SlidersHorizontal size={12} />
										</button>
									</div>
									<div className="cc-slider-track">
										<input
											type="range"
											min="0"
											max="1"
											step="0.01"
											aria-label={t("notch.music.volume")}
											aria-valuetext={`${Math.round(displayVolume * 100)}%`}
											value={displayVolume}
											onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
											onPointerDown={(e) => e.stopPropagation()}
											onClick={(e) => e.stopPropagation()}
											className="cc-input"
										/>
										<div
											className="cc-fill"
											style={{ width: `${displayVolume * 100}%` }}
										/>
									</div>
									<span className="cc-percentage">
										{Math.round(displayVolume * 100)}%
									</span>
								</div>

								{/* Brightness Slider */}
							<div
								className="cc-slider-row"
								data-unavailable={!brightnessAvailable || undefined}
								title={!brightnessAvailable ? t("notch.commandCenter.brightnessUnavailable") : undefined}
							>
									<div className="cc-slider-label">
										<button
											type="button"
											className="cc-level-toggle"
											onClick={toggleBrightnessLevel}
										disabled={!brightnessAvailable}
											aria-label={
												currentBrightness > 0
													? t("ui.app.minimizeBrightness")
													: t("ui.app.restoreBrightness")
											}
											aria-pressed={currentBrightness === 0}
											title={
												currentBrightness > 0
													? t("ui.app.minimizeBrightness")
													: t("ui.app.restoreBrightness")
											}
										>
											<CommandBrightnessIcon />
										</button>
										<span>{t("notch.commandCenter.brightness")}</span>
									</div>
									<div className="cc-slider-track">
										<input
											type="range"
											min="0"
											max="100"
											step="1"
											aria-label={t("notch.commandCenter.brightness")}
										aria-valuetext={brightnessAvailable ? `${currentBrightness}%` : t("notch.commandCenter.brightnessUnavailable")}
										disabled={!brightnessAvailable}
											value={currentBrightness}
											onChange={(e) => handleBrightnessChange(parseInt(e.target.value))}
											onPointerDown={(e) => e.stopPropagation()}
											onClick={(e) => e.stopPropagation()}
											className="cc-input"
										/>
										<div
											className="cc-fill"
											style={{ width: `${currentBrightness}%` }}
										/>
									</div>
								<span className="cc-percentage">{brightnessAvailable ? `${currentBrightness}%` : "—"}</span>
								</div>
							</div>

							{/* Quick actions */}
							<div className="cc-quick-actions">
						<button className="cc-action cc-workspace-action" type="button" title={workspaceActionLabel}
							aria-label={workspaceActionLabel} onClick={openWorkspace}>
									<Inbox size={16} />
									<span>{t("workspace.shortTitle")}</span>
							{updateDotVisible && <span className="update-dot cc-workspace-update-dot" aria-hidden="true" />}
								</button>
								<BoostAction working={boost.working} onClean={() => void boost.clean()} />
								<button
																		className="cc-action cc-action-tray"
																		ref={commandTrayButtonRef}
																		type="button"
																		onClick={() => setCommandTrayOpen(true)}
																		aria-label={t("notch.commandCenter.systemTray")}
																		title={t("notch.commandCenter.systemTray")}
								>
									<TrayIcon />
								</button>
								<button
									className="cc-action"
									onClick={(e) => {
										e.stopPropagation();
										openSettingsWindow();
									}}
									title={t("notch.commandCenter.bloomSettings")}
								>
									<SettingsIcon />
								</button>
								<button ref={commandExtrasButtonRef} className="cc-action" type="button"
									aria-label={t("notch.commandCenter.moreControls")} title={t("notch.commandCenter.moreControls")}
									onClick={() => setCommandExtrasOpen(true)}>
									<Ellipsis size={16} />
								</button>
							</div>
						</motion.div>
					)}
				</AnimatePresence>
			</motion.div>
		)}
	</AnimatePresence>
	);
}
