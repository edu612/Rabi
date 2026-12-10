import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChartNoAxesColumnIncreasing, ChevronDown, ExternalLink } from "lucide-react";
import { t, useTranslation } from "../i18n";
import "./ChatUsage.css";

interface UsageSummary {
	fiveHourReplies: number;
	sevenDayReplies: number;
	sevenDayTokens: number | null;
}

interface Props {
	available: boolean;
	replyCount: number;
	onManage: () => void;
}

export function ChatUsage({ available, replyCount, onManage }: Props) {
	const { locale } = useTranslation();
	const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);
	const reduceMotion = useReducedMotion();
	const [open, setOpen] = useState(false);
	const [summary, setSummary] = useState<UsageSummary | null>(null);
	const [unavailable, setUnavailable] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		if (!open || !available) return;
		let ignore = false;
		void invoke<UsageSummary>("chatgpt_usage")
			.then((usage) => {
				if (ignore) return;
				setSummary(usage);
				setUnavailable(false);
			})
			.catch(() => {
				if (ignore) return;
				setSummary(null);
				setUnavailable(true);
			});
		return () => {
			ignore = true;
		};
	}, [open, available, replyCount]);

	useEffect(() => {
		if (!open) return;
		const outside = (event: PointerEvent) => {
			if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
		};
		document.addEventListener("pointerdown", outside);
		return () => document.removeEventListener("pointerdown", outside);
	}, [open]);

	return (
		<div
			className="rabi-chat-usage"
			ref={root}
			onBlur={(event) => {
				if (
					event.relatedTarget instanceof Node &&
					!event.currentTarget.contains(event.relatedTarget)
				)
					setOpen(false);
			}}
			onKeyDown={(event) => {
				if (event.key !== "Escape" || !open) return;
				event.stopPropagation();
				setOpen(false);
				trigger.current?.focus();
			}}
		>
			<button
				type="button"
				className="rabi-chat-trigger"
				ref={trigger}
				title={t("chat.usingPlan")}
				aria-expanded={open}
				aria-controls="rabi-chat-usage-details"
				onClick={() => setOpen((current) => !current)}
			>
				<ChartNoAxesColumnIncreasing size={12} aria-hidden="true" />
				<span>{t("chat.planUsage")}</span>
				<ChevronDown size={12} aria-hidden="true" />
			</button>
			<AnimatePresence initial={false}>
				{open && (
					<motion.div
						id="rabi-chat-usage-details"
						className="rabi-chat-popover"
						role="group"
						aria-label={t("chat.planUsage")}
						initial={reduceMotion ? false : { opacity: 0, y: 5, scale: 0.98 }}
						animate={{ opacity: 1, y: 0, scale: 1 }}
						exit={{ opacity: 0, y: reduceMotion ? 0 : 4 }}
						transition={
							reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 480, damping: 34 }
						}
					>
						<div className="rabi-chat-usage-heading">{t("chat.rabiUsage")}</div>
						<div aria-live="polite">
							{summary ? (
								<>
									<p className="rabi-chat-usage-caption">{t("chat.usageCompleted")}</p>
									<dl className="rabi-chat-usage-rows">
										<div>
											<dt>{t("chat.usageFiveHours")}</dt>
											<dd>{format.format(summary.fiveHourReplies)}</dd>
										</div>
										<div>
											<dt>{t("chat.usageSevenDays")}</dt>
											<dd>{format.format(summary.sevenDayReplies)}</dd>
										</div>
										{summary.sevenDayTokens !== null && (
											<div>
												<dt>{t("chat.usageTokens")}</dt>
												<dd>{format.format(summary.sevenDayTokens)}</dd>
											</div>
										)}
									</dl>
								</>
							) : (
								<p className="rabi-chat-usage-caption">
									{!available || unavailable ? t("chat.localUsageUnavailable") : t("chat.loading")}
								</p>
							)}
						</div>
						<button
							type="button"
							className="rabi-chat-usage-manage"
							onClick={() => {
								setOpen(false);
								trigger.current?.focus();
								onManage();
							}}
						>
							<span>
								<strong>{t("chat.manageUsage")}</strong>
								<small>{t("chat.usageLimitsCredits")}</small>
							</span>
							<ExternalLink size={13} aria-hidden="true" />
						</button>
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}
