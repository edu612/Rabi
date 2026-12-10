import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, RotateCcw, SlidersHorizontal } from "lucide-react";
import { t, useTranslation } from "../i18n";
import "./ChatModelPicker.css";

const effortLabels = {
	none: "chat.effortNone",
	minimal: "chat.effortMinimal",
	low: "chat.effortLow",
	medium: "chat.effortMedium",
	high: "chat.effortHigh",
	xhigh: "chat.effortExtraHigh",
	max: "chat.effortMaximum"
} as const;

export type ChatEffort = keyof typeof effortLabels;

export interface ChatModel {
	slug: string;
	display_name: string;
	reasoning_efforts?: ChatEffort[];
}

interface Props {
	models: ChatModel[];
	model: string;
	effort: ChatEffort | null;
	disabled: boolean;
	onModel: (slug: string) => void;
	onEffort: (effort: ChatEffort | null) => void;
}

export function ChatModelPicker({ models, model, effort, disabled, onModel, onEffort }: Props) {
	useTranslation();
	const reduceMotion = useReducedMotion();
	const [open, setOpen] = useState<"model" | "effort" | null>(null);
	const root = useRef<HTMLDivElement>(null);
	const modelTrigger = useRef<HTMLButtonElement>(null);
	const effortTrigger = useRef<HTMLButtonElement>(null);
	const selected = models.find(({ slug }) => slug === model);
	const available = new Set(selected?.reasoning_efforts);
	const levels = (Object.keys(effortLabels) as ChatEffort[]).filter((level) =>
		available.has(level)
	);
	const effortName = effort ? t(effortLabels[effort]) : t("chat.effortAutomatic");
	const activeLevel = effort ? levels.indexOf(effort) : -1;

	useEffect(() => {
		if (!open) return;
		const closeOutside = (event: PointerEvent) => {
			if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(null);
		};
		const escape = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			setOpen(null);
			(open === "model" ? modelTrigger : effortTrigger).current?.focus();
		};
		document.addEventListener("pointerdown", closeOutside);
		document.addEventListener("keydown", escape);
		return () => {
			document.removeEventListener("pointerdown", closeOutside);
			document.removeEventListener("keydown", escape);
		};
	}, [open]);

	return (
		<div
			className="rabi-model-picker"
			ref={root}
			onBlur={(event) => {
				if (
					event.relatedTarget instanceof Node &&
					!event.currentTarget.contains(event.relatedTarget)
				)
					setOpen(null);
			}}
		>
			<button
				type="button"
				className="rabi-chat-trigger"
				aria-expanded={open === "model"}
				aria-controls="rabi-model-options"
				aria-label={t("chat.modelWithName", { name: selected?.display_name ?? "" })}
				ref={modelTrigger}
				disabled={disabled}
				onClick={() => setOpen(open === "model" ? null : "model")}
			>
				<span>{selected?.display_name ?? t("chat.model")}</span>
				<ChevronDown size={12} aria-hidden="true" />
			</button>
			{levels.length > 0 && (
				<button
					type="button"
					className="rabi-chat-trigger"
					aria-expanded={open === "effort"}
					aria-controls="rabi-model-effort"
					aria-label={t("chat.effortWithName", { name: effortName })}
					ref={effortTrigger}
					disabled={disabled}
					onClick={() => setOpen(open === "effort" ? null : "effort")}
				>
					<SlidersHorizontal size={11} aria-hidden="true" />
					<span>{effortName}</span>
				</button>
			)}
			<AnimatePresence initial={false} mode="wait">
				{open && !disabled && (
					<motion.div
						key={open}
						className="rabi-chat-popover"
						id={open === "model" ? "rabi-model-options" : "rabi-model-effort"}
						role="group"
						aria-label={t(open === "model" ? "chat.model" : "chat.effort")}
						initial={reduceMotion ? false : { opacity: 0, y: 5, scale: 0.98 }}
						animate={{ opacity: 1, y: 0, scale: 1 }}
						exit={{ opacity: 0, y: reduceMotion ? 0 : 4 }}
						transition={
							reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 480, damping: 34 }
						}
					>
						{open === "model" ? (
							<>
								<div className="rabi-model-popover-title">{t("chat.model")}</div>
								<div className="rabi-model-options">
									{models.map(({ slug, display_name }) => (
										<button
											type="button"
											key={slug}
											aria-pressed={slug === model}
											onClick={() => {
												if (slug !== model) onModel(slug);
												setOpen(null);
												modelTrigger.current?.focus();
											}}
										>
											<span>{display_name}</span>
											{slug === model && <Check size={13} aria-hidden="true" />}
										</button>
									))}
								</div>
							</>
						) : (
							<>
								<div className="rabi-effort-header">
									<div>
										<div className="rabi-model-popover-title">{t("chat.effort")}</div>
										<strong>{effortName}</strong>
									</div>
									<button
										type="button"
										className="bloom-chat-tool"
										aria-label={t("chat.effortAutomatic")}
										title={t("chat.effortAutomatic")}
										disabled={!effort}
										onClick={() => onEffort(null)}
									>
										<RotateCcw size={13} aria-hidden="true" />
									</button>
								</div>
								<div className="rabi-effort-levels">
									{levels.map((level, index) => (
										<button
											type="button"
											key={level}
											aria-pressed={level === effort}
											data-filled={index <= activeLevel}
											aria-label={t(effortLabels[level])}
											title={t(effortLabels[level])}
											onClick={() => onEffort(level)}
										/>
									))}
								</div>
								{levels.length > 1 && (
									<div className="rabi-effort-range" aria-hidden="true">
										<span>{t(effortLabels[levels[0]])}</span>
										<span>{t(effortLabels[levels[levels.length - 1]])}</span>
									</div>
								)}
							</>
						)}
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}
