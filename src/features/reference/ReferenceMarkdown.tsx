import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Notes are local text, not a source of network requests or navigation.
export default function ReferenceMarkdown({ children }: { children: string }) {
  return <div className="reference-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    a: ({ children, href }) => <span>{children}{href && <small> ({href})</small>}</span>,
    img: ({ alt }) => <span>{alt ?? ""}</span>
  }}>{children}</ReactMarkdown></div>;
}
