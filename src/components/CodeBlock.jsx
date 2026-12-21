import { useState } from 'react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { dracula, oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { useDarkMode } from '@/context/DarkModeContext';

// Bloque de código con etiqueta de lenguaje, botón "Copiar código" y resaltado de sintaxis
const CodeBlock = ({ language, code }) => {
    const { darkMode } = useDarkMode();
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch (err) {
            console.error('Error al copiar el código:', err);
        }
    };

    return (
        <div className="message__code-wrapper my-2 rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700">
            <div className="flex items-center justify-between px-4 py-1.5 text-xs bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                <span className="font-mono lowercase">{language || 'texto'}</span>
                <button
                    type="button"
                    onClick={handleCopy}
                    className="flex items-center gap-1 px-2 py-1 rounded-md transition-colors hover:bg-gray-200 dark:hover:bg-gray-700"
                    aria-label="Copiar código"
                >
                    {copied ? (
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor" className="size-4">
                            <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                        </svg>
                    ) : (
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor" className="size-4">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 0 1-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 0 1 1.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 0 0-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 0 1-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 0 0-3.375-3.375h-1.5a1.125 1.125 0 0 1-1.125-1.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H9.75" />
                        </svg>
                    )}
                    <span>{copied ? 'Copiado' : 'Copiar código'}</span>
                </button>
            </div>
            <SyntaxHighlighter
                language={language || 'text'}
                style={darkMode ? dracula : oneLight}
                PreTag="div"
                customStyle={{
                    margin: 0,
                    borderRadius: 0,
                    padding: '0.9rem 1rem',
                    fontSize: '0.875rem',
                    maxWidth: '100%',
                    overflowX: 'auto',
                }}
                codeTagProps={{ style: { fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace' } }}
            >
                {code}
            </SyntaxHighlighter>
        </div>
    );
};

export default CodeBlock;
