import React, { useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import "./message-content.scss";
import CodeBlock from "@/components/CodeBlock";

// Separa los bloques ``` (incluido uno sin cerrar al final) del resto del texto
const FENCE_REGEX = /(```[\s\S]*?(?:```|$))/g;

/**
 * Prepara el markdown de la IA antes de renderizarlo:
 * - Convierte los delimitadores \[...\] y \(...\) que usa Gemini a $$...$$ y $...$
 * - Durante la animación de escritura, cierra un bloque de código abierto y
 *   oculta una fórmula $$ incompleta para que no se renderice a medias.
 */
const prepareMarkdown = (content, isStreaming) => {
    const parts = String(content ?? "").split(FENCE_REGEX);

    // Índices pares = texto normal, impares = bloques de código (no se tocan)
    for (let i = 0; i < parts.length; i += 2) {
        parts[i] = parts[i]
            .replace(/\\\[([\s\S]+?)\\\]/g, (_, math) => `$$${math}$$`)
            .replace(/\\\(([\s\S]+?)\\\)/g, (_, math) => `$${math}$`);
    }

    if (isStreaming) {
        const last = parts.length - 1;
        const segment = parts[last];
        if (last % 2 === 1) {
            const isClosed = segment.length >= 6 && segment.endsWith("```");
            if (!isClosed) parts[last] = `${segment}\n\`\`\``;
        } else if (((segment.match(/\$\$/g) || []).length) % 2 === 1) {
            parts[last] = segment.slice(0, segment.lastIndexOf("$$"));
        }
    }

    return parts.join("");
};

// Plugin remark: una fórmula $$...$$ escrita en la misma línea se muestra en modo bloque (centrada)
const remarkInlineDisplayMath = () => (tree, file) => {
    const source = String(file.value);
    const walk = (node) => {
        if (node.type === "inlineMath" && node.position) {
            if (source.startsWith("$$", node.position.start.offset)) {
                node.data = node.data || {};
                node.data.hProperties = { className: ["language-math", "math-display"] };
            }
        }
        node.children?.forEach(walk);
    };
    walk(tree);
};

// Extrae el texto plano de un nodo hast
const getNodeText = (node) =>
    node.type === "text" ? node.value : (node.children || []).map(getNodeText).join("");

const remarkPlugins = [remarkGfm, remarkMath, remarkInlineDisplayMath];
const rehypePlugins = [
    [rehypeKatex, { throwOnError: false, strict: "ignore", errorColor: "#ef4444" }],
];

const markdownComponents = {
    // Bloques de código: ```lenguaje ... ```
    pre({ node }) {
        const codeNode = node?.children?.find((child) => child.tagName === "code");
        if (!codeNode) return null;
        const classes = codeNode.properties?.className || [];
        const langClass = classes.find((c) => String(c).startsWith("language-"));
        const language = langClass ? String(langClass).replace("language-", "") : "";
        const code = getNodeText(codeNode).replace(/\n$/, "");
        return <CodeBlock language={language} code={code} />;
    },
    // Código en línea: `texto`
    code({ children }) {
        return (
            <code className="message__inline-code bg-gray-200 dark:bg-gray-700 dark:text-gray-200">
                {children}
            </code>
        );
    },
    a: ({ href, children }) => (
        <a href={href} target="_blank" rel="noopener noreferrer" className="message__link">
            {children}
        </a>
    ),
};

const MessageContent = React.memo(({ role, content, isLoading, isLast, isStreaming }) => {
    const markdown = useMemo(
        () => (role === "assistant" ? prepareMarkdown(content, isStreaming) : content),
        [role, content, isStreaming]
    );

    return (
        <div className={`flex ${role === "user" ? "justify-end" : "justify-start"}`}>
            <div
                className={`message__bubble p-2.5 rounded-3xl ${role === "user"
                    ? "message__user dark:text-gray-200 dark:bg-gray-800 mt-4"
                    : "message__assistant  dark:text-gray-200"
                    }`}
            >
                {content ? (
                    role === "assistant" ? (
                        <div className="message__markdown">
                            <ReactMarkdown
                                remarkPlugins={remarkPlugins}
                                rehypePlugins={rehypePlugins}
                                components={markdownComponents}
                            >
                                {markdown}
                            </ReactMarkdown>
                        </div>
                    ) : (
                        <span className="p-2 items-center block">{content}</span>
                    )
                ) : isLoading && role === "assistant" && isLast ? (
                    <div className="ml-2 w-3.5 h-3.5 bg-gray-900 rounded-full animate-pulse dark:bg-gray-200" />
                ) : null}
            </div>
        </div>
    );
});

MessageContent.displayName = "MessageContent";

export default MessageContent;
