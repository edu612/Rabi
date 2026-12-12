import { Download, RefreshCw, FileDown, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import Markdown from "react-markdown";
import { GithubIcon } from "../icons";
import { SettingRow } from "./SettingRow";
import { t, useTranslation } from "../i18n";

// The same versioned Markdown is published to the update feed and bundled for offline access.
const bundledNotes = import.meta.glob<string>("../../releases/*/*.md", {
	eager: true, query: "?raw", import: "default"
});

const legacyNotes = {
	"3.10.9": ["settings.about.release3109Downloads", "settings.about.release3109Capture", "settings.about.release3109Widgets", "settings.about.release3109Notes"],
	"3.10.13": ["settings.about.release31013Shape", "settings.about.release31013Workspace", "settings.about.release31013Share"],
	"3.10.16": ["settings.about.release31016Notifications", "settings.about.release31016Images", "settings.about.release31016Startup"],
	"3.10.17": ["settings.about.release31017Documents", "settings.about.release31017Notices", "settings.about.release31017QrCalendar"]
} as const;

interface AboutTabProps {
	appVersion: string;
	autoUpdate: boolean;
	toggleAutoUpdate: () => void;
	updateStatus: string;
	updateVersion: string;
	updateNotes: string;
	checkForUpdates: () => void;
	installUpdate: () => void;
	exportStatus: string;
	importStatus: string;
	handleExportSettings: () => void;
	handleImportSettings: () => void;
}

export function AboutTab({
	appVersion,
	autoUpdate,
	toggleAutoUpdate,
	updateStatus,
	updateVersion,
	updateNotes,
	checkForUpdates,
	installUpdate,
	exportStatus,
	importStatus,
	handleExportSettings,
	handleImportSettings
}: AboutTabProps) {
	const { locale } = useTranslation();
	const notesPath = "../../releases/" + appVersion + "/";
	const installedNotes = bundledNotes[notesPath + locale + ".md"] || bundledNotes[notesPath + "en.md"];
	const legacy = legacyNotes[appVersion as keyof typeof legacyNotes];
	const [hasFeed, setHasFeed] = useState(false);
	const updateBusy = updateStatus === "checking" || updateStatus === "downloading" || updateStatus === "installing";
	useEffect(() => {
		let current = true;
		void invoke<boolean>("release_feed_configured")
			.then((available) => {
				if (current) setHasFeed(available);
			})
			.catch(() => {});
		return () => {
			current = false;
		};
	}, []);
	const getUpdateLabel = () => {
		switch (updateStatus) {
			case "checking":
				return t("settings.about.checking");
			case "available":
				return t("settings.about.available", { version: updateVersion });
			case "uptodate":
				return t("settings.about.upToDate");
			case "downloading":
				return t("settings.about.downloading");
			case "installing":
				return t("settings.about.installing");
			case "error":
				return t("settings.about.updateCheckFailed");
			default:
				return t("settings.about.check");
		}
	};

	const getExportLabel = () => {
		if (exportStatus === "exporting") return t("settings.about.exporting");
		if (exportStatus === "success") return t("settings.about.exported");
		if (exportStatus === "error") return t("ui.aboutTab.exportFailedTryAgain");
		return t("settings.about.export");
	};

	const getImportLabel = () => {
		if (importStatus === "importing") return t("settings.about.importing");
		if (importStatus === "success") return t("settings.about.imported");
		if (importStatus === "error") return t("ui.aboutTab.importFailedCheckTheFileAndTryAgain");
		return t("settings.about.import");
	};

	return (
		<div className="about-tab-container">
			<div className="about-header">
				<img
					src="/bloom.png"
					className="about-logo"
					alt={t("ui.aboutTab.bloomLogo")}
					draggable={false}
				/>
				<h1 className="about-title">Rabi</h1>
				<p className="about-version">{t("settings.about.version", { version: appVersion })}</p>
				<p className="about-credit">
					{t("settings.about.basedOn")}{" "}
					<button
						className="about-author"
						onClick={() => openUrl("https://github.com/SehajveerSingh2005")}
						title={t("settings.about.authorTitle")}
					>
						<GithubIcon size={12} />
						<span>{t("ui.aboutTab.sehaz")}</span>
					</button>
				</p>
				<p className="about-credit about-credit-rabi">
					{t("settings.about.rabiDevelopment")}
					<button
						type="button"
						className="about-author"
						onClick={() => void openUrl("https://github.com/edu612").catch(console.error)}
						title={t("settings.about.eduardoGithub")}
					>
						<GithubIcon size={12} />
						<span>Mordecai-Edu62</span>
						<span className="about-author-handle">@edu612</span>
					</button>
				</p>
			</div>

			<div className="setting-group-label">{t("settings.groups.updates")}</div>
			<div className="setting-group">
				{hasFeed ? (
					<>
						<SettingRow
							previewId="auto-update"
							icon={Download}
							label={t("settings.about.autoUpdate")}
							desc={t("settings.about.autoUpdateDesc")}
						>
							<label className="toggle-switch">
								<input type="checkbox" checked={autoUpdate} onChange={toggleAutoUpdate} />
								<span className="slider"></span>
							</label>
						</SettingRow>

						<SettingRow
							icon={RefreshCw}
							label={getUpdateLabel()}
							desc={t("settings.about.currentVersion", { version: appVersion })}
							action={!updateBusy}
							divider={false}
							onClick={updateBusy ? undefined : () => (updateStatus === "available" ? installUpdate() : checkForUpdates())}
						>
							{updateStatus === "available" && <button type="button" className="about-update-action"
								onClick={(event) => { event.stopPropagation(); installUpdate(); }}>
								{t("settings.about.installAction")}
							</button>}
						</SettingRow>
					</>
				) : (
					<SettingRow
						icon={Download}
						label={t("settings.about.updateChannelPending")}
						desc={t("settings.about.updateChannelPendingDesc")}
						divider={false}
					/>
				)}
			</div>

			{updateVersion && updateVersion !== appVersion && updateNotes && (
				<section className="about-release-notes" aria-labelledby="about-release-heading">
					<h2 id="about-release-heading">{t("settings.about.releaseNotesTitle", { version: updateVersion })}</h2>
					<Markdown skipHtml allowedElements={["h2", "h3", "h4", "p", "ul", "ol", "li", "strong", "em", "code"]} unwrapDisallowed>
						{updateNotes}
					</Markdown>
				</section>
			)}
			{(installedNotes || legacy) && (
				<section className="about-release-notes" aria-labelledby="about-installed-heading">
					<h2 id="about-installed-heading">{t("settings.about.installedReleaseTitle", { version: appVersion })}</h2>
					{installedNotes ? <Markdown skipHtml allowedElements={["h2", "h3", "h4", "p", "ul", "ol", "li", "strong", "em", "code"]} unwrapDisallowed>
						{installedNotes}
					</Markdown> : <ul>{legacy?.map((key) => <li key={key}>{t(key)}</li>)}</ul>}
				</section>
			)}

			<div className="setting-group-label setting-group-label--spaced">
				{t("settings.groups.data")}
			</div>
			<div className="setting-group">
				<SettingRow
					icon={FileDown}
					label={getExportLabel()}
					desc={t("settings.about.exportDesc")}
					action
					onClick={handleExportSettings}
				/>
				<SettingRow
					icon={Upload}
					label={getImportLabel()}
					desc={t("settings.about.importDesc")}
					action
					divider={false}
					onClick={handleImportSettings}
				/>
			</div>
		</div>
	);
}
