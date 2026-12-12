import { Bot, Cat, Rabbit } from "lucide-react";
import { t, useTranslation } from "../i18n";
import type { MascotCharacter } from "../mascot";
import { SettingsChoice } from "../settings/ThemeSelector";

export function MascotCharacterChoice({ value, onSelect, disabled }: {
	value: MascotCharacter;
	onSelect: (character: string) => void;
	disabled?: boolean;
}) {
	useTranslation();
	return <SettingsChoice label={t("mascot.character")} value={value} onSelect={onSelect} disabled={disabled} choices={[
		{ id: "rabbit", name: t("mascot.rabbit"), icon: Rabbit },
		{ id: "cat", name: t("mascot.cat"), icon: Cat },
		{ id: "robot", name: t("mascot.robot"), icon: Bot }
	]} />;
}
