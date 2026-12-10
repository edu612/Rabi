export interface TrayApp {
	name: string;
	path: string;
	tray_ids: string[];
	tray_names?: string[];
}

export function trayIconLabel(app: TrayApp, index: number): string {
	return app.tray_names?.[index]?.trim() || app.name;
}
