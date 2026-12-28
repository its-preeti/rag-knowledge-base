import { useState, useRef, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import {
  Send, ArrowLeft, RefreshCw, Copy, Check, Trash2,
  Pencil, Download, FileText, Loader2, Bot, User,
  Mic, MicOff, ChevronDown,
} from 'lucide-react';
import { chatApi } from '@/services/api';
import { useAuthStore } from '@/store/auth.store';
import { formatRelativeTime, cn, downloadBlob } from '@/utils/helpers';
import toast from 'react-hot-toast';

interface Message {
  id: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  sources?: any[];
  tokensUsed?: number;
  createdAt: string;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Unable to copy text');
    }
  };

  return (
    <button
      onClick={copy}
      className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-all"
      title="Copy"
    >
      {copied
        ? <Check className="w-3.5 h-3.5 text-green-500" />
        : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

function SourceCard({ source }: { source: any }) {
  return (
    <div className="flex items-start gap-2 p-3 bg-primary/5 border border-primary/20 rounded-lg text-xs">
      <FileText className="w-4 h-4 text-primary mt-0.5 shrink-0" />

      <div className="min-w-0">
        <p className="font-medium text-primary break-words">
          {source.documentName || 'Uploaded Document'}
        </p>

        {source.pageNumber && (
          <p className="text-muted-foreground mt-1">
            Page {source.pageNumber}
          </p>
        )}

        {source.excerpt && (
          <p className="text-muted-foreground mt-1 line-clamp-3">
            {source.excerpt}
          </p>
        )}
      </div>
    </div>
  );
}

function MessageBubble({
  message,
  isStreaming,
}: {
  message: Message;
  isStreaming?: boolean;
}) {
  const isUser = message.role === 'USER';
  const [showSources, setShowSources] = useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        'flex gap-3 group',
        isUser ? 'flex-row-reverse' : 'flex-row',
      )}
    >
      <div
        className={cn(
          'w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-1',
          isUser
            ? 'bg-primary/20'
            : 'bg-secondary border border-border',
        )}
      >
        {isUser
          ? <User className="w-4 h-4 text-primary" />
          : <Bot className="w-4 h-4 text-foreground" />}
      </div>

      <div
        className={cn(
          'max-w-[95%] md:max-w-[85%] space-y-1 min-w-0 flex flex-col',
          isUser ? 'items-end' : 'items-start',
        )}
      >
        <div
          className={cn(
            'px-4 py-3 rounded-2xl text-sm leading-relaxed max-w-full overflow-x-auto',
            isUser
              ? 'bg-primary text-primary-foreground rounded-tr-sm'
              : 'bg-card border border-border rounded-tl-sm',
          )}
        >
          {isUser ? (
            <p className="whitespace-pre-wrap break-words">
              {message.content}
            </p>
          ) : (
            <div
              className={cn(
                'chat-prose break-words max-w-full',
                isStreaming && 'typing-cursor',
              )}
            >
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  code({ inline, className, children, ...props }: any) {
                    const match = /language-(\w+)/.exec(className || '');

                    return !inline && match ? (
                      <div className="relative group/code">
                        <div className="absolute top-2 right-2 z-10 opacity-0 group-hover/code:opacity-100 transition-all">
                          <CopyButton text={String(children)} />
                        </div>

                        <SyntaxHighlighter
                          style={oneDark as any}
                          language={match[1]}
                          PreTag="div"
                          className="!rounded-lg !text-xs !max-w-full"
                          {...props}
                        >
                          {String(children).replace(/\n$/, '')}
                        </SyntaxHighlighter>
                      </div>
                    ) : (
                      <code
                        className="bg-muted px-1 py-0.5 rounded text-xs font-mono"
                        {...props}
                      >
                        {children}
                      </code>
                    );
                  },
                }}
              >
                {message.content}
              </ReactMarkdown>
            </div>
          )}
        </div>

        <div
          className={cn(
            'flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-all px-1',
            isUser && 'flex-row-reverse',
          )}
        >
          <CopyButton text={message.content} />

          {message.tokensUsed ? (
            <span className="text-xs text-muted-foreground">
              {message.tokensUsed} tokens
            </span>
          ) : null}

          {message.createdAt && (
            <span className="text-xs text-muted-foreground">
              {formatRelativeTime(message.createdAt)}
            </span>
          )}
        </div>

        {!isUser && message.sources && message.sources.length > 0 && (
          <div className="w-full mt-1">
            <button
              onClick={() => setShowSources(!showSources)}
              className="flex items-center gap-1.5 text-xs text-primary hover:underline"
            >
              <FileText className="w-3.5 h-3.5" />

              {message.sources.length} document source
              {message.sources.length > 1 ? 's' : ''}

              <ChevronDown
                className={cn(
                  'w-3 h-3 transition-transform',
                  showSources && 'rotate-180',
                )}
              />
            </button>

            <AnimatePresence>
              {showSources && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden mt-2 space-y-2"
                >
                  {message.sources.map((source: any, index: number) => (
                    <SourceCard key={source.documentId + '-' + index} source={source} />
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </motion.div>
  );
}

export function ChatConversationPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { accessToken } = useAuthStore();
  const queryClient = useQueryClient();

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [renamingTitle, setRenamingTitle] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [isListening, setIsListening] = useState(false);

  const { data: chat, isLoading } = useQuery({
    queryKey: ['chat', id],
    queryFn: () => chatApi.getById(id!).then((r) => r.data),
    enabled: !!id,
  });

  const renameMutation = useMutation({
    mutationFn: (title: string) => chatApi.rename(id!, title),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['chat', id] });
      queryClient.invalidateQueries({ queryKey: ['chats'] });
      setRenamingTitle(false);
      toast.success('Chat renamed');
    },
    onError: () => toast.error('Failed to rename chat'),
  });

  const deleteMutation = useMutation({
    mutationFn: () => chatApi.delete(id!),
    onSuccess: () => {
      navigate('/chat');
      toast.success('Chat deleted');
    },
    onError: () => toast.error('Failed to delete chat'),
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat?.messages, streamingContent]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const sendMessage = useCallback(async () => {
    if (!input.trim() || isStreaming || !id) return;

    if (!accessToken) {
      toast.error('Please login again');
      return;
    }

    const userMessage = input.trim();

    setInput('');
    setIsStreaming(true);
    setStreamingContent('');

    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
    }

    queryClient.setQueryData(['chat', id], (old: any) => ({
      ...old,
      messages: [
        ...(old?.messages || []),
        {
          id: `temp-${Date.now()}`,
          role: 'USER',
          content: userMessage,
          createdAt: new Date().toISOString(),
        },
      ],
    }));

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const isProd = (import.meta as any).env?.PROD;
      const apiBaseUrl = isProd
        ? 'https://rag-knowledge-base-8p3i.onrender.com/api'
        : '/api';

      const response = await fetch(
        `${apiBaseUrl}/chats/${id}/messages`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'text/event-stream, application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ content: userMessage }),
          signal: controller.signal,
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(
          errorData?.message || errorData?.error || 'Failed to send message',
        );
      }

      const contentType = response.headers.get('content-type') || '';

      if (contentType.includes('application/json')) {
        const data = await response.json();

        if (data.error) {
          throw new Error(data.error);
        }

        setStreamingContent(data.content || '');

        await queryClient.invalidateQueries({
          queryKey: ['chat', id],
        });

        await queryClient.invalidateQueries({
          queryKey: ['chats'],
        });

        return;
      }

      if (!response.body) {
        throw new Error('Response stream is unavailable');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      let buffer = '';
      let fullContent = '';

      while (true) {
        const { done, value } = await reader.read();

        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const event of events) {
          const lines = event.split('\n');

          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;

            const data = JSON.parse(line.slice(6));

            if (data.type === 'delta') {
              fullContent += data.content;
              setStreamingContent(fullContent);
            }

            if (data.type === 'done') {
              await queryClient.invalidateQueries({
                queryKey: ['chat', id],
              });

              await queryClient.invalidateQueries({
                queryKey: ['chats'],
              });
            }

            if (data.type === 'error') {
              throw new Error(data.message || 'Response generation failed');
            }
          }
        }
      }

      if (buffer.trim()) {
        for (const line of buffer.split('\n')) {
          if (!line.startsWith('data: ')) continue;

          const data = JSON.parse(line.slice(6));

          if (data.type === 'delta') {
            fullContent += data.content;
            setStreamingContent(fullContent);
          }

          if (data.type === 'error') {
            throw new Error(data.message || 'Response generation failed');
          }
        }
      }

      await queryClient.invalidateQueries({
        queryKey: ['chat', id],
      });

      await queryClient.invalidateQueries({
        queryKey: ['chats'],
      });
    } catch (error: any) {
      if (error.name !== 'AbortError') {
        toast.error(error.message || 'Failed to send message');

        await queryClient.invalidateQueries({
          queryKey: ['chat', id],
        });
      }
    } finally {
      setIsStreaming(false);
      setStreamingContent('');
      abortRef.current = null;
    }
  }, [input, isStreaming, id, accessToken, queryClient]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const exportPdf = async () => {
    try {
      const response = await chatApi.exportPdf(id!);
      downloadBlob(response.data, `chat-${id}.pdf`);
    } catch {
      toast.error('Failed to export PDF');
    }
  };

  const exportMarkdown = async () => {
    try {
      const response = await chatApi.exportMarkdown(id!);
      downloadBlob(response.data, `chat-${id}.md`);
    } catch {
      toast.error('Failed to export Markdown');
    }
  };

  const startListening = () => {
    if (
      !('webkitSpeechRecognition' in window ||
        'SpeechRecognition' in window)
    ) {
      toast.error('Voice input is not supported in this browser');
      return;
    }

    const SpeechRecognition =
      (window as any).webkitSpeechRecognition ||
      (window as any).SpeechRecognition;

    const recognition = new SpeechRecognition();

    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setInput((previous) =>
        previous ? `${previous} ${transcript}` : transcript,
      );
      setIsListening(false);
    };

    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    recognition.start();
    setIsListening(true);
  };

  const messages: Message[] = chat?.messages || [];

  const suggestions = [
    'Summarize the uploaded document',
    'What are the key points?',
    'Explain the main findings',
    'List the important details',
  ];

  return (
    <div className="flex flex-col h-full bg-background">

      {/* Header */}
      <div className="flex items-center gap-3 px-4 h-16 border-b border-border shrink-0">

        <button
          onClick={() => navigate('/chat')}
          className="p-2 rounded-lg hover:bg-accent text-muted-foreground transition-all"
          title="Back to chats"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-primary/10 shrink-0">
          <FileText className="w-5 h-5 text-primary" />
        </div>

        {renamingTitle ? (
          <input
            autoFocus
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onBlur={() => {
              if (editTitle.trim()) {
                renameMutation.mutate(editTitle.trim());
              } else {
                setRenamingTitle(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }

              if (e.key === 'Escape') {
                setRenamingTitle(false);
              }
            }}
            className="flex-1 px-2 py-1 rounded bg-secondary border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        ) : (
          <div
            className="flex-1 min-w-0 cursor-pointer group"
            onClick={() => {
              setEditTitle(chat?.title || 'New Chat');
              setRenamingTitle(true);
            }}
          >
            <h1 className="font-semibold truncate">
              {chat?.title || 'Document AI Assistant'}
            </h1>

            <p className="text-xs text-muted-foreground">
              Document-based AI assistant
            </p>
          </div>
        )}

        <div className="flex items-center gap-1 shrink-0">

          <button
            onClick={exportPdf}
            className="p-2 rounded-lg hover:bg-accent text-muted-foreground transition-all"
            title="Export PDF"
          >
            <Download className="w-4 h-4" />
          </button>

          <button
            onClick={exportMarkdown}
            className="p-2 rounded-lg hover:bg-accent text-muted-foreground transition-all"
            title="Export Markdown"
          >
            <FileText className="w-4 h-4" />
          </button>

          <button
            onClick={() => {
              if (confirm('Are you sure you want to delete this chat?')) {
                deleteMutation.mutate();
              }
            }}
            className="p-2 rounded-lg hover:bg-red-500/10 text-muted-foreground hover:text-red-500 transition-all"
            title="Delete chat"
          >
            <Trash2 className="w-4 h-4" />
          </button>

        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6">

        {isLoading ? (
          <div className="flex items-center justify-center h-32">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : messages.length === 0 ? (

          <div className="flex flex-col items-center justify-center min-h-[400px] text-center px-4">

            <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mb-5">
              <Bot className="w-8 h-8 text-primary" />
            </div>

            <h3 className="font-semibold text-xl mb-2">
              Document AI Assistant
            </h3>

            <p className="text-muted-foreground text-sm max-w-md leading-relaxed">
              Ask questions about your uploaded documents. I'll retrieve
              relevant information and provide answers with document
              references and page citations.
            </p>

            <div className="mt-5 flex items-center gap-2 text-xs text-primary bg-primary/5 border border-primary/20 rounded-full px-3 py-2">
              <FileText className="w-3.5 h-3.5" />
              Answers based only on uploaded documents
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-7 max-w-lg w-full">

              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  onClick={() => {
                    setInput(suggestion);
                    inputRef.current?.focus();
                  }}
                  className="px-4 py-3 text-left text-sm bg-secondary hover:bg-accent border border-border rounded-xl transition-all"
                >
                  {suggestion}
                </button>
              ))}

            </div>
          </div>

        ) : (
          messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
            />
          ))
        )}

        {/* Streaming response */}
        {isStreaming && streamingContent && (
          <MessageBubble
            message={{
              id: 'streaming',
              role: 'ASSISTANT',
              content: streamingContent,
              createdAt: new Date().toISOString(),
            }}
            isStreaming
          />
        )}

        {/* Loading indicator */}
        {isStreaming && !streamingContent && (
          <div className="flex gap-3">
            <div className="w-8 h-8 rounded-full bg-secondary border border-border flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>

            <div className="bg-card border border-border rounded-2xl rounded-tl-sm px-4 py-3">
              <div className="flex gap-1">
                {[0, 1, 2].map((index) => (
                  <motion.div
                    key={index}
                    className="w-2 h-2 rounded-full bg-primary"
                    animate={{ y: [0, -4, 0] }}
                    transition={{
                      duration: 0.6,
                      delay: index * 0.1,
                      repeat: Infinity,
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input area */}
      <div className="border-t border-border p-4 bg-background/80 backdrop-blur-xl shrink-0">

        <div className="max-w-4xl mx-auto">

          <div className="relative flex items-end gap-2 bg-card border border-border shadow-sm hover:shadow-md transition-shadow rounded-2xl p-2 focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary">

            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);

                e.currentTarget.style.height = 'auto';
                e.currentTarget.style.height =
                  Math.min(e.currentTarget.scrollHeight, 160) + 'px';
              }}
              onKeyDown={handleKeyDown}
              placeholder="Ask a question about your uploaded documents..."
              rows={1}
              disabled={isStreaming}
              style={{
                resize: 'none',
                maxHeight: '160px',
              }}
              className="flex-1 bg-transparent text-sm sm:text-[15px] focus:outline-none px-4 py-3 placeholder:text-muted-foreground/70 leading-relaxed custom-scrollbar overflow-y-auto disabled:opacity-60"
            />

            <div className="flex items-center gap-1.5 shrink-0 px-1 pb-1">

              <button
                onClick={startListening}
                disabled={isStreaming}
                className={cn(
                  'p-2.5 rounded-xl transition-all',
                  isListening
                    ? 'bg-red-500 text-white shadow-sm'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                )}
                title="Voice input"
              >
                {isListening
                  ? <MicOff className="w-5 h-5" />
                  : <Mic className="w-5 h-5" />}
              </button>

              {isStreaming ? (
                <button
                  onClick={() => abortRef.current?.abort()}
                  className="p-2.5 rounded-xl bg-red-500 text-white shadow-sm hover:bg-red-600 transition-all flex items-center justify-center"
                  title="Stop generating"
                >
                  <RefreshCw className="w-5 h-5 animate-spin" />
                </button>
              ) : (
                <button
                  onClick={sendMessage}
                  disabled={!input.trim()}
                  className="p-2.5 rounded-xl bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:shadow disabled:opacity-50 disabled:shadow-none disabled:cursor-not-allowed transition-all flex items-center justify-center"
                  title="Send question"
                >
                  <Send className="w-5 h-5" />
                </button>
              )}

            </div>
          </div>

          <p className="text-[11px] text-muted-foreground/60 text-center mt-3 font-medium tracking-wide">
            Answers are generated using your uploaded documents · Enter to send · Shift+Enter for new line
          </p>

        </div>
      </div>
    </div>
  );
}
