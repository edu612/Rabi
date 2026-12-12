import { getIdentifier } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import * as windowsAutostart from "@tauri-apps/plugin-autostart";
import { t } from "./i18n";

export async function isStoreBuild() {
	return (await getIdentifier()) === "app.rabi.store";
}

export async function isEnabled() {
	return (await isStoreBuild())
		? invoke<boolean>("store_startup")
		: windowsAutostart.isEnabled();
}

async function setStartup(enabled: boolean) {
	if (await isStoreBuild()) {
		const changed = await invoke<boolean>("store_startup", { enabled });
		if (changed !== enabled) throw new Error(t("settings.general.storeStartupManagedByWindows"));
	} else if (enabled) {
		await windowsAutostart.enable();
	} else {
		await windowsAutostart.disable();
	}
}

export const enable = () => setStartup(true);
export const disable = () => setStartup(false);
