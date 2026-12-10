import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AppWindow, ArrowLeft, Inbox } from "lucide-react";
import { trayIconLabel, type TrayApp } from "../trayApps";
import { t, useTranslation } from "../i18n";
import "./CommandCenterTray.css";

interface Props {
	onBack: () => void;
	onPinChange: (pinned: boolean) => void;
}

export function CommandCenterTray({ onBack, onPinChange }: Props) {
	useTranslation();
	const [apps, setApps] = useState<TrayApp[] | null>(null);
	const [icons, setIcons] = useState<Record<string, string>>({});
	const [loadFailed, setLoadFailed] = useState(false);
	const [iconFailed, setIconFailed] = useState(false);
	const [busyIcon, setBusyIcon] = useState<string | null>(null);
	const active = useRef<{ menu: boolean } | null>(null);
	const backButton = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		let mounted = true;
		let loading = false;
		const iconRequests = new Set<string>();
		const refresh = async () => {
			if (loading || active.current) return;
			loading = true;
			try {
				const live = await invoke<TrayApp[]>("get_tray_apps");
				if (!mounted) return;
				setApps(live);
				setLoadFailed(false);
				for (const { path } of live) {
					if (iconRequests.has(path)) continue;
					iconRequests.add(path);
					void invoke<string | null>("get_app_icon", { path })
						.then((icon) => {
							if (mounted && icon) setIcons((current) => ({ ...current, [path]: icon }));
						})
						.catch(() => iconRequests.delete(path));
				}
			} catch {
				if (mounted) setLoadFailed(true);
			} finally {
				loading = false;
			}
		};
		backButton.current?.focus({ preventScroll: true });
		void refresh();
		const timer = window.setInterval(refresh, 5000);
		return () => {
			mounted = false;
			window.clearInterval(timer);
			if (active.current?.menu) onPinChange(false);
			active.current = null;
		};
	}, [onPinChange]);

	async function interact(id: string, menu: boolean) {
		if (active.current) return;
		const action = { menu };
		active.current = action;
		setBusyIcon(id);
		setIconFailed(false);
		if (menu) onPinChange(true);
		try {
			await invoke(menu ? "show_tray_context_menu" : "activate_tray_icon", { trayId: id });
		} catch {
			if (active.current === action) setIconFailed(true);
		} finally {
			if (active.current === action) {
				active.current = null;
				setBusyIcon(null);
				if (menu) onPinChange(false);
			}
		}
	}

	return (
		<section
			className="cc-tray-view"
			aria-labelledby="cc-tray-title"
			onKeyDown={(event) => {
				if (event.key !== "Escape" || active.current) return;
				event.stopPropagation();
				onBack();
			}}
		>
			<header className="cc-tray-header">
				<button type="button" className="cc-tray-back" ref={backButton} onClick={onBack}>
					<ArrowLeft size={15} aria-hidden="true" />
					{t("notch.commandCenter.backToControls")}
				</button>
				<h2 id="cc-tray-title">{t("notch.commandCenter.systemTray")}</h2>
			</header>
			{apps?.length ? (
				<div className="cc-tray-grid">
					{apps.flatMap((app) =>
						app.tray_ids.map((id, index) => {
							const name = trayIconLabel(app, index);
							return (
								<button
									type="button"
									key={id}
									className="cc-tray-icon"
									data-interacting={id === busyIcon}
									title={name}
									aria-label={
										app.tray_ids.length > 1
											? t("notch.commandCenter.trayIconLabel", { name, index: index + 1 })
											: name
									}
									onClick={() => void interact(id, false)}
									onContextMenu={(event) => {
										event.preventDefault();
										event.stopPropagation();
										void interact(id, true);
									}}
								>
									{icons[app.path] ? (
										<img src={icons[app.path]} alt="" draggable={false} />
									) : (
										<AppWindow size={23} aria-hidden="true" />
									)}
									<span>{name}</span>
								</button>
							);
						})
					)}
				</div>
			) : (
				<div className="cc-tray-empty" role="status">
					<Inbox size={22} aria-hidden="true" />
					<span>
						{loadFailed
							? t("notch.commandCenter.trayUnavailable")
							: apps
								? t("notch.commandCenter.trayEmpty")
								: t("chat.loading")}
					</span>
				</div>
			)}
			{iconFailed && (
				<p className="cc-tray-error" role="status">
					{t("notch.commandCenter.trayIconUnavailable")}
				</p>
			)}
		</section>
	);
}
