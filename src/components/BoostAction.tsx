import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { t, tCount, useTranslation } from "../i18n";

export function useBoost() {
	const running = useRef(false);
	const [working, setWorking] = useState(false);
	const [notice, setNotice] = useState<{ message: string } | null>(null);

	useEffect(() => {
		if (!notice) return;
		const timeout = window.setTimeout(() => setNotice(null), 4200);
		return () => clearTimeout(timeout);
	}, [notice]);

	async function clean() {
		if (running.current) return;
		running.current = true;
		setWorking(true);
		setNotice(null);
		const [result] = await Promise.all([
			invoke<{ files: number }>("boost_temporary_files").catch(() => null),
			new Promise((resolve) => window.setTimeout(resolve, 900))
		]);
		const message = !result ? t("cleanup.boostFailed") : result.files === 0
			? t("cleanup.noTemporaryFiles") : tCount("cleanup.temporariesRemoved", result.files);
		setNotice({ message });
		setWorking(false);
		running.current = false;
	}

	return { working, clean, notice };
}

export function BoostAction({ working, onClean }: { working: boolean; onClean: () => void }) {
	useTranslation();
	return (
		<button type="button" className="cc-action cc-boost-action" data-working={working} aria-busy={working}
			disabled={working} onClick={onClean} title={t("cleanup.oneClickHint")}
			aria-label={t("cleanup.oneClickHint")}>
			<img src="/bloom.png" alt="" draggable={false} />
		</button>
	);
}
