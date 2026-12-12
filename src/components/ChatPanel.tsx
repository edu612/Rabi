import {
	useCallback,
	useDeferredValue,
	useEffect,
	useMemo,
	useRef,
	useState,
	type FormEvent
} from "react";
import { createPortal, flushSync } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Channel, invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
	ArrowUp,
	Check,
	Clipboard,
	ExternalLink,
	FileDown,
	FileText,
	Flag,
	ImagePlus,
	LogOut,
	Menu,
	MessageCircle,
	Paperclip,
	Plus,
	Settings2,
	Sparkles,
	Square,
	Trash2,
	UserRound,
	X
} from "lucide-react";
import { t, useTranslation } from "../i18n";
import { ChatActivitySignal, type ChatActivity } from "./ChatActivity";
import { ChatMarkdown } from "./ChatMarkdown";
import { ChatModelPicker, type ChatEffort, type ChatModel } from "./ChatModelPicker";
import { ChatUsage } from "./ChatUsage";
import {
	attachmentBytes,
	attachmentPreview,
	ATTACHMENT_LIMIT,
	ATTACHMENT_MAX_BYTES,
	ATTACHMENT_TOTAL_BYTES,
	DOCUMENT_ACCEPT,
	PHOTO_ACCEPT,
	readAttachment,
	type ChatAttachment,
	type PendingAttachment
} from "../chatAttachments";
import "./ChatPanel.css";
import "./ChatPrint.css";

interface Account {
	connected: boolean;
	initials: string | null;
	generationProtocol?: number;
}

interface Message {
	role: "user" | "assistant";
	content: string;
	stopped?: boolean;
	attachments?: ChatAttachment[];
}

type ChatStreamEvent = { type: "ready" } | { type: "delta"; text: string };

interface Generation {
	requestId: string;
	ready: boolean;
	stopRequested: boolean;
}

interface ChatReply {
	answer: string;
	stopped: boolean;
}

interface SavedConversation {
	id: string;
	title: string;
	updatedAt: number;
}

const chatgptUrl = "https://chatgpt.com/";
const imagesUrl = "https://chatgpt.com/images/";
const usageUrl = "https://chatgpt.com/settings/usage";
const welcomeKey = "bloom-chatgpt-welcome-seen";

function ChatFile({ attachment, onRemove }: { attachment: ChatAttachment; onRemove?: () => void }) {
	const preview = attachmentPreview(attachment);
	return (
		<span className="bloom-chat-file" title={attachment.name}>
			{preview ? (
				<img src={preview} alt="" loading="lazy" />
			) : (
				<FileText size={15} aria-hidden="true" />
			)}
			<span>{attachment.name}</span>
			{onRemove && (
				<button
					type="button"
					className="bloom-chat-tool"
					aria-label={t("chat.removeAttachment", { name: attachment.name })}
					onClick={onRemove}
				>
					<X size={12} />
				</button>
			)}
		</span>
	);
}

function errorMessage(error: unknown) {
	switch (error) {
		case "network":
			return t("chat.errors.network");
		case "signinTimeout":
			return t("chat.errors.signinTimeout");
		case "denied":
			return t("chat.errors.denied");
		case "plan":
			return t("chat.errors.plan");
		case "codexMissing":
			return t("chat.errors.codexMissing");
		case "codexUnavailable":
			return t("chat.errors.codexUnavailable");
		case "codexFreeOnly":
			return t("chat.errors.codexFreeOnly");
		case "reconnect":
			return t("chat.errors.reconnect");
		case "usage":
			return t("chat.errors.usage");
		case "insufficientQuota":
			return t("chat.errors.insufficientQuota");
		case "usageUnavailable":
			return t("chat.errors.usageUnavailable");
		case "rateLimited":
			return t("chat.errors.rateLimited");
		case "models":
			return t("chat.errors.models");
		case "reasoningEffort":
			return t("chat.errors.reasoningEffort");
		case "pdfExport":
			return t("chat.errors.pdfExport");
		case "input":
			return t("chat.errors.input");
		case "storage":
			return t("chat.errors.storage");
		case "historyStorage":
			return t("chat.errors.historyStorage");
		case "historyFull":
			return t("chat.errors.historyFull");
		case "historyMissing":
			return t("chat.errors.historyMissing");
		case "stop":
			return t("chat.errors.stop");
		case "attachmentInvalid":
			return t("chat.errors.attachmentInvalid");
		case "attachmentCount":
			return t("chat.errors.attachmentCount");
		case "attachmentContext":
			return t("chat.errors.attachmentContext");
		case "freeAttachmentLimit":
			return t("chat.errors.freeAttachmentLimit");
		case "attachmentRejected":
			return t("chat.errors.attachmentRejected");
		case "identity":
		case "signin":
			return t("chat.errors.signin");
		case "revocation":
			return t("chat.errors.revocation");
		default:
			return t("chat.errors.generic");
	}
}

