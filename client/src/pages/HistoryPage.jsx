import { motion } from 'framer-motion';
import { ArrowRight, Check, Clock, MessageSquare, Pencil, Search, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAssistant } from '../hooks/useAssistant';
import { formatDateTime } from '../utils/dateFormatter';

export default function HistoryPage() {
  const {
    conversations,
    selectConversation,
    renameConversation,
    deleteConversation,
    clearAllHistory,
    startNewConversation,
  } = useAssistant();
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');
  const navigate = useNavigate();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.lastMessagePreview || '').toLowerCase().includes(q)
    );
  }, [conversations, query]);

  const handleResume = (id) => {
    selectConversation(id);
    navigate('/');
  };

  const handleSaveRename = async (id) => {
    if (editingTitle.trim()) {
      await renameConversation(id, editingTitle);
    }
    setEditingId(null);
    setEditingTitle('');
  };

  return (
    <div className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 sm:px-8">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-auto max-w-4xl space-y-6 pb-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#303030] pb-5">
          <div>
            <div className="text-[11px] font-medium tracking-wider text-[#10A37F] uppercase">
              Session Logs
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#F5F5F5] sm:text-3xl">
              Transmission History
            </h1>
            <p className="mt-1 text-sm text-[#A3A3A3]">
              Your persistent JARVIS conversations stored securely in MongoDB.
            </p>
          </div>

          {conversations.length > 0 && (
            <button
              type="button"
              onClick={clearAllHistory}
              className="inline-flex items-center gap-2 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2 text-xs font-medium text-red-200 transition hover:bg-[#EF4444]/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear All History
            </button>
          )}
        </div>

        {/* Search Bar */}
        {conversations.length > 0 && (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#737373]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search saved conversations..."
              className="w-full rounded-xl border border-[#303030] bg-[#1E1E1E] py-2.5 pr-4 pl-10 text-sm text-[#F5F5F5] placeholder:text-[#737373] transition focus:border-[#10A37F] focus:outline-none"
            />
          </div>
        )}

        {/* Empty State */}
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#303030] bg-[#1E1E1E] px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#303030] bg-[#262626] text-[#10A37F]">
              <Clock className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-[#F5F5F5]">
              {conversations.length === 0 ? 'No Transmissions Logged' : 'No Matching Sessions'}
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-[#A3A3A3]">
              {conversations.length === 0
                ? 'Your conversation history is currently empty. Start a new chat in the workspace to begin.'
                : 'Try adjusting your search query to locate a previous session.'}
            </p>
            <button
              type="button"
              onClick={() => {
                startNewConversation();
                navigate('/');
              }}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#10A37F] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#0E8F70]"
            >
              Open Command Workspace
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((conv) => {
              const count = conv.messageCount ?? conv.messages?.length ?? 0;
              const isEditing = editingId === conv.id;

              return (
                <div
                  key={conv.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4 transition hover:border-[#404040] sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveRename(conv.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          autoFocus
                          maxLength={120}
                          className="w-full rounded-lg border border-[#10A37F] bg-[#171717] px-3 py-1.5 text-sm text-[#F5F5F5] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveRename(conv.id)}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#10A37F] text-white hover:bg-[#0E8F70]"
                          aria-label="Save title"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#303030] text-[#A3A3A3] hover:text-[#F5F5F5]"
                          aria-label="Cancel rename"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2.5">
                        <MessageSquare className="h-4 w-4 shrink-0 text-[#10A37F]" />
                        <h3 className="truncate text-sm font-semibold text-[#F5F5F5]">{conv.title}</h3>
                        <span className="shrink-0 rounded-full border border-[#303030] bg-[#262626] px-2 py-0.5 font-mono text-[10px] text-[#A3A3A3]">
                          {count} msgs
                        </span>
                      </div>
                    )}

                    {conv.lastMessagePreview && (
                      <p className="mt-1.5 line-clamp-1 text-xs text-[#A3A3A3]">
                        {conv.lastMessagePreview}
                      </p>
                    )}
                    <div className="mt-1.5 font-mono text-[10px] text-[#737373]">
                      {formatDateTime(conv.updatedAt) ? `Updated ${formatDateTime(conv.updatedAt)}` : 'Recently updated'}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleResume(conv.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#10A37F] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#0E8F70]"
                    >
                      Open
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(conv.id);
                        setEditingTitle(conv.title);
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#303030] bg-[#262626] text-[#A3A3A3] transition hover:text-[#F5F5F5]"
                      aria-label={`Rename ${conv.title}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteConversation(conv.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#303030] bg-[#262626] text-[#A3A3A3] transition hover:border-[#EF4444]/40 hover:bg-[#EF4444]/15 hover:text-red-300"
                      aria-label={`Delete ${conv.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </motion.div>
    </div>
  );
}
