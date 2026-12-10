import { t, useTranslation } from "../i18n";
import { AgentLogo } from "./AgentAlert";

export type ChatActivity = "thinking" | "writing" | "ready";

export function ChatActivitySignal({ activity }: { activity: ChatActivity }) {
	useTranslation();
	return (
		<span className={"bloom-chat-signal is-" + activity}>
			<span className="bloom-chat-provider-mark" aria-hidden="true">
				<AgentLogo agent="codex" />
			</span>
			<span>
				{activity === "ready"
					? t("chat.responseReady")
					: activity === "writing"
						? t("chat.writing")
						: t("chat.thinking")}
			</span>
		</span>
	);
}