export function ChatPanel({
	active,
	customAvatar,
	onPinChange,
	onActivity,
	incomingDraft,
	onDraftReceived
}: {
	active: boolean;
	customAvatar: string;
	onPinChange: (pinned: boolean) => void;
	onActivity: (activity: ChatActivity | null) => void;
	incomingDraft?: string | null;
	onDraftReceived?: () => void;
}) {
	const { locale } = useTranslation();
	const reduceMotion = useReducedMotion();
	const [historyOpen, setHistoryOpen] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const [attachOpen, setAttachOpen] = useState(false);
	const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
	const [readingAttachment, setReadingAttachment] = useState(false);
	const [remoteAvatar, setRemoteAvatar] = useState("");
	const [failedAvatar, setFailedAvatar] = useState("");
	const [history, setHistory] = useState<SavedConversation[] | null>(null);
	const [historyPending, setHistoryPending] = useState(false);
	const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
	const [chatId, setChatId] = useState<string | null>(null);
	const [unsaved, setUnsaved] = useState(false);
	const [account, setAccount] = useState<Account | null>(null);
	const [models, setModels] = useState<ChatModel[]>([]);
	const [model, setModel] = useState("");
	const [effort, setEffort] = useState<ChatEffort | null>(null);
	const [printReply, setPrintReply] = useState<string | null>(null);
	const [pdfSaved, setPdfSaved] = useState(false);
	const [messages, setMessages] = useState<Message[]>([]);
	const [draft, setDraft] = useState("");
	const [waiting, setWaiting] = useState<{
		prompt: string;
		answer: string;
		attachments: ChatAttachment[];
	} | null>(null);
	const [stopping, setStopping] = useState(false);
	const [saving, setSaving] = useState(false);
	const [stoppedBeforeReply, setStoppedBeforeReply] = useState(false);
	const [status, setStatus] = useState<"loading" | "signingIn" | "signingOut" | null>(null);
	const [error, setError] = useState<unknown>(null);
	const [welcome, setWelcome] = useState(false);
	const [copied, setCopied] = useState(false);
	const [free, setFree] = useState(() => localStorage.getItem("rabi-chat-mode") === "free");
	const messagesRef = useRef<HTMLDivElement>(null);
	const followReply = useRef(true);
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const answerRef = useRef("");
	const generationRef = useRef<Generation | null>(null);
	const profileRef = useRef<HTMLDivElement>(null);
	const profileButtonRef = useRef<HTMLButtonElement>(null);
	const attachmentMenuRef = useRef<HTMLDivElement>(null);
	const attachmentButtonRef = useRef<HTMLButtonElement>(null);
	const documentInputRef = useRef<HTMLInputElement>(null);
	const photoInputRef = useRef<HTMLInputElement>(null);
	const attachmentReadRef = useRef(false);
	const connected = account?.connected === true;
	const supportsGeneration = (account?.generationProtocol ?? 0) >= 2;
	const supportsAttachments = (account?.generationProtocol ?? 0) >= 3;
	const supportsChatTools = (account?.generationProtocol ?? 0) >= 4;
	const supportsLocalUsage = (account?.generationProtocol ?? 0) >= 5;
	const avatar = customAvatar || remoteAvatar;
	const liveMarkdown = useDeferredValue(waiting?.answer ?? "");

	useEffect(() => {
		if (free || !connected || customAvatar) return;
		let cancelled = false;
		void invoke<string | null>("chatgpt_avatar")
			.then((portrait) => {
				if (!cancelled) setRemoteAvatar(portrait ?? "");
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [connected, customAvatar, free]);

	useEffect(() => {
		if (!active) {
			setMenuOpen(false);
			setAttachOpen(false);
		}
	}, [active]);

	useEffect(() => {
		if (!menuOpen && !attachOpen) return;
		const dismiss = (event: PointerEvent) => {
			if (!(event.target instanceof Node)) return;
			if (!profileRef.current?.contains(event.target)) setMenuOpen(false);
			if (!attachmentMenuRef.current?.contains(event.target)) setAttachOpen(false);
		};
		const handleKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			setMenuOpen(false);
			setAttachOpen(false);
			(attachOpen ? attachmentButtonRef : profileButtonRef).current?.focus();
		};
		document.addEventListener("pointerdown", dismiss);
		document.addEventListener("keydown", handleKey);
		return () => {
			document.removeEventListener("pointerdown", dismiss);
			document.removeEventListener("keydown", handleKey);
		};
	}, [menuOpen, attachOpen]);

	const report = useCallback((failure: unknown) => {
		setError(failure);
		if (failure === "reconnect") {
			setAccount(null);
			setRemoteAvatar("");
			setModels([]);
			setModel("");
			setEffort(null);
		}
	}, []);

	const loadModels = useCallback(async () => {
		const available = await invoke<ChatModel[]>(free ? "rabi_free_models" : "chatgpt_models");
		setModels(available);
		setEffort(null);
		setModel((current) =>
			available.some(({ slug }) => slug === current) ? current : (available[0]?.slug ?? "")
		);
	}, [free]);

	const initialized = useRef<boolean | null>(null);
	useEffect(() => {
		if (!active || initialized.current === free || !("__TAURI_INTERNALS__" in window)) return;
		initialized.current = free;
		setStatus("loading");
		void invoke<Account>(free ? "rabi_free_status" : "chatgpt_status")
			.then(async (initial) => {
				setAccount(initial);
				if (initial.connected) await loadModels();
			})
			.catch(report)
			.finally(() => setStatus(null));
	}, [active, free, loadModels, report]);

	useEffect(() => {
		if (!active || !incomingDraft || generationRef.current) return;
		setDraft((previous) => [previous, incomingDraft].filter(Boolean).join("\n\n").slice(0, 24000));
		onDraftReceived?.();
	}, [active, incomingDraft, onDraftReceived, waiting]);

	useEffect(() => {
		if (!active) return;
		const input = inputRef.current;
		return () => {
			input?.blur();
			onPinChange(false);
		};
	}, [active, onPinChange]);

	useEffect(() => {
		const list = messagesRef.current;
		if (active && list && followReply.current) list.scrollTop = list.scrollHeight;
	}, [active, messages, liveMarkdown, waiting?.prompt]);

	async function signIn() {
		setError(null);
		setStatus("signingIn");
		try {
			const connected = await invoke<Account>(free ? "rabi_free_login" : "chatgpt_sign_in", {
				returnMessage: t("chat.browserReturn")
			});
			setAccount(connected);
			await loadModels();
			if (!free && !localStorage.getItem(welcomeKey)) setWelcome(true);
		} catch (failure) {
			report(failure);
		} finally {
			setStatus(null);
		}
	}

	async function signOut() {
		setError(null);
		setMenuOpen(false);
		setStatus("signingOut");
		try {
			const revoked = await invoke<boolean>(free ? "rabi_free_logout" : "chatgpt_sign_out");
			setAccount(null);
			setRemoteAvatar("");
			setModels([]);
			setModel("");
			setMessages([]);
			setChatId(null);
			setDraft("");
			setAttachments([]);
			setWelcome(false);
			setCopied(false);
			setStoppedBeforeReply(false);
			if (!revoked) setError("revocation");
		} catch (failure) {
			report(failure);
		} finally {
			setStatus(null);
		}
	}

	async function send(event: FormEvent) {
		event.preventDefault();
		const prompt = draft.trim();
		if (
			!active ||
			!connected ||
			!supportsGeneration ||
			(!prompt && attachments.length === 0) ||
			(!supportsAttachments && attachments.length > 0) ||
			attachmentReadRef.current ||
			!model ||
			printReply !== null ||
			generationRef.current ||
			status ||
			historyPending
		)
			return;
		const id = chatId ?? window.crypto.randomUUID();
		const generation: Generation = {
			requestId: window.crypto.randomUUID(),
			ready: false,
			stopRequested: false
		};
		generationRef.current = generation;
		const included = attachments.map(({ name, mediaType, data }) => ({ name, mediaType, data }));
		const next = [...messages, { role: "user" as const, content: prompt, attachments: included }];
		setError(null);
		setCopied(false);
		setPdfSaved(false);
		setStoppedBeforeReply(false);
		setStopping(false);
		followReply.current = true;
		answerRef.current = "";
		setWaiting({ prompt, answer: "", attachments: included });
		setAttachOpen(false);
		onActivity("thinking");
		inputRef.current?.blur();
		const stream = new Channel<ChatStreamEvent>();
		stream.onmessage = (update) => {
			if (update.type === "ready") {
				generation.ready = true;
				if (generation.stopRequested) void deliverStop(generation);
				return;
			}
			if (!answerRef.current && update.text) onActivity("writing");
			answerRef.current += update.text;
			setWaiting({ prompt, answer: answerRef.current, attachments: included });
		};
		let completedActivity: ChatActivity | null = null;
		try {
			const response = await invoke<ChatReply>("chatgpt_send", {
				requestId: generation.requestId,
				model,
				effort,
				free,
				messages: next.slice(-41),
				stream
			});
			stream.onmessage = () => {};
			if (response.stopped && !response.answer.trim()) {
				setStoppedBeforeReply(true);
				return;
			}
			const completed = [
				...next,
				{ role: "assistant" as const, content: response.answer, stopped: response.stopped }
			];
			setSaving(true);
			setWaiting(null);
			setChatId(id);
			setMessages(completed);
			setDraft("");
			setAttachments([]);
			completedActivity = response.stopped ? null : "ready";
			onActivity(completedActivity);
			await saveConversation(id, completed);
		} catch (failure) {
			report(failure);
		} finally {
			stream.onmessage = () => {};
			generationRef.current = null;
			setSaving(false);
			setStopping(false);
			setWaiting(null);
			if (completedActivity !== "ready") onActivity(null);
		}
	}

	async function deliverStop(generation: Generation) {
		try {
			await invoke<boolean>("chatgpt_stop", { requestId: generation.requestId });
		} catch {
			if (generationRef.current !== generation) return;
			generation.stopRequested = false;
			setStopping(false);
			setError("stop");
		}
	}
	function stopGeneration() {
		const generation = generationRef.current;
		if (!generation || generation.stopRequested) return;
		generation.stopRequested = true;
		setStopping(true);
		if (generation.ready) void deliverStop(generation);
	}

	const busy =
		status !== null ||
		waiting !== null ||
		historyPending ||
		saving ||
		readingAttachment ||
		printReply !== null;
	const readyToSend = !!draft.trim() || attachments.length > 0;
	const updatedDate = useMemo(
		() =>
			new Intl.DateTimeFormat(locale, {
				month: "short",
				day: "numeric",
				hour: "numeric",
				minute: "2-digit"
			}),
		[locale]
	);
	function focusComposer() {
		void getCurrentWebviewWindow()
			.setFocus()
			.then(() => {
				const input = inputRef.current;
				if (input?.offsetParent) input.focus();
			})
			.catch(() => {});
	}
	function manageUsage() {
		void openUrl(usageUrl).catch(report);
	}
	function openSettings() {
		setMenuOpen(false);
		void invoke("open_chat_settings").catch(report);
	}
	function openWebChat() {
		setMenuOpen(false);
		void openUrl(chatgptUrl).catch(report);
	}
	function openImageStudio() {
		setAttachOpen(false);
		void openUrl(imagesUrl).catch(report);
	}

	async function exportPdf(content: string) {
		if (busy || !content.trim()) return;
		setError(null);
		setPdfSaved(false);
		onPinChange(true);
		// Mount the printable reply before WebView2 opens its save dialog.
		flushSync(() => setPrintReply(content));
		try {
			const saved = await invoke<boolean>("chat_export_pdf", { title: t("chat.savePdf") });
			setPdfSaved(saved);
		} catch {
			report("pdfExport");
		} finally {
			setPrintReply(null);
			onPinChange(false);
		}
	}

	function chooseAttachment(kind: "photo" | "document") {
		const input = (kind === "photo" ? photoInputRef : documentInputRef).current;
		if (!input || busy || !supportsAttachments) return;
		setAttachOpen(false);
		onPinChange(true);
		const picker = new AbortController();
		input.addEventListener("change", () => picker.abort(), { signal: picker.signal });
		input.addEventListener(
			"cancel",
			() => {
				picker.abort();
				onPinChange(false);
			},
			{ signal: picker.signal }
		);
		input.click();
	}

	async function addAttachments(files: File[], fromPicker = false) {
		if (
			!supportsAttachments ||
			generationRef.current ||
			attachmentReadRef.current ||
			files.length === 0
		) {
			if (fromPicker) onPinChange(false);
			return;
		}
		attachmentReadRef.current = true;
		setReadingAttachment(true);
		setError(null);
		let failure: unknown;
		const next = [...attachments];
		const contextFiles = messages.flatMap((message) => message.attachments ?? []);
		let total = [...contextFiles, ...next].reduce((sum, file) => sum + attachmentBytes(file), 0);
		try {
			for (const file of files) {
				if (next.length >= ATTACHMENT_LIMIT) {
					failure ??= "attachmentCount";
					break;
				}
				if (file.size > ATTACHMENT_MAX_BYTES) {
					failure ??= "attachmentInvalid";
					continue;
				}
				if (total + file.size > ATTACHMENT_TOTAL_BYTES) {
					failure ??= "attachmentContext";
					continue;
				}
				try {
					next.push(await readAttachment(file));
					total += file.size;
				} catch (error) {
					failure ??= error;
				}
			}
			setAttachments(next);
			if (failure) report(failure);
		} finally {
			attachmentReadRef.current = false;
			setReadingAttachment(false);
			if (fromPicker) onPinChange(false);
		}
	}
	function newConversation() {
		setChatId(null);
		setMessages([]);
		setDraft("");
		setAttachments([]);
		setCopied(false);
		setPdfSaved(false);
		setUnsaved(false);
		setError(null);
		setStoppedBeforeReply(false);
	}

	function changeMode(next: boolean) {
		if (next === free || busy || unsaved) return;
		newConversation();
		setAccount(null);
		setModels([]);
		setModel("");
		setEffort(null);
		setRemoteAvatar("");
		setWelcome(false);
		setMenuOpen(false);
		setHistoryOpen(false);
		setHistory(null);
		setConfirmDelete(null);
		localStorage.setItem("rabi-chat-mode", next ? "free" : "plan");
		setFree(next);
	}
	async function saveConversation(id: string, transcript: Message[]) {
		try {
			await invoke("chatgpt_history_save", { id, messages: transcript, free });
			setUnsaved(false);
			setHistory((previous) =>
				previous === null
					? null
					: [
							{
								id,
								title: (
									transcript[0]?.content.trim() ||
									transcript[0]?.attachments?.[0]?.name ||
									""
								)
									.replace(/\s+/g, " ")
									.slice(0, 100),
								updatedAt: Date.now()
							},
							...previous.filter((item) => item.id !== id)
						]
			);
		} catch (failure) {
			setUnsaved(true);
			report(failure);
		}
	}
	async function retrySave() {
		if (!chatId || busy) return;
		setHistoryPending(true);
		setError(null);
		try {
			await saveConversation(chatId, messages);
		} finally {
			setHistoryPending(false);
		}
	}
	async function loadHistory() {
		setHistoryPending(true);
		setError(null);
		try {
			setHistory(await invoke<SavedConversation[]>("chatgpt_history_list", { free }));
		} catch (failure) {
			setHistory(null);
			report(failure);
		} finally {
			setHistoryPending(false);
		}
	}
	function showHistory() {
		setConfirmDelete(null);
		setHistoryOpen(!historyOpen);
		if (!historyOpen) void loadHistory();
	}
	async function openConversation(id: string) {
		if (busy || unsaved) return;
		setHistoryPending(true);
		setError(null);
		try {
			const transcript = await invoke<Message[]>("chatgpt_history_open", { id, free });
			setChatId(id);
			setMessages(transcript);
			setDraft("");
			setAttachments([]);
			setCopied(false);
			setPdfSaved(false);
			setStoppedBeforeReply(false);
			followReply.current = true;
		} catch (failure) {
			report(failure);
		} finally {
			setHistoryPending(false);
		}
	}
	async function deleteConversation(id: string) {
		if (busy) return;
		setHistoryPending(true);
		setError(null);
		try {
			await invoke("chatgpt_history_delete", { id, free });
			setHistory((previous) => previous?.filter((item) => item.id !== id) ?? null);
			if (id === chatId) newConversation();
			setConfirmDelete(null);
		} catch (failure) {
			report(failure);
		} finally {
			setHistoryPending(false);
		}
	}
	function reportReply() {
		const issue = new URL("https://github.com/edu612/Rabi/issues/new");
		issue.searchParams.set("title", t("chat.reportIssueTitle"));
		issue.searchParams.set("body", t("chat.reportIssueBody"));
		void openUrl(issue.toString()).catch(report);
	}

	async function copyConversation() {
		const text = messages
			.map(({ role, content, attachments }) => {
				const label = role === "user" ? t("chat.you") : t("chat.title");
				const files = attachments?.length
					? "\n" + t("chat.attached") + ": " + attachments.map(({ name }) => name).join(", ")
					: "";
				return `${label}:\n${content}${files}`;
			})
			.join("\n\n");
		try {
			await writeText(text);
			setCopied(true);
		} catch (failure) {
			report(failure);
		}
	}
	const signInButton = (
		<button
			type="button"
			className="bloom-chat-primary"
			data-oai-siwc-button
			disabled={busy}
			onClick={() => void signIn()}
		>
			{t("chat.continue")}
		</button>
	);

	return (
		<motion.section
			className="bloom-chat-panel"
			hidden={!active}
			initial={false}
			animate={{ opacity: active ? 1 : 0, y: active || reduceMotion ? 0 : -5 }}
			transition={{ duration: reduceMotion ? 0 : 0.2, ease: "easeOut" }}
			aria-label={t("chat.title")}
			onWheel={(event) => event.stopPropagation()}
			onClick={(event) => event.stopPropagation()}
		>
			<header className="bloom-chat-header">
				<div className="bloom-chat-heading">
					<motion.button
						type="button"
						className="bloom-chat-tool bloom-chat-history-toggle"
						whileTap={reduceMotion ? undefined : { scale: 0.9 }}
						aria-label={t("chat.history")}
						title={t("chat.history")}
						aria-controls="bloom-chat-history"
						aria-expanded={historyOpen}
						onClick={showHistory}
					>
						<Menu size={17} />
					</motion.button>
					<span className="bloom-chat-mark" aria-hidden="true">
						<MessageCircle size={15} />
					</span>
					<div className="rabi-chat-modes" aria-label={t("chat.modeLabel")} role="group">
						<button type="button" aria-pressed={!free} disabled={busy || unsaved} onClick={() => changeMode(false)}>
							{t("chat.modePlan")}
						</button>
						<button type="button" aria-pressed={free} disabled={busy || unsaved} onClick={() => changeMode(true)}>
							{t("chat.modeFree")}
						</button>
					</div>
				</div>
				<div className="bloom-chat-actions">
					{messages.length > 0 && (
						<button
							type="button"
							className="bloom-chat-tool"
							title={copied ? t("chat.copied") : t("chat.copyConversation")}
							aria-label={copied ? t("chat.copied") : t("chat.copyConversation")}
							onClick={() => void copyConversation()}
						>
							{copied ? <Check size={14} /> : <Clipboard size={14} />}
						</button>
					)}
					<button
						type="button"
						className="bloom-chat-tool"
						title={t("chat.newChat")}
						aria-label={t("chat.newChat")}
						disabled={busy || unsaved || (!messages.length && !draft && !attachments.length)}
						onClick={() => {
							newConversation();
							setHistoryOpen(false);
						}}
					>
						<Plus size={16} />
					</button>
					<div className="bloom-chat-profile" ref={profileRef}>
						<button
							type="button"
							className="bloom-chat-avatar"
							ref={profileButtonRef}
							title={t("chat.accountOptions")}
							aria-label={t("chat.accountOptions")}
							aria-expanded={menuOpen}
							aria-controls="bloom-chat-account"
							onClick={() => setMenuOpen((open) => !open)}
						>
							{avatar && avatar !== failedAvatar ? (
								<img src={avatar} alt="" onError={() => setFailedAvatar(avatar)} />
							) : account?.initials ? (
								<span aria-hidden="true">{account.initials}</span>
							) : (
								<UserRound size={15} aria-hidden="true" />
							)}
						</button>
						{menuOpen && (
							<div className="bloom-chat-menu" id="bloom-chat-account">
								<button type="button" onClick={openSettings}>
									<Settings2 size={14} />
									{t("chat.openSettings")}
								</button>
								<button type="button" onClick={openWebChat}>
									<ExternalLink size={14} />
									{t("chat.openChatGPT")}
								</button>
								{connected && (
									<>
										<button
											type="button"
											onClick={() => {
												setMenuOpen(false);
												manageUsage();
											}}
										>
											{t("chat.manageUsage")}
										</button>
										<button type="button" disabled={busy || unsaved} onClick={() => void signOut()}>
											<LogOut size={14} />
											{t("chat.signOut")}
										</button>
									</>
								)}
							</div>
						)}
					</div>
				</div>
			</header>

			<div className="bloom-chat-workspace">
				<AnimatePresence initial={false}>
					{historyOpen && (
						<motion.div
							className="bloom-chat-history-drawer"
							key="history"
							initial={{ width: 0, opacity: 0 }}
							animate={{ width: 160, opacity: 1 }}
							exit={{ width: 0, opacity: 0 }}
							transition={
								reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 390, damping: 34 }
							}
						>
							<aside
								className="bloom-chat-history"
								id="bloom-chat-history"
								aria-label={t("chat.history")}
								aria-busy={historyPending}
							>
								<div className="bloom-chat-history-heading">
									<strong>{t("chat.history")}</strong>
									<button
										type="button"
										className="bloom-chat-tool"
										aria-label={t("chat.closeHistory")}
										title={t("chat.closeHistory")}
										onClick={showHistory}
									>
										<X size={12} />
									</button>
								</div>
								<div className="bloom-chat-history-scroll">
									{history === null ? (
										historyPending ? (
											<p>{t("chat.loading")}</p>
										) : (
											<button
												type="button"
												className="bloom-chat-link"
												onClick={() => void loadHistory()}
											>
												{t("chat.reloadHistory")}
											</button>
										)
									) : history.length === 0 ? (
										<p>{t("chat.historyEmpty")}</p>
									) : (
										<ul>
											{history.map(({ id, title, updatedAt }) => (
												<li key={id}>
													{confirmDelete === id ? (
														<div className="bloom-chat-delete">
															<span>{t("chat.confirmDelete")}</span>
															<div>
																<button
																	type="button"
																	className="bloom-chat-link"
																	disabled={busy}
																	onClick={() => setConfirmDelete(null)}
																>
																	{t("chat.cancel")}
																</button>
																<button
																	type="button"
																	className="bloom-chat-link"
																	disabled={busy}
																	onClick={() => void deleteConversation(id)}
																>
																	{t("chat.delete")}
																</button>
															</div>
														</div>
													) : (
														<>
															<button
																type="button"
																className="bloom-chat-history-item"
																title={title}
																aria-current={chatId === id ? "true" : undefined}
																disabled={busy || unsaved}
																onClick={() => void openConversation(id)}
															>
																<span>{title}</span>
																<time dateTime={new Date(updatedAt).toISOString()}>
																	{updatedDate.format(updatedAt)}
																</time>
															</button>
															<button
																type="button"
																className="bloom-chat-tool bloom-chat-history-remove"
																title={t("chat.delete")}
																aria-label={t("chat.deleteSpecific", { title })}
																disabled={busy}
																onClick={() => setConfirmDelete(id)}
															>
																<Trash2 size={12} />
															</button>
														</>
													)}
												</li>
											))}
										</ul>
									)}
									{unsaved && <p>{t("chat.unsavedHistory")}</p>}
								</div>
							</aside>
						</motion.div>
					)}
				</AnimatePresence>

				<div className="bloom-chat-body">
					{error != null && (
						<div className="bloom-chat-note" role="status">
							<span>{errorMessage(error)}</span>
							{(error === "usage" || error === "insufficientQuota" || error === "revocation") && (
								<button type="button" className="bloom-chat-link" onClick={manageUsage}>
									{t("chat.manageUsage")}
								</button>
							)}
						</div>
					)}
					{unsaved && (
						<div className="bloom-chat-note" role="status">
							<span>{t("chat.unsaved")}</span>
							<button
								type="button"
								className="bloom-chat-link"
								disabled={busy}
								onClick={() => void retrySave()}
							>
								{t("chat.retrySave")}
							</button>
						</div>
					)}
					{stoppedBeforeReply && (
						<div className="bloom-chat-note" role="status">
							{t("chat.responseStopped")}
						</div>
					)}
					{connected && !supportsGeneration && (
						<div className="bloom-chat-note" role="status">
							{t("chat.restartForGeneration")}
						</div>
					)}

					{!connected && messages.length === 0 ? (
						<div className="bloom-chat-connect">
							{status === "loading" ? (
								<p>{t("chat.loading")}</p>
							) : (
								<>
									<strong>{t("chat.connectTitle")}</strong>
									<p>{status === "signingIn" ? t("chat.browserPrompt") : free ? t("chat.freeHint") : t("chat.connectHint")}</p>
									{signInButton}
									{free && error === "codexMissing" && (
										<button type="button" className="bloom-chat-link" onClick={() => {
											void openUrl("https://developers.openai.com/codex/cli/").catch(report);
										}}>{t("chat.getCodex")} <ExternalLink size={11} /></button>
									)}
									<button
										type="button"
										className="bloom-chat-link"
										title={t("chat.webHint")}
										onClick={openWebChat}
									>
										{t("chat.openChatGPT")} <ExternalLink size={11} aria-hidden="true" />
									</button>
								</>
							)}
						</div>
					) : (
						<>
							{welcome && connected && (
								<div className="bloom-chat-note">
									<span>{t("chat.planHint")}</span>
									<button
										type="button"
										className="bloom-chat-link"
										onClick={() => {
											localStorage.setItem(welcomeKey, "true");
											setWelcome(false);
										}}
									>
										{t("chat.gotIt")}
									</button>
								</div>
							)}
							<div
								className="bloom-chat-messages"
								ref={messagesRef}
								role="log"
								aria-label={t("chat.messages")}
								aria-busy={waiting !== null}
								onScroll={(event) => {
									const list = event.currentTarget;
									followReply.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
								}}
							>
								{messages.length === 0 && !waiting && (
									<div className="bloom-chat-empty">
										<MessageCircle size={21} aria-hidden="true" />
										<p>{t("chat.empty")}</p>
									</div>
								)}
								{messages.map((message, i) =>
									message.role === "user" ? (
										<div key={i} className="bloom-chat-message user">
											{message.attachments?.length ? (
												<div className="bloom-chat-files pasted">
													{message.attachments.map((file, index) => (
														<ChatFile key={index} attachment={file} />
													))}
												</div>
											) : null}
											{message.content && <p>{message.content}</p>}
										</div>
									) : (
										<div key={i} className="bloom-chat-message assistant">
											<ChatMarkdown text={message.content} />
											<div className="rabi-chat-reply-actions">
												{supportsChatTools && (
													<button
														type="button"
														className="rabi-chat-reply-action"
														disabled={busy}
														title={t("chat.savePdf")}
														aria-label={t("chat.savePdf")}
														onClick={() => void exportPdf(message.content)}
													>
														<FileDown size={13} aria-hidden="true" />
														PDF
													</button>
												)}
												<button
													type="button"
													className="rabi-chat-reply-action"
													title={t("chat.reportResponse")}
													onClick={reportReply}
												>
													<Flag size={13} aria-hidden="true" />
													{t("chat.reportResponse")}
												</button>
											</div>
											{message.stopped && (
												<span className="bloom-chat-interrupted">{t("chat.responseStopped")}</span>
											)}
										</div>
									)
								)}
								{waiting && (
									<>
										<motion.div
											className="bloom-chat-message user"
											initial={reduceMotion ? false : { opacity: 0, y: 5 }}
											animate={{ opacity: 1, y: 0 }}
											transition={{ duration: 0.18 }}
										>
											{waiting.attachments.length > 0 && (
												<div className="bloom-chat-files pasted">
													{waiting.attachments.map((file, index) => (
														<ChatFile key={index} attachment={file} />
													))}
												</div>
											)}
											{waiting.prompt && <p>{waiting.prompt}</p>}
										</motion.div>
										<motion.div
											className="bloom-chat-message assistant"
											initial={reduceMotion ? false : { opacity: 0, y: 3 }}
											animate={{ opacity: 1, y: 0 }}
											transition={{ duration: 0.22 }}
										>
											{liveMarkdown && <ChatMarkdown text={liveMarkdown} />}
											<div className="bloom-chat-progress" role="status">
												{stopping ? (
													t("chat.stopping")
												) : (
													<ChatActivitySignal activity={waiting.answer ? "writing" : "thinking"} />
												)}
											</div>
										</motion.div>
									</>
								)}
							</div>

							{connected ? (
								<>
									<form
										className="bloom-chat-form"
										onSubmit={(event) => void send(event)}
										onPaste={(event) => {
											if (!supportsAttachments || busy) return;
											const photos = Array.from(event.clipboardData.files).filter((file) =>
												file.type.startsWith("image/")
											);
											if (photos.length > 0) {
												event.preventDefault();
												void addAttachments(photos);
											}
										}}
									>
										<AnimatePresence initial={false}>
											{attachments.length > 0 && !waiting && (
												<motion.div
													className="bloom-chat-files pending"
													key="draft-files"
													initial={{ opacity: 0, height: 0 }}
													animate={{ opacity: 1, height: "auto" }}
													exit={{ opacity: 0, height: 0 }}
													transition={{ duration: reduceMotion ? 0 : 0.18 }}
												>
													{attachments.map((file) => (
														<motion.div
															key={file.id}
															layout={reduceMotion ? false : "position"}
															initial={reduceMotion ? false : { opacity: 0, scale: 0.9, y: 3 }}
															animate={{ opacity: 1, scale: 1, y: 0 }}
														>
															<ChatFile
																attachment={file}
																onRemove={
																	busy
																		? undefined
																		: () =>
																				setAttachments((previous) =>
																					previous.filter((item) => item.id !== file.id)
																				)
																}
															/>
														</motion.div>
													))}
												</motion.div>
											)}
										</AnimatePresence>
										<div className="bloom-chat-composer-row">
											<div className="bloom-chat-attach" ref={attachmentMenuRef}>
												{(["document", "photo"] as const).map((kind) => (
													<input
														key={kind}
														type="file"
														hidden
														multiple
														tabIndex={-1}
														ref={kind === "photo" ? photoInputRef : documentInputRef}
														accept={kind === "photo" ? PHOTO_ACCEPT : DOCUMENT_ACCEPT}
														onChange={(event) => {
															const files = Array.from(event.currentTarget.files ?? []);
															event.currentTarget.value = "";
															void addAttachments(files, true);
														}}
													/>
												))}
												<motion.button
													type="button"
													className="bloom-chat-tool bloom-chat-attach-toggle"
													ref={attachmentButtonRef}
													aria-label={t("chat.addAttachment")}
													title={t("chat.addAttachment")}
													aria-controls="bloom-chat-attach-menu"
													aria-expanded={attachOpen}
													disabled={busy || !supportsAttachments}
													onClick={() => setAttachOpen((open) => !open)}
													whileTap={reduceMotion ? undefined : { scale: 0.9 }}
												>
													<motion.span animate={{ rotate: attachOpen && !reduceMotion ? 45 : 0 }}>
														<Plus size={17} />
													</motion.span>
												</motion.button>
												<AnimatePresence>
													{attachOpen && (
														<motion.div
															id="bloom-chat-attach-menu"
															className="bloom-chat-menu bloom-chat-attach-menu"
															initial={reduceMotion ? false : { opacity: 0, y: 7, scale: 0.94 }}
															animate={{ opacity: 1, y: 0, scale: 1 }}
															exit={{ opacity: 0, y: 4 }}
															transition={
																reduceMotion
																	? { duration: 0 }
																	: { type: "spring", stiffness: 440, damping: 29 }
															}
														>
															<span className="bloom-chat-attach-label">
																{t("chat.addAttachment")}
															</span>
															<button type="button" onClick={() => chooseAttachment("document")}>
																<Paperclip size={14} />
																{t("chat.attachDocuments")}
															</button>
															<button type="button" onClick={() => chooseAttachment("photo")}>
																<ImagePlus size={14} />
																{t("chat.attachPhotos")}
															</button>
															<button type="button" onClick={openImageStudio}>
																<Sparkles size={14} aria-hidden="true" />
																{t("chat.createImageWeb")}
																<ExternalLink
																	size={11}
																	className="rabi-chat-menu-external"
																	aria-hidden="true"
																/>
															</button>
														</motion.div>
													)}
												</AnimatePresence>
											</div>
											<textarea
												rows={1}
												maxLength={8000}
												ref={inputRef}
												value={draft}
												onChange={(event) => setDraft(event.target.value)}
												onPointerDown={focusComposer}
												onFocus={() => onPinChange(true)}
												onBlur={() => onPinChange(false)}
												aria-label={t("chat.placeholder")}
												placeholder={t("chat.placeholder")}
												readOnly={waiting !== null || saving}
												onKeyDown={(event) => {
													if (
														event.key === "Enter" &&
														!event.shiftKey &&
														!event.nativeEvent.isComposing
													) {
														event.preventDefault();
														void send(event);
													}
												}}
											/>
											<button
												type={waiting ? "button" : "submit"}
												className="bloom-chat-send"
												disabled={
													waiting ? stopping : busy || !supportsGeneration || !model || !readyToSend
												}
												title={waiting ? t("chat.stopGeneration") : t("chat.send")}
												aria-label={waiting ? t("chat.stopGeneration") : t("chat.send")}
												onClick={waiting ? stopGeneration : undefined}
											>
												{waiting ? (
													<Square size={10} fill="currentColor" strokeWidth={1.8} />
												) : (
													<ArrowUp size={16} />
												)}
											</button>
										</div>
									</form>
									<footer className="bloom-chat-footer">
										{printReply ||
										pdfSaved ||
										readingAttachment ||
										(supportsGeneration && !supportsAttachments) ? (
											<span role="status">
												{printReply
													? t("chat.savingPdf")
													: pdfSaved
														? t("chat.pdfSaved")
														: readingAttachment
															? t("chat.readingAttachment")
															: t("chat.restartForAttachments")}
											</span>
										) : free ? <span>{t("chat.freeUsage")}</span> : (
											active && (
												<ChatUsage
													available={supportsLocalUsage}
													replyCount={messages.length}
													onManage={manageUsage}
												/>
											)
										)}
										{!free && models.length > 0 ? (
											active && (
												<ChatModelPicker
													models={models}
													model={model}
													effort={effort}
													disabled={busy}
													onEffort={setEffort}
													onModel={(slug) => {
														setModel(slug);
														setEffort(null);
													}}
												/>
											)
										) : (
											<button
												type="button"
												className="bloom-chat-link"
												disabled={busy}
												onClick={() => {
													setStatus("loading");
													setError(null);
													void loadModels()
														.catch(report)
														.finally(() => setStatus(null));
												}}
											>
												{t("chat.retryModels")}
											</button>
										)}
									</footer>
								</>
							) : (
								<div className="bloom-chat-footer">
									<span>
										{status === "signingIn" ? t("chat.browserPrompt") : t("chat.readOnly")}
									</span>
									{signInButton}
								</div>
							)}
						</>
					)}
				</div>
			</div>
			{printReply &&
				createPortal(
					<article className="rabi-chat-print">
						<ChatMarkdown text={printReply} />
					</article>,
					document.body
				)}
		</motion.section>
	);
}
