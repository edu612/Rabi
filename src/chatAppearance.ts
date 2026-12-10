export const chatPanelSetting = "bloom-notch-chat-enabled";
export const chatAvatarSetting = "bloom-chat-avatar";

export function normalizeChatAvatar(value: unknown): string {
	return typeof value === "string" &&
		value.length <= 65_536 &&
		/^data:image\/(?:png|webp);base64,[a-z\d+/]+=*$/i.test(value)
		? value
		: "";
}
