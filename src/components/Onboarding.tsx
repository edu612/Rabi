import { t, useTranslation } from "../i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion, useAnimation, useReducedMotion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import {
	ArrowLeft, ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, Droplet, Moon, Music2, Sparkles, Sun, X
} from "lucide-react";
import { RabiGuidePreview } from "./RabiGuidePreview";
import { measureElements, type RegionRect } from "../windowRegion";
import { hexToHsl } from "../theme";
import { SettingsChoice } from "../settings/ThemeSelector";
import {
	onboardingChoices,
	saveOnboardingChoice,
	type OnboardingChoices,
	type SurfaceMode
} from "../onboardingState";
import "./Onboarding.css";

function getMODES(): { value: SurfaceMode; label: string }[] {
	return [
		{ value: "fixed", label: t("common.behavior.fixed") },
		{ value: "smart", label: t("common.behavior.smart") },
		{ value: "peek", label: t("common.behavior.peek") }
	];
}
function getEXPLANATIONS() {
	return {
		island: {
			fixed: t("ui.onboarding.staysVisibleWithYourClockAndQuickInformationInReach"),
			smart: t("ui.onboarding.movesAsideWhenAWindowOverlapsItReturnToThe"),
			peek: t("ui.onboarding.waitsAtTheTopEdgeMoveThereToRevealIt")
		}
	};
}

function ModeChoice({
	value,
	disabled,
	onChange
}: {
	value: SurfaceMode;
	disabled: boolean;
	onChange: (mode: SurfaceMode) => void;
}) {
	useTranslation();
	return (
		<fieldset className="onboarding-mode-group">
			<legend>
				{t("ui.onboarding.theIsland")}
				<span>
					{t("ui.onboarding.default")}
					{t("common.behavior.fixed")}
				</span>
			</legend>
			<div className="onboarding-segments">
				{getMODES().map((option) => (
					<label key={option.value} className={value === option.value ? "selected" : ""}>
						<input
							type="radio"
							disabled={disabled}
							name="onboarding-island"
							value={option.value}
							checked={value === option.value}
							onChange={() => onChange(option.value)}
						/>
						{option.label}
						{value === option.value && <Check size={12} aria-hidden="true" />}
					</label>
				))}
			</div>
			<p aria-live="polite">{getEXPLANATIONS().island[value]}</p>
		</fieldset>
	);
}

type TourAnchor = "center" | "island";
type PageKind = "welcome" | "intro" | "island-mode" | "controls" | "mixer" | "calendar" | "chat" | "shelf" | "moments" | "actions" | "island-shape" | "appearance" | "cleanup" | "privacy" | "notifications" | "clipboard" | "documents" | "qr" | "mascot" | "preferences" | "finish";

