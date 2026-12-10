import { memo } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const markdownComponents: Components = {
	a({ href, children }) {
		if (!href || !/^https?:\/\//i.test(href)) return <span>{children}</span>;
		return (
			<a
				href={href}
				onAuxClick={(event) => event.preventDefault()}
				onClick={(event) => {
					event.preventDefault();
					void openUrl(href).catch(() => {});
				}}
			>
				{children}
			</a>
		);
	},
	table({ children }) {
		return (
			<div className="bloom-chat-table">
				<table>{children}</table>
			</div>
		);
	}
};

// Model text stays inert. Images would make background requests to sites cited in a reply.
export const ChatMarkdown = memo(function ChatMarkdown({ text }: { text: string }) {
	return (
		<div className="bloom-chat-markdown">
			<Markdown
				skipHtml
				disallowedElements={["img"]}
				remarkPlugins={[remarkGfm]}
				components={markdownComponents}
			>
				{text}
			</Markdown>
		</div>
	);
});
