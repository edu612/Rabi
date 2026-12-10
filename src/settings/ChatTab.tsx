import { useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink, History, MessageCircle, UserRound } from "lucide-react";
import { t, useTranslation } from "../i18n";
import "./ChatTab.css";

async function makeAvatar(file: File): Promise<string> {
	if (
		!["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
		file.size > 8 * 1024 * 1024
	) {
		throw new Error("Unsupported avatar");
	}
	const image = await createImageBitmap(file);
	try {
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = 128;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Missing canvas context");
		const size = Math.min(image.width, image.height);
		ctx.drawImage(
			image,
			(image.width - size) / 2,
			(image.height - size) / 2,
			size,
			size,
			0,
			0,
			128,
			128
		);
		return canvas.toDataURL("image/webp", 0.88);
	} finally {
		image.close();
	}
}

export function ChatTab({
	enabled,
	canToggle,
	onToggle,
	avatar,
	onAvatarChange
}: {
	enabled: boolean;
	canToggle: boolean;
	onToggle: () => void;
	avatar: string;
	onAvatarChange: (value: string) => Promise<boolean>;
}) {
	useTranslation();
	const fileInput = useRef<HTMLInputElement>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	async function changeAvatar(file?: File) {
		setError("");
		setBusy(true);
		try {
			const value = file ? await makeAvatar(file) : "";
			if (!(await onAvatarChange(value))) setError(t("chat.avatarError"));
		} catch {
			setError(t("chat.avatarError"));
		} finally {
			setBusy(false);
		}
	}

	function link(url: string) {
		setError("");
		void openUrl(url).catch(() => setError(t("chat.errors.generic")));
	}

	return (
		<div className="chat-settings">
			<section className="chat-settings-card chat-settings-profile">
				<div className="chat-settings-avatar" aria-hidden="true">
					{avatar ? <img src={avatar} alt="" /> : <UserRound size={22} />}
				</div>
				<div>
					<h2>{t("chat.profilePhoto")}</h2>
					<p>{t("chat.profilePhotoHint")}</p>
					<div className="chat-settings-actions">
						<button type="button" disabled={busy} onClick={() => fileInput.current?.click()}>
							{t("chat.choosePhoto")}
						</button>
						{avatar && (
							<button type="button" disabled={busy} onClick={() => void changeAvatar()}>
								{t("chat.useAccountPhoto")}
							</button>
						)}
						<input
							ref={fileInput}
							type="file"
							accept="image/png,image/jpeg,image/webp"
							hidden
							onChange={(event) => {
								const file = event.currentTarget.files?.[0];
								event.currentTarget.value = "";
								if (file) void changeAvatar(file);
							}}
						/>
					</div>
				</div>
			</section>

			<section className="chat-settings-card chat-settings-list">
				<div className="chat-settings-row">
					<MessageCircle size={17} aria-hidden="true" />
					<div>
						<h2>{t("chat.showInIsland")}</h2>
						<p>{t("chat.showInIslandHint")}</p>
					</div>
					<label
						className="toggle-switch"
						title={!canToggle ? t("ui.notchTab.atLeastOnePanel") : undefined}
					>
						<input
							type="checkbox"
							checked={enabled}
							disabled={!canToggle}
							onChange={onToggle}
							aria-label={t("chat.showInIsland")}
						/>
						<span className="slider" />
					</label>
				</div>
				<div className="chat-settings-row">
					<History size={17} aria-hidden="true" />
					<div>
						<h2>{t("chat.history")}</h2>
						<p>{t("chat.settingsHistoryHint")}</p>
					</div>
				</div>
			</section>

			<div className="chat-settings-actions">
				<button type="button" onClick={() => link("https://chatgpt.com/")}>
					{t("chat.openChatGPT")} <ExternalLink size={12} />
				</button>
				<button type="button" onClick={() => link("https://chatgpt.com/settings/usage")}>
					{t("chat.manageUsage")} <ExternalLink size={12} />
				</button>
			</div>
			{error && (
				<p className="chat-settings-error" role="status">
					{error}
				</p>
			)}
		</div>
	);
}