function getSTEPS(): {
	title: string;
	description: string;
	anchor: TourAnchor;
	kind: PageKind;
	hints?: string[];
}[] {
	return [
		{
			title: t("ui.onboarding.welcomeToBloom"),
			description: t("ui.onboarding.welcomeSummary"),
			anchor: "center",
			kind: "welcome"
		},
		{
			title: t("ui.onboarding.meetTheIsland"),
			description: t("ui.onboarding.musicWidgetsAndQuickControlsTogetherAtTheTopOf"),
			anchor: "island",
			kind: "intro",
			hints: [
				t("ui.onboarding.hoverToRevealWidgets"),
				t("ui.onboarding.openAndSwitchPanels")
			]
		},
		{
			title: t("settings.appearance.islandShape"),
			description: t("ui.onboarding.islandShapeHint"),
			anchor: "island",
			kind: "island-shape"
		},
		{
			title: t("ui.onboarding.keepItInReach"),
			description: t("ui.onboarding.chooseWhenYourIslandStaysOnScreen"),
			anchor: "island",
			kind: "island-mode"
		},
		{
			title: t("ui.onboarding.commandCenterTitle"),
			description: t("guide.controlsHint"),
			anchor: "center",
			kind: "controls",
			hints: [
				t("ui.onboarding.brightnessDisplays"),
				t("ui.onboarding.openSettingsFromCommandCenter")
			]
		},
		{
			title: t("mixer.title"), description: t("guide.mixerHint"), anchor: "center", kind: "mixer"
		},
		{
			title: t("integrations.calendars"), description: t("guide.calendarHint"), anchor: "center", kind: "calendar",
			hints: [t("ui.onboarding.hideIslandPanels")]
		},
		{
			title: t("ui.onboarding.chatTitle"),
			description: t("guide.chatHint"),
			anchor: "center",
			kind: "chat",
			hints: [t("ui.onboarding.chatTools"), t("ui.onboarding.hideIslandPanels")]
		},
		{
			title: t("workspace.shortTitle"),
			description: t("guide.shelfHint"),
			anchor: "center",
			kind: "shelf"
		},
		{
			title: t("workspace.moments"),
			description: t("guide.momentsHint"),
			anchor: "center",
			kind: "moments",
			hints: [t("guide.momentsShortcut")]
		},
		{
			title: t("workspace.actions"),
			description: t("guide.actionsHint"),
			anchor: "center",
			kind: "actions"
		},
		{ title: t("islandPrivacy.title"), description: t("islandPrivacy.guide"), anchor: "center", kind: "privacy" },
		{ title: t("islandNotifications.title"), description: t("islandNotifications.guide"), anchor: "center", kind: "notifications" },
		{ title: t("clipboardHistory.title"), description: t("clipboardHistory.guide"), anchor: "center", kind: "clipboard" },
		{ title: t("documentTools.title"), description: t("guide.documentsHint"), anchor: "center", kind: "documents",
			hints: [t("guide.editingHint"), t("guide.savedHint")] },
		{ title: t("phoneShare.title"), description: t("phoneShare.guide"), anchor: "center", kind: "qr" },
		{ title: t("mascot.title"), description: t("mascot.guide"), anchor: "center", kind: "mascot" },
		{
			title: t("settings.tabs.appearance"), description: t("guide.appearanceHint"), anchor: "center", kind: "appearance"
		},
		{
			title: t("cleanup.title"), description: t("guide.cleanupHint"), anchor: "center", kind: "cleanup"
		},
		{
			title: t("ui.onboarding.makeYourselfAtHome"),
			description: t("ui.onboarding.aFewSmallChoicesYourWay"),
			anchor: "center",
			kind: "preferences"
		},
		{
			title: t("ui.onboarding.alreadyBlooming"),
			description: t("ui.onboarding.finishSummary"),
			anchor: "center",
			kind: "finish",
			hints: [t("ui.onboarding.openSettingsFromCommandCenter")]
		}
	];
}
const CARD_WIDTH = 500;
const CARD_HEIGHT = 428;

function TourPreview({ kind }: { kind: PageKind }) {
	if (kind === "welcome" || kind === "intro") {
		return (
			<div className="onboarding-demo onboarding-demo-island" aria-hidden="true">
				<CalendarDays size={17} />
				<span><ChevronLeft size={13} /><b>09:41</b><ChevronRight size={13} /></span>
				<Music2 size={16} />
			</div>
		);
	}
	if (kind === "controls" || kind === "chat" || kind === "shelf" || kind === "moments" || kind === "actions" ||
		kind === "mixer" || kind === "calendar" || kind === "appearance" || kind === "cleanup" ||
		kind === "privacy" || kind === "notifications" || kind === "clipboard" || kind === "documents" || kind === "qr" || kind === "mascot")
		return <RabiGuidePreview key={kind} kind={kind} autoPlay />;
	return kind === "finish" ? (
		<div className="onboarding-demo onboarding-demo-finish" aria-hidden="true">
			<Check size={23} />
		</div>
	) : null;
}

