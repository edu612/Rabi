export interface ChatAttachment {
	name: string;
	mediaType: string;
	data: string;
}

export interface PendingAttachment extends ChatAttachment {
	id: string;
}

const imageTypes: Record<string, string> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	webp: "image/webp"
};

const documentTypes: Record<string, string> = {
	pdf: "application/pdf",
	docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	csv: "text/csv",
	json: "application/json",
	md: "text/markdown",
	txt: "text/plain",
	log: "text/plain",
	js: "text/plain",
	ts: "text/plain",
	py: "text/plain",
	rs: "text/plain",
	css: "text/plain",
	html: "text/plain"
};

export const PHOTO_ACCEPT = Object.keys(imageTypes)
	.map((extension) => "." + extension)
	.join(",");
export const DOCUMENT_ACCEPT = Object.keys(documentTypes)
	.map((extension) => "." + extension)
	.join(",");
export const ATTACHMENT_LIMIT = 4;
export const ATTACHMENT_TOTAL_BYTES = 12 * 1024 * 1024;
export const ATTACHMENT_MAX_BYTES = 8 * 1024 * 1024;

const acceptedImages = new Set(Object.values(imageTypes));

export function attachmentPreview(attachment: ChatAttachment): string | undefined {
	return acceptedImages.has(attachment.mediaType)
		? "data:" + attachment.mediaType + ";base64," + attachment.data
		: undefined;
}

export function attachmentBytes(attachment: ChatAttachment): number {
	const padding = attachment.data.endsWith("==") ? 2 : attachment.data.endsWith("=") ? 1 : 0;
	return (attachment.data.length / 4) * 3 - padding;
}

export async function readAttachment(file: File): Promise<PendingAttachment> {
	const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
	const mediaType = Object.prototype.hasOwnProperty.call(imageTypes, extension)
		? imageTypes[extension]
		: Object.prototype.hasOwnProperty.call(documentTypes, extension)
			? documentTypes[extension]
			: acceptedImages.has(file.type)
				? file.type
				: undefined;
	if (!mediaType || file.size === 0 || file.size > ATTACHMENT_MAX_BYTES) throw "attachmentInvalid";
	const data = await new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			const url = typeof reader.result === "string" ? reader.result : "";
			const separator = url.indexOf(",");
			if (separator >= 0 && url.length > separator + 1) resolve(url.slice(separator + 1));
			else reject("attachmentInvalid");
		};
		reader.onerror = () => reject("attachmentInvalid");
		reader.onabort = () => reject("attachmentInvalid");
		reader.readAsDataURL(file);
	});
	const name =
		file.name || "image." + (mediaType === "image/jpeg" ? "jpg" : mediaType.split("/").pop());
	return { id: window.crypto.randomUUID(), name, mediaType, data };
}
