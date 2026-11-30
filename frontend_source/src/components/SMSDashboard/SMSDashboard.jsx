/**
 * SMS Dashboard - WhatsApp Web Style Interface
 * Main Component for icaffeOS SMS System
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    getContacts,
    getMessages,
    addMessage,
    clearUnreadCount,
    formatPhoneDisplay,
    formatTimestamp,
    createOrUpdateContact,
    updateContactName,
    searchMessages,
    updateMessageStatus,
} from '../../db/smsDatabase';
import { useNavigate } from 'react-router-dom';
import { tr, uiDir } from '@/lib/i18n/tr';
import { sendLocalSms, getSmsHookStatus } from '@/services/smsService';

// Icons
const SearchIcon = () => (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
    </svg>
);

const SendIcon = () => (
    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
    </svg>
);


const CheckIcon = ({ double }) => (
    <svg className="w-4 h-4 inline ml-1" viewBox="0 0 24 24" fill="currentColor">
        <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" />
        {double && <path d="M15 16.17L10.83 12l-1.42 1.41L15 19 27 7l-1.41-1.41L15 16.17z" transform="translate(-6, 0)" />}
    </svg>
);

const PhoneIcon = () => (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
    </svg>
);

const PlusIcon = () => (
    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
    </svg>
);

const BackIcon = () => (
    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
    </svg>
);

// Deprecated 8085 modem/tunnel is not used. Status + send go through the Studio local hook.

export default function SMSDashboard() {
    // State
    const navigate = useNavigate();
    const [contacts, setContacts] = useState([]);
    const [selectedContact, setSelectedContact] = useState(null);
    const [messages, setMessages] = useState([]);
    const [newMessage, setNewMessage] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [isConnected, setIsConnected] = useState(false);
    const [hookDryRun, setHookDryRun] = useState(true);
    const [isLoading, setIsLoading] = useState(false);
    const [showNewChat, setShowNewChat] = useState(false);
    const [newChatPhone, setNewChatPhone] = useState('');
    const [newChatName, setNewChatName] = useState('');

    // Refs
    const messagesEndRef = useRef(null);
    const inputRef = useRef(null);

    // Load contacts on mount and probe the local SMS hook (never the old 8085 tunnel).
    useEffect(() => {
        loadContacts();
        checkHookStatus();
        const timer = setInterval(checkHookStatus, 15000);
        return () => clearInterval(timer);
    }, []);

    // Load messages when contact changes
    useEffect(() => {
        if (selectedContact) {
            loadMessages(selectedContact.phone);
            clearUnreadCount(selectedContact.phone);
            loadContacts(); // Refresh to update unread count
        }
    }, [selectedContact]);

    // Auto-scroll to bottom
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    // Focus input when contact selected
    useEffect(() => {
        if (selectedContact && inputRef.current) {
            inputRef.current.focus();
        }
    }, [selectedContact]);

    const checkHookStatus = async () => {
        try {
            const st = await getSmsHookStatus();
            setIsConnected(st?.ok !== false && st?.error !== 'unreachable');
            setHookDryRun(st?.dryRun !== false);
        } catch {
            setIsConnected(false);
        }
    };

    const loadMessages = async (phone) => {
        const messagesList = await getMessages(phone);
        setMessages(messagesList);
    };

    // Send message
    const handleSendMessage = async () => {
        if (!newMessage.trim() || !selectedContact) return;

        setIsLoading(true);
        const messageContent = newMessage.trim();
        setNewMessage('');

        let messageId = null;
        try {
            // Add to local database first (optimistic update)
            messageId = await addMessage({
                phone: selectedContact.phone,
                type: 'outgoing',
                content: messageContent,
                timestamp: new Date().toISOString(),
                status: 'sending'
            });

            await loadMessages(selectedContact.phone);

            const result = await sendLocalSms({ phone: selectedContact.phone, message: messageContent });
            if (messageId) {
                const outcome = result.success
                  ? (result.dryRun ? 'dry_run' : 'accepted')
                  : (result.providerError || (result.status && result.status >= 500) ? 'provider_error' : 'failed');
                await updateMessageStatus(messageId, outcome);
            }
            if (!result.success) {
                console.error('SMS hook declined:', result.error);
            }

            await loadMessages(selectedContact.phone);
            await loadContacts();

        } catch (error) {
            console.error('Error sending message:', error);
            if (messageId) {
                try { await updateMessageStatus(messageId, 'failed'); } catch { /* ignore */ }
                await loadMessages(selectedContact.phone);
            }
        }

        setIsLoading(false);
    };

    // Handle key press in input
    const handleKeyPress = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSendMessage();
        }
    };

    // Start new chat
    const handleStartNewChat = async () => {
        if (!newChatPhone.trim()) return;

        const contactId = await createOrUpdateContact(newChatPhone, newChatName || null);
        const contact = {
            id: contactId,
            phone: newChatPhone,
            name: newChatName || formatPhoneDisplay(newChatPhone)
        };

        setSelectedContact(contact);
        setShowNewChat(false);
        setNewChatPhone('');
        setNewChatName('');
        loadContacts();
    };

    // Filter contacts by search
    const filteredContacts = contacts.filter(contact =>
        contact.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        contact.phone?.includes(searchQuery)
    );

    return (
        <div className="flex h-screen bg-[#F8FAFC] text-slate-900 overflow-hidden" dir={uiDir()}>
            {/* Sidebar - Contact List */}
            <motion.div
                className="w-80 bg-white border-l border-slate-200 flex flex-col"
                initial={{ x: 100 }}
                animate={{ x: 0 }}
                transition={{ duration: 0.3 }}
            >
                {/* Header */}
                <div className="p-4 border-b border-slate-200">
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                            <button
                                onClick={() => navigate('/super-admin')}
                                className="p-2 hover:bg-slate-100 rounded-lg transition-colors text-slate-700"
                            >
                                <BackIcon />
                            </button>
                            <h1 className="text-xl font-bold flex items-center gap-2">
                                <PhoneIcon />
                                {tr("הודעות SMS")}
                            </h1>
                        </div>
                        <div className="flex items-center gap-3">
                            {hookDryRun ? <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">{tr("מצב בדיקה")}</span> : null}
                            <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-500' : 'bg-rose-500'}`} title={isConnected ? 'hook' : 'offline'} />
                        </div>
                    </div>

                    {/* Search */}
                    <div className="relative">
                        <input
                            type="text"
                            placeholder={tr("חיפוש...")}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-4 py-2 pr-10 focus:outline-none focus:ring-2 focus:ring-orange-400 text-slate-900"
                        />
                        <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    </div>
                </div>

                {/* New Chat Button */}
                <button
                    onClick={() => setShowNewChat(true)}
                    className="m-3 p-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl flex items-center justify-center gap-2 transition-colors font-bold"
                >
                    <PlusIcon />
                    {tr("שיחה חדשה")}
                </button>

                {/* Contact List */}
                <div className="flex-1 overflow-y-auto">
                    <AnimatePresence>
                        {filteredContacts.map((contact, index) => (
                            <ContactItem
                                key={contact.id}
                                contact={contact}
                                isSelected={selectedContact?.id === contact.id}
                                onClick={() => setSelectedContact(contact)}
                                index={index}
                            />
                        ))}
                    </AnimatePresence>

                    {filteredContacts.length === 0 && (
                        <div className="p-4 text-center text-slate-400">
                            {tr("אין שיחות")}
                        </div>
                    )}
                </div>
            </motion.div>

            {/* Main Chat Area */}
            <div className="flex-1 flex flex-col bg-[#F8FAFC]">
                {selectedContact ? (
                    <>
                        {/* Chat Header */}
                        <div className="p-4 bg-white border-b border-slate-200 flex items-center gap-4">
                            <button
                                onClick={() => setSelectedContact(null)}
                                className="lg:hidden p-2 hover:bg-slate-100 rounded-lg text-slate-700"
                            >
                                <BackIcon />
                            </button>

                            <div className="w-12 h-12 bg-gradient-to-br from-orange-400 to-slate-700 text-white rounded-full flex items-center justify-center text-xl font-bold">
                                {selectedContact.name?.charAt(0) || '?'}
                            </div>

                            <div className="flex-1">
                                <h2 className="font-bold">{selectedContact.name}</h2>
                                <p className="text-sm text-slate-500">{formatPhoneDisplay(selectedContact.phone)}</p>
                            </div>
                        </div>

                        {/* Messages */}
                        <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#F8FAFC]">
                            <AnimatePresence>
                                {messages.map((message, index) => (
                                    <MessageBubble
                                        key={message.id || index}
                                        message={message}
                                        index={index}
                                    />
                                ))}
                            </AnimatePresence>
                            <div ref={messagesEndRef} />
                        </div>

                        {/* Input Area */}
                        <div className="p-4 bg-white border-t border-slate-200">
                            <div className="flex items-end gap-3">
                                <textarea
                                    ref={inputRef}
                                    value={newMessage}
                                    onChange={(e) => setNewMessage(e.target.value)}
                                    onKeyPress={handleKeyPress}
                                    placeholder={tr("הקלד הודעה...")}
                                    rows={1}
                                    className="flex-1 bg-white border border-slate-200 rounded-lg px-4 py-3 resize-none focus:outline-none focus:ring-2 focus:ring-orange-400 text-slate-900"
                                    style={{ maxHeight: '120px' }}
                                />

                                <motion.button
                                    onClick={handleSendMessage}
                                    disabled={!newMessage.trim() || isLoading}
                                    whileHover={{ scale: 1.05 }}
                                    whileTap={{ scale: 0.95 }}
                                    className={`p-3 rounded-full transition-colors text-white ${newMessage.trim()
                                        ? 'bg-slate-900 hover:bg-slate-800'
                                        : 'bg-slate-300 cursor-not-allowed'
                                        }`}
                                >
                                    {isLoading ? (
                                        <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                    ) : (
                                        <SendIcon />
                                    )}
                                </motion.button>
                            </div>
                        </div>
                    </>
                ) : (
                    /* Empty State */
                    <div className="flex-1 flex flex-col items-center justify-center text-slate-500">
                        <div className="w-24 h-24 bg-white border border-slate-200 rounded-full flex items-center justify-center mb-4 text-slate-400">
                            <PhoneIcon className="w-12 h-12" />
                        </div>
                        <h2 className="text-xl font-bold mb-2">{tr("ברוכים הבאים ל-SMS")}</h2>
                        <p>{tr("בחר שיחה או התחל שיחה חדשה")}</p>
                    </div>
                )}
            </div>

            {/* New Chat Modal */}
            <AnimatePresence>
                {showNewChat && (
                    <motion.div
                        className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => setShowNewChat(false)}
                    >
                        <motion.div
                            className="bg-white border border-slate-200 rounded-2xl p-6 w-96 max-w-[90vw] text-slate-900"
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            onClick={e => e.stopPropagation()}
                        >
                            <h2 className="text-xl font-bold mb-4">{tr("שיחה חדשה")}</h2>

                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm text-slate-500 mb-1">{tr("מספר טלפון")}</label>
                                    <input
                                        type="tel"
                                        value={newChatPhone}
                                        onChange={(e) => setNewChatPhone(e.target.value)}
                                        placeholder="050-000-0000"
                                        className="w-full bg-white border border-slate-200 rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-orange-400 text-slate-900"
                                        dir="ltr"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm text-slate-500 mb-1">{tr("שם (אופציונלי)")}</label>
                                    <input
                                        type="text"
                                        value={newChatName}
                                        onChange={(e) => setNewChatName(e.target.value)}
                                        placeholder={tr("שם איש הקשר")}
                                        className="w-full bg-white border border-slate-200 rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-orange-400 text-slate-900"
                                    />
                                </div>

                                <div className="flex gap-3 mt-6">
                                    <button
                                        onClick={() => setShowNewChat(false)}
                                        className="flex-1 px-4 py-3 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors font-bold text-slate-700"
                                    >
                                        {tr("ביטול")}
                                    </button>
                                    <button
                                        onClick={handleStartNewChat}
                                        disabled={!newChatPhone.trim()}
                                        className="flex-1 px-4 py-3 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-xl transition-colors font-bold"
                                    >
                                        {tr("התחל שיחה")}
                                    </button>
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

// Contact List Item Component
function ContactItem({ contact, isSelected, onClick, index }) {
    const [lastMessage, setLastMessage] = useState(null);

    useEffect(() => {
        const fetchLastMessage = async () => {
            const messages = await getMessages(contact.phone, 1);
            if (messages.length > 0) {
                setLastMessage(messages[messages.length - 1]);
            }
        };
        fetchLastMessage();
    }, [contact.phone]);

    return (
        <motion.div
            initial={{ opacity: 0, x: 50 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -50 }}
            transition={{ delay: index * 0.05 }}
            onClick={onClick}
            className={`p-4 border-b border-slate-200 cursor-pointer transition-colors hover:bg-slate-50 ${isSelected ? 'bg-slate-50' : ''
                }`}
        >
            <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-gradient-to-br from-orange-400 to-slate-700 text-white rounded-full flex items-center justify-center text-xl font-bold flex-shrink-0">
                    {contact.name?.charAt(0) || '?'}
                </div>

                <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                        <h3 className="font-bold truncate">{contact.name}</h3>
                        {lastMessage && (
                            <span className="text-xs text-slate-400">
                                {formatTimestamp(lastMessage.timestamp)}
                            </span>
                        )}
                    </div>

                    <div className="flex items-center justify-between">
                        <p className="text-sm text-slate-500 truncate">
                            {lastMessage?.content || tr("אין הודעות")}
                        </p>

                        {contact.unreadCount > 0 && (
                            <span className="bg-slate-900 text-white text-xs rounded-full px-2 py-0.5 min-w-[20px] text-center">
                                {contact.unreadCount}
                            </span>
                        )}
                    </div>
                </div>
            </div>
        </motion.div>
    );
}

// Message Bubble Component
function MessageBubble({ message, index }) {
    const isOutgoing = message.type === 'outgoing';

    return (
        <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{
                type: 'spring',
                stiffness: 500,
                damping: 40,
                delay: index * 0.02
            }}
            className={`flex ${isOutgoing ? 'justify-start' : 'justify-end'}`}
        >
            <div
                className={`max-w-[70%] rounded-2xl px-4 py-2 ${isOutgoing
                    ? 'bg-slate-900 text-white rounded-br-sm'
                    : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                    }`}
            >
                <p className="whitespace-pre-wrap break-words">{message.content}</p>

                <div className={`flex items-center justify-end gap-1 mt-1 text-xs ${isOutgoing ? 'text-white/70' : 'text-slate-400'
                    }`}>
                    <span>{formatTimestamp(message.timestamp)}</span>

                    {isOutgoing && (
                        <span className={message.status === 'accepted' ? 'text-sky-300' : ''}>
                            {message.status === 'dry_run' ? tr("בדיקה · לא נשלח")
                              : message.status === 'accepted' ? tr("התקבל")
                              : message.status === 'provider_error' ? tr("שגיאת ספק")
                              : message.status === 'failed' ? tr("נכשל")
                              : message.status === 'sending' ? tr("שולח…")
                              : <CheckIcon double={message.status === 'delivered' || message.status === 'read'} />}
                        </span>
                    )}
                </div>
            </div>
        </motion.div>
    );
}