export function Onboarding({
	scale,
	onClose,
	onRegionChange
}: {
	scale: number;
	onClose: () => Promise<void>;
	onRegionChange: (rects: RegionRect[]) => void;
}) {
	useTranslation();
	const [step, setStep] = useState(0);
	const [choices, setChoices] = useState<OnboardingChoices | null>(null);
	const [themeMode, setThemeMode] = useState("dark");
	const [updatesAvailable, setUpdatesAvailable] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [viewport, setViewport] = useState(() => ({ width: innerWidth, height: innerHeight }));
	const panel = useRef<HTMLElement>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	const saving = useRef(false);
	const navigation = useRef(0);
	const alive = useRef(true);
	const initialized = useRef(false);
	const reducedMotion = useReducedMotion();
	const shell = useAnimation();
	const content = useAnimation();
	const pages = getSTEPS();
	const page = pages[step];
	const fitScale = Math.max(
		0.4,
		Math.min(scale, (viewport.width - 40) / CARD_WIDTH, (viewport.height - 160) / CARD_HEIGHT)
	);
	const width = CARD_WIDTH * fitScale;
	const height = CARD_HEIGHT * fitScale;
	const x = Math.round((viewport.width - width) / 2);
	const edgeGap = Math.min(96 * fitScale, (viewport.height - height) / 2);
	const y = Math.round(page.anchor === "island" ? edgeGap : (viewport.height - height) / 2);
	const reportBounds = () =>
		onRegionChange(
			measureElements([
				[".onboarding-window", 20],
				[".onboarding-arrow", 4]
			])
		);

	useEffect(() => {
		alive.current = true;
		let disposed = false;
		Promise.all([invoke<Record<string, unknown>>("load_settings"), isEnabled()])
			.then(([settings, autostart]) => {
				if (!disposed) {
					setChoices(onboardingChoices(settings, autostart));
					const theme = settings["bloom-theme-mode"];
					setThemeMode(
						typeof theme === "string" && ["dark", "light", "custom", "adaptive"].includes(theme)
							? theme
							: "dark"
					);
				}
			})
			.catch((reason) => {
				if (!disposed)
					setError(t("ui.onboarding.couldnTLoadSetupValue1", { value1: String(reason) }));
			});
		void invoke<boolean>("release_feed_configured")
			.then((available) => {
				if (!disposed) setUpdatesAvailable(available);
			})
			.catch(() => {});
		const resize = () => setViewport({ width: innerWidth, height: innerHeight });
		window.addEventListener("resize", resize);
		return () => {
			alive.current = false;
			disposed = true;
			navigation.current++;
			window.removeEventListener("resize", resize);
			void emit("onboarding-surface", "none").catch(console.error);
		};
	}, []);

	useLayoutEffect(() => {
		const generation = navigation.current;
		// Admit the whole travel path before moving, so the native region cannot
		// clip the card while IPC catches up. Tighten it again once settled.
		const current = measureElements([[".onboarding-window", 20]])[0];
		const left = Math.min(current?.x ?? x - 20, x - 20);
		const arrowRoom = page.anchor === "center" ? 0 : 60 * fitScale;
		const top = Math.min(current?.y ?? y - 20, y - 20) - arrowRoom;
		onRegionChange([
			{
				x: left,
				y: top,
				width:
					Math.max(current ? current.x + current.width : x + width + 20, x + width + 20) - left,
				height:
					Math.max(current ? current.y + current.height : y + height + 20, y + height + 20) +
					arrowRoom -
					top
			}
		]);
		// A fixed-size card moves with a transform; text never scales or reflows.
		if (!initialized.current || reducedMotion) {
			shell.set({ x, y, opacity: 1 });
			initialized.current = true;
		} else {
			void shell.start({
				x,
				y,
				opacity: 1,
				transition: { duration: 0.36, ease: [0.22, 1, 0.36, 1] }
			});
		}
		void content
			.start({
				opacity: 1,
				transition: { duration: reducedMotion ? 0 : 0.16, delay: reducedMotion ? 0 : 0.12 }
			})
			.then(() => {
				if (alive.current && generation === navigation.current)
					heading.current?.focus({ preventScroll: true });
			});
		if (reducedMotion) reportBounds();
	}, [step, x, y, reducedMotion, shell, content]);

	useEffect(() => {
		// Reveal the actual surface during its introduction, without changing its mode.
		void emit("onboarding-surface", page.kind === "intro" ? page.anchor : "none").catch(
			console.error
		);
	}, [page.anchor, page.kind]);

	const navigate = async (next: number) => {
		if (saving.current || next < 0 || next >= pages.length) return;
		const generation = ++navigation.current;
		await content.start({ opacity: 0, transition: { duration: reducedMotion ? 0 : 0.1 } });
		if (alive.current && generation === navigation.current) {
			setError("");
			setStep(next);
		}
	};

	const dismiss = async () => {
		if (saving.current) return;
		saving.current = true;
		setBusy(true);
		try {
			await onClose();
		} catch (reason) {
			setError(
				t("ui.onboarding.couldnTFinishSetupPleaseTryAgainValue1", { value1: String(reason) })
			);
		} finally {
			saving.current = false;
			setBusy(false);
		}
	};

	const changeAppearance = async (value: string) => {
		if (saving.current) return;
		saving.current = true;
		setBusy(true);
		setError("");
		try {
			if (value === "adaptive") {
				const accent = await invoke<string>("get_system_accent_color");
				const hsl = hexToHsl(accent);
				for (const [key, setting] of [
					["bloom-theme-saturation", String(hsl.s / 100)],
					["bloom-theme-brightness", String(hsl.l / 100)]
				]) {
					await invoke("save_setting", { key, value: setting });
					localStorage.setItem(key, setting);
				}
			}
			await invoke("save_setting", { key: "bloom-theme-mode", value });
			setThemeMode(value);
			localStorage.setItem("bloom-theme-mode", value);
		} catch (reason) {
			setError(
				t("ui.onboarding.couldnTChangeAppearancePleaseTryAgainValue1", { value1: String(reason) })
			);
		} finally {
			saving.current = false;
			setBusy(false);
		}
	};

	const changeChoice = async <K extends keyof OnboardingChoices>(
		key: K,
		value: OnboardingChoices[K]
	) => {
		if (!choices || saving.current) return;
		saving.current = true;
		setBusy(true);
		setError("");
		try {
			await saveOnboardingChoice(key, value, {
				saveSetting: async (key, value) => {
					await invoke("save_setting", { key, value });
					localStorage.setItem(key, value);
				},
				setAutostart: async (wanted) => {
					if ((await isEnabled()) !== wanted) await (wanted ? enable() : disable());
					if (wanted) await invoke("repair_autostart");
					await emit("autostart-changed", wanted);
				}
			});
			setChoices((current) => (current ? { ...current, [key]: value } : current));
		} catch (reason) {
			setError(
				t("ui.onboarding.couldnTFinishSavingPleaseTryAgainValue1", { value1: String(reason) })
			);
		} finally {
			saving.current = false;
			setBusy(false);
		}
	};

	return (
		<div className="onboarding-root">
			<motion.section
				ref={panel}
				className="onboarding-window"
				style={{ width, height }}
				role="dialog"
				aria-labelledby="onboarding-title"
				aria-describedby="onboarding-description"
				initial={{ x, y, opacity: 0 }}
				animate={shell}
				onAnimationComplete={reportBounds}
				onKeyDown={(event) => {
					if (event.key === "Escape") {
						event.preventDefault();
						void dismiss();
					}
					if (event.key !== "Tab") return;
					const controls = Array.from(
						panel.current?.querySelectorAll<HTMLElement>(
							"button:not(:disabled), input:not(:disabled), select:not(:disabled), [href]"
						) ?? []
					).filter((el) => el.getClientRects().length > 0);
					const first = controls[0];
					const last = controls[controls.length - 1];
					if (
						event.shiftKey &&
						(document.activeElement === first || document.activeElement === heading.current)
					) {
						event.preventDefault();
						last?.focus();
					} else if (!event.shiftKey && document.activeElement === last) {
						event.preventDefault();
						first?.focus();
					}
				}}
			>
				<div className="onboarding-liquid" aria-hidden="true" />
				<div className="onboarding-card" style={{ zoom: fitScale, width: CARD_WIDTH, height: CARD_HEIGHT }}>
					<header className="onboarding-header">
						<span>Rabi</span>
						<button
							type="button"
							aria-label={t("ui.onboarding.closeSetup")}
							disabled={busy}
							onClick={() => void dismiss()}
						>
							<X size={17} />
						</button>
					</header>
					<motion.div
						className={`onboarding-page ${page.kind === "welcome" || page.kind === "finish" ? "is-welcome" : ""}`}
						initial={{ opacity: 0 }}
						animate={content}
					>
						{page.anchor !== "center" && (
							<svg
								key={step}
								className={`onboarding-arrow ${edgeGap / fitScale >= 88 ? "is-outside" : "is-inside"} points-up`}
								viewBox="0 0 112 56"
								fill="none"
								aria-hidden="true"
								focusable="false"
							>
								<motion.path
									d="M104 48 C107 28 80 23 59 24 S23 23 9 7"
									initial={reducedMotion ? false : { pathLength: 0 }}
									animate={{ pathLength: 1 }}
									transition={{
										duration: reducedMotion ? 0 : 0.22,
										delay: reducedMotion ? 0 : 0.08,
										ease: "easeInOut"
									}}
								/>
								<motion.path
									d="M10 20 L9 7 L22 8"
									initial={reducedMotion ? false : { pathLength: 0 }}
									animate={{ pathLength: 1 }}
									transition={{
										duration: reducedMotion ? 0 : 0.08,
										delay: reducedMotion ? 0 : 0.3,
										ease: "easeOut"
									}}
								/>
							</svg>
						)}
						<div className="onboarding-content">
							{(page.kind === "welcome" || page.kind === "finish") && <TourPreview kind={page.kind} />}
							<h1 id="onboarding-title" ref={heading} tabIndex={-1}>
								{page.title}
							</h1>
							<p id="onboarding-description" className="onboarding-description">
								{page.description}
							</p>
							{page.kind !== "welcome" && page.kind !== "finish" && <TourPreview kind={page.kind} />}
							{page.hints && (
								<ul className="onboarding-hint">
									{page.hints.map((hint) => (
										<li key={hint}>{hint}</li>
									))}
								</ul>
							)}
							{choices && page.kind === "island-shape" && (
								<fieldset className="onboarding-shape-choices" aria-labelledby="onboarding-title">
									{[false, true].map((floating) => {
										const label = t(floating ? "settings.appearance.islandFloating" : "settings.appearance.islandAttached");
										return <label key={String(floating)} className="onboarding-shape-choice" data-selected={choices.floating === floating}>
											<input type="radio" name="onboarding-shape" disabled={busy} checked={choices.floating === floating}
												onChange={() => void changeChoice("floating", floating)} />
											<span className="onboarding-shape-preview" data-floating={floating} aria-hidden="true"><i /></span>
											<span className="onboarding-shape-name">{label}{choices.floating === floating && <Check size={14} aria-hidden="true" />}</span>
										</label>;
									})}
								</fieldset>
							)}
							{choices && page.kind === "island-mode" && (
								<div className="onboarding-mode-choices">
									<ModeChoice
										value={choices.island}
										disabled={busy}
										onChange={(value) => void changeChoice("island", value)}
									/>
								</div>
							)}
							{page.kind === "preferences" && choices && (
								<div className="onboarding-preferences">
									<div className="onboarding-preference-row">
										<span>{t("settings.tabs.appearance")}</span>
										<SettingsChoice label={t("settings.tabs.appearance")} value={themeMode} disabled={busy}
											onSelect={(mode) => void changeAppearance(mode)} choices={[
												{ id: "dark", name: t("ui.onboarding.dark"), icon: Moon },
												{ id: "light", name: t("ui.onboarding.light"), icon: Sun },
												...(themeMode === "custom" ? [{ id: "custom", name: t("ui.onboarding.customCurrent"), icon: Droplet }] : []),
												{ id: "adaptive", name: t("ui.onboarding.adaptiveColor"), icon: Sparkles }
											]} />
									</div>
									<label>
										<span>{t("ui.onboarding.startWithWindows")}</span>
										<input
											type="checkbox"
											role="switch"
											disabled={busy}
											checked={choices.autostart}
											onChange={(event) => void changeChoice("autostart", event.target.checked)}
										/>
										<span className="onboarding-toggle" aria-hidden="true" />
									</label>
									{updatesAvailable && <label>
										<span>{t("ui.onboarding.automaticUpdates")}</span>
										<input
											type="checkbox"
											role="switch"
											disabled={busy}
											checked={choices.autoUpdate}
											onChange={(event) => void changeChoice("autoUpdate", event.target.checked)}
										/>
										<span className="onboarding-toggle" aria-hidden="true" />
									</label>}
								</div>
							)}
							{!choices && !error && (
								<p className="onboarding-status" role="status">
									{t("ui.onboarding.gettingThingsReady")}
								</p>
							)}
							{error && (
								<p className="onboarding-error" role="alert">
									{error}
								</p>
							)}
						</div>
						<footer className="onboarding-footer">
							<span
								className="onboarding-progress"
								aria-label={t("ui.onboarding.stepValue1OfValue2", {
									value1: step + 1,
									value2: pages.length
								})}
							>
								<span className="onboarding-progress-track" aria-hidden="true">
									<span style={{ width: `${((step + 1) / pages.length) * 100}%` }} />
								</span>
								{step + 1} / {pages.length}
							</span>
							<div className="onboarding-actions">
								{step > 0 && (
									<button
										type="button"
										className="onboarding-back"
										aria-label={t("ui.onboarding.previousStep")}
										disabled={busy}
										onClick={() => void navigate(step - 1)}
									>
										<ArrowLeft size={16} />
									</button>
								)}
								{page.kind !== "finish" && (
									<button
										type="button"
										className="onboarding-link"
										disabled={busy}
										onClick={() => void dismiss()}
									>
										{t("ui.onboarding.skip")}
									</button>
								)}
								<button
									type="button"
									className="onboarding-primary"
									disabled={busy || !choices}
									onClick={() => {
										if (page.kind === "finish") void dismiss();
										else void navigate(step + 1);
									}}
								>
									{busy
										? t("ui.onboarding.saving")
										: page.kind === "welcome"
											? t("ui.onboarding.showMeAround")
											: page.kind === "finish"
												? t("ui.onboarding.letSBloom")
												: t("ui.onboarding.continue")}
									{page.kind !== "finish" && <ArrowRight size={15} />}
								</button>
							</div>
						</footer>
					</motion.div>
				</div>
			</motion.section>
		</div>
	);
}
