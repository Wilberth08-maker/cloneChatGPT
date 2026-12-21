import { createContext, useState, useEffect, useContext, useCallback, useRef } from 'react';
import { AuthContext } from './AuthContext';

export const ChatContext = createContext();

export const ChatProvider = ({ children }) => {
    const [chats, setChats] = useState([]);
    const [currentChatID, setCurrentChatID] = useState(null);
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [skipNextSync, setSkipNextSync] = useState(false);

    const [messageCount, setMessageCount] = useState(0);
    const [isBlocked, setIsBlocked] = useState(false);
    const { isAuth, authToken } = useContext(AuthContext);
    const [isStreaming, setIsStreaming] = useState(false);
    // Permite cancelar la respuesta en curso (botón detener)
    const abortControllerRef = useRef(null);
    // Chat visible en este momento (para no escribir el stream en otro chat si el usuario cambia)
    const currentChatIDRef = useRef(null);
    const [showConfirmModal, setShowConfirmModal] = useState(false);
    const [chatIdToDelete, setChatIdToDelete] = useState(null);

    // Chat recién creado que debe quedar seleccionado tras recargar la lista.
    // Es un ref (no estado) para que fetchChats no cambie al crear un chat y no se reinicie la vista.
    const justCreatedChatIdRef = useRef(null);

    const API_BASE_URL = `${import.meta.env.VITE_API_BASE_URL}/api`;

    const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
    };

    // Maneja el bloqueo de usuarios no autenticados después de 3 mensajes
    useEffect(() => {
        if (!isAuth) {
            const blockedUntil = localStorage.getItem("guestBlockedUntil");
            if (blockedUntil && Date.now() < parseInt(blockedUntil)) {
                setIsBlocked(true);
            } else {
                localStorage.removeItem("guestBlockedUntil");
                setIsBlocked(false);
            }
        }
    }, [isAuth]);

    // Retorna el tiempo restante de bloqueo en formato legible
    const getBlockCountdown = () => {
        const blockedUntil = localStorage.getItem("guestBlockedUntil");
        if (!blockedUntil) return null;

        const remainingMs = parseInt(blockedUntil) - Date.now();
        if (remainingMs <= 0) return null;

        const minutes = Math.floor(remainingMs / 60000);
        const hours = Math.floor(minutes / 60);
        const mins = minutes % 60;

        return {
            text: `Vuelve en ${hours}h ${mins}min`,
            remainingMs,
        };
    };

    const fetchChats = useCallback(async () => {
        try {
            const response = await fetch(`${API_BASE_URL}/chats`, {
                headers: {
                    Authorization: `Bearer ${authToken}`,
                }
            });

            if (!response.ok) throw new Error('Error al cargar chats');

            const data = await response.json();

            setChats(data);

            // Seleccionar el primer chat si el chat actual ya no existe
            if (data.length > 0) {
                const justCreatedId = justCreatedChatIdRef.current;
                justCreatedChatIdRef.current = null;
                setCurrentChatID(prevId => {
                    // respetar chat recien creado
                    if (justCreatedId) return justCreatedId;
                    // Si el actual ya no existe, fallback al primero
                    if (!prevId || !data.some(chat => chat.id === prevId)) {
                        return data[0].id;
                    }
                    return prevId;
                });
            } else {
                setCurrentChatID(null);
                setMessages([]);
            }
        } catch (error) {
            console.error("Error al obtener los chats:", error);
            // Si no se pueden cargar los chats, mostrar un mensaje de error
            if (chats.length === 0 && isAuth) {
                setMessages([{ role: 'assistant', content: "No se pudieron cargar los chats existentes." }]);
            }
        }
    }, [authToken]);

    useEffect(() => {
        if (isAuth && authToken) {
            setIsBlocked(false);
            setCurrentChatID(null);
            justCreatedChatIdRef.current = null;

            fetchChats();
        } else {
            // Esperar que los chats se actualicen
            setCurrentChatID(null);
            setMessages([]);
            setChats([]);
        }

    }, [fetchChats, isAuth, authToken, setCurrentChatID]);

    // Sincroniza los mensajes del chat actual con el estado local.
    // Si skipNextSync está activo, evita sincronizar innecesariamente una vez.
    useEffect(() => {

        // Si skipNextSync es true, evita la sincronización completa y solo actualiza mensajes una vez, sin sobrescribirlos.
        if (skipNextSync) return;

        // Si no hay un chat actual limpia los mensajes
        if (!currentChatID) {
            setMessages([]);
            return;
        }

        const chat = chats.find(c => c.id === currentChatID);

        if (!chat) return;

        // Carga los mensajes del chat actual
        setMessages(chat.messages || []);

    }, [currentChatID, chats, skipNextSync]);


    useEffect(() => {
        currentChatIDRef.current = currentChatID;
    }, [currentChatID]);

    // Escribe la conversación completa (historial enviado + respuesta actual del asistente)
    // en el chat indicado y en pantalla. Al reconstruirla entera, aunque una recarga de chats
    // del servidor la haya sobrescrito a medias, el siguiente fragmento la deja correcta.
    const updateAssistantReply = (chatId, baseMessages, content) => {
        const conversation = [...baseMessages, { role: 'assistant', content }];

        setChats(prevChats =>
            prevChats.map(chat =>
                chat.id === chatId ? { ...chat, messages: conversation } : chat
            )
        );

        if (currentChatIDRef.current === chatId) {
            setMessages(conversation);
        }
    };

    // Lee la respuesta SSE del backend ({ type: "meta" | "delta" | "done" }) y llama a onDelta con cada fragmento.
    // Si el servidor responde JSON (versión anterior del backend), lo trata como un único fragmento.
    const readChatResponse = async (response, onDelta) => {
        const contentType = response.headers.get('Content-Type') || '';
        if (!contentType.includes('text/event-stream') || !response.body) {
            const data = await response.json();
            onDelta(data.reply ?? '');
            return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            // Un evento puede llegar partido en varios chunks: solo procesamos los completos (terminan en \n\n)
            buffer += decoder.decode(value, { stream: true });
            const events = buffer.split('\n\n');
            buffer = events.pop();

            for (const rawEvent of events) {
                const dataLine = rawEvent.split('\n').find(line => line.startsWith('data:'));
                if (!dataLine) continue;
                try {
                    const event = JSON.parse(dataLine.slice(5).trim());
                    if (event.type === 'delta' && event.text) onDelta(event.text);
                } catch {
                    // evento mal formado: se ignora
                }
            }
        }
    };

    // Detiene la respuesta que se está generando
    const handleStopStreaming = useCallback(() => {
        abortControllerRef.current?.abort();
    }, []);

    // Maneja el envío de mensajes
    const handleSendMessage = async () => {
        if (input.trim() === "") return;

        // Maneja el conteo de mensajes y bloqueo si no está autenticado
        if (isBlocked) return;

        // Verifica si el usuario no está autenticado y ya envió 3 mensajes
        if (!isAuth && messageCount >= 3) {
            setIsBlocked(true);
            localStorage.setItem("guestBlockedUntil", Date.now() + 2 * 60 * 60 * 1000);

            const authPrompt = {
                role: 'assistant',
                content: "🛑 Has alcanzado el límite de mensajes. Para continuar, inicia sesión o regístrate.",
                authRequired: true
            };

            setInput("");

            setMessages(prev => [...prev, authPrompt]);
            return;
        }
        const userMessageContent = input.trim();
        const newUserMessage = { role: 'user', content: userMessageContent };

        // Agrega el mensaje del usuario y una respuesta vacía del asistente.
        setMessages(prevMessages => [...prevMessages, newUserMessage, { role: 'assistant', content: '' }]);
        setSkipNextSync(true);
        setInput("");
        setIsLoading(true);

        let chatIdToUse = currentChatID;
        let newChatCreated = false;
        // Historial que se envía a la IA (también se usa para reconstruir la conversación en pantalla)
        let messagesForIA = [newUserMessage];

        try {
            // 1. Si no hay chat seleccionado, crea uno nuevo
            if (!chatIdToUse) {
                try {
                    if (isAuth) {
                        const response = await fetch(`${API_BASE_URL}/chats`, {
                            method: 'POST',
                            headers: authHeaders,
                            body: JSON.stringify({ title: newUserMessage.content.substring(0, 30) + (newUserMessage.content.length > 30 ? '...' : '') }),
                        });

                        if (!response.ok) throw new Error('Error al crear nuevo chat en backend');

                        const newChat = await response.json();

                        // Asigna el ID del nuevo chat
                        chatIdToUse = newChat.id;

                        newChatCreated = true;

                        justCreatedChatIdRef.current = chatIdToUse;

                        const initialMessage = [newUserMessage, { role: 'assistant', content: '' }];

                        // Añade el nuevo chat a la lista de chats y selecciona, ordenando por fecha
                        setChats(prevChats => {
                            const updated = [...prevChats, {
                                ...newChat,
                                messages: initialMessage,
                            }];
                            return updated.sort((a, b) => new Date(a.updatedAt) - new Date(b.updatedAt));
                        });

                        setCurrentChatID(chatIdToUse);

                        setMessages(initialMessage);
                    } else {
                        // 👤 Invitado → crea chat temporal solo en frontend
                        chatIdToUse = `guest-${Date.now()}`;
                        newChatCreated = true;

                        const tempChat = {
                            id: chatIdToUse,
                            title: newUserMessage.content.substring(0, 30) + (newUserMessage.content.length > 30 ? '...' : ''),
                            messages: [newUserMessage, { role: 'assistant', content: '' }],
                            createdAt: new Date().toISOString(),
                            updatedAt: new Date().toISOString(),
                        };

                        setChats(prevChats => [tempChat, ...prevChats]);

                        setCurrentChatID(chatIdToUse);
                    }
                } catch (error) {
                    console.error("Error creando nuevo chat:", error);
                    setIsLoading(false);
                    setMessages(prevMessages => {
                        // Filtra el mensaje del usuario y el placeholder temporal
                        const filteredMessages = prevMessages.filter(msg => msg !== newUserMessage && msg.content !== '...');
                        return [...filteredMessages, { role: 'assistant', content: "Lo siento, no se pudo crear un nuevo chat. Por favor, inténtalo de nuevo." }];
                    });
                    return;
                }
            }

            // Optimistic UI Update: Actualiza el chat localmente antes de la respuesta del backend
            if (!newChatCreated) {
                setChats(prevChats =>
                    prevChats.map(chat =>
                        chat.id === chatIdToUse
                            ? {
                                ...chat,
                                messages: [
                                    ...(chat.messages || []),
                                    newUserMessage,
                                    { role: 'assistant', content: '' } // placeholder
                                ]
                            }
                            : chat
                    )
                );
            }
            // 2. Prepara el mensaje del usuario para enviar a la IA
            // Si es un nuevo chat, solo envía el mensaje del usuario
            // Si es un chat existente, envía el historial de mensajes
            messagesForIA = newChatCreated
                ? [newUserMessage]
                : [...messages.filter(msg => msg.content !== '...'), newUserMessage];


            // Deja el chat con el historial enviado + el placeholder del asistente que se irá llenando
            setChats(prevChats =>
                prevChats.map(chat =>
                    chat.id === chatIdToUse
                        ? { ...chat, messages: [...messagesForIA, { role: "assistant", content: "" }], updatedAt: new Date().toISOString() }
                        : chat
                )
            );

            // 3. Enviar el mensaje al backend y recibir la respuesta en streaming
            const controller = new AbortController();
            abortControllerRef.current = controller;

            const response = await fetch(`${API_BASE_URL}/chat`, {
                method: 'POST',
                headers: authHeaders,
                body: JSON.stringify({
                    chatId: chatIdToUse, // Envía el ID del chat
                    messages: messagesForIA, // Envía todo el historial
                    stream: true,
                }),
                signal: controller.signal,
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || response.statusText);
            }

            let fullReply = '';
            try {
                await readChatResponse(response, (delta) => {
                    if (!fullReply) {
                        // Primer fragmento: se quita el indicador de carga y empieza el streaming
                        setIsLoading(false);
                        setIsStreaming(true);
                    }
                    fullReply += delta;
                    updateAssistantReply(chatIdToUse, messagesForIA, fullReply);
                });
            } catch (error) {
                // Si el usuario pulsó "detener", conservamos lo que ya se mostró
                if (error.name !== 'AbortError') throw error;
            }

            if (!fullReply) {
                updateAssistantReply(chatIdToUse, messagesForIA, controller.signal.aborted
                    ? "_Respuesta detenida._"
                    : "Lo siento, no se recibió respuesta. Por favor, inténtalo de nuevo.");
            }

            // Incrementa el contador de mensajes si el usuario no está autenticado
            setMessageCount(prev => prev + 1);

        } catch (error) {
            if (error.name === 'AbortError') {
                updateAssistantReply(chatIdToUse, messagesForIA, "_Respuesta detenida._");
            } else {
                console.error("Error al comunicarse con la IA:", error);
                updateAssistantReply(chatIdToUse, messagesForIA, "Lo siento, hubo un error al obtener la respuesta. Por favor, inténtalo de nuevo.");
            }
        } finally {
            abortControllerRef.current = null;
            setIsLoading(false);
            setIsStreaming(false);
            setSkipNextSync(false);
        }
    };

    // Maneja la creación de un nuevo chat
    const handleNewChat = () => {
        setCurrentChatID(null);
        setMessages([]);
        setInput("");
    }

    // Maneja la selección de un chat
    const handleChatSelect = (chatId) => {
        setCurrentChatID(chatId);
        setInput("");
    }

    // Maneja la eliminación de un chat
    const handleDeleteClick = (id) => {
        setChatIdToDelete(id);
        setShowConfirmModal(true);
    };

    const confirmDelete = async () => {
        setShowConfirmModal(false);
        if (!isAuth || !chatIdToDelete) return;

        try {
            const response = await fetch(`${API_BASE_URL}/chats/${chatIdToDelete}`, {
                method: 'DELETE',
                headers: {
                    Authorization: `Bearer ${authToken}`,
                },
            });

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(`Error al eliminar chat: ${errorData.error || response.statusText}`);
            }

            await fetchChats(); // Refresca la lista de chats
        } catch (error) {
            console.error("Error al eliminar chat:", error);
            setMessages(prev => [
                ...prev,
                {
                    role: 'assistant',
                    content: `No se pudo eliminar el chat: ${error.message}`,
                },
            ]);
        } finally {
            setChatIdToDelete(null);
        }
    };

    const cancelDelete = () => {
        setShowConfirmModal(false);
        setChatIdToDelete(null);
    };
    // CONSTANTES PARA MANEJAR EL ESTADO DE LOS SIDEBAR
    const [isCompact, setIsCompact] = useState(false);
    const [isMobileOpen, setIsMobileOpen] = useState(false);

    // CONSTANTE PARA MANEJAR EL ESTADO DEL SEARCHMENU
    const [isMenuSearchOpen, setIsMenuSearchOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const searchRef = useRef(null);
    const handleEditMessage = useCallback((text) => {
        setInput(text);
    }, []);

    const chatProps = {
        chats,
        currentChatID,
        messages,
        input,
        setInput,
        isLoading,
        isBlocked,
        setIsBlocked,
        isAuth,
        messageCount,
        setChats,
        setCurrentChatID,
        setMessages,
        setIsLoading,
        handleSendMessage,
        handleNewChat,
        handleChatSelect,
        handleDeleteClick,
        chatIdToDelete,
        showConfirmModal,
        confirmDelete,
        cancelDelete,
        isCompact,
        setIsCompact,
        isMobileOpen,
        setIsMobileOpen,
        isMenuSearchOpen,
        setIsMenuSearchOpen,
        searchTerm,
        setSearchTerm,
        searchRef,
        getBlockCountdown,
        isStreaming,
        handleStopStreaming,
        handleEditMessage,
    }

    return (
        <ChatContext.Provider value={chatProps}>
            {children}
        </ChatContext.Provider>
    )
}

export default ChatContext
