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
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cyan-400/12 pb-5">
          <div>
            <div className="font-mono text-[11px] tracking-[0.2em] text-cyan-400 uppercase">
              Session Logs
            </div>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-wider text-white uppercase sm:text-3xl">
              Transmission History
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Your persistent JARVIS conversations stored securely in MongoDB.
            </p>
          </div>

          {conversations.length > 0 && (
            <button
              type="button"
              onClick={clearAllHistory}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-400/35 bg-rose-500/12 px-3.5 py-2 text-xs font-medium text-rose-200 transition hover:border-rose-300/60 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear All History
            </button>
          )}
        </div>

        {/* Search Bar */}
        {conversations.length > 0 && (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search saved conversations..."
              className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/65 py-2.5 pr-4 pl-10 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/55 focus:outline-none"
            />
          </div>
        )}

        {/* Empty State */}
        {filtered.length === 0 ? (
          <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-14 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-400/25 bg-cyan-500/10 text-cyan-300">
              <Clock className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-display text-xl font-semibold tracking-wide text-white uppercase">
              {conversations.length === 0 ? 'No Transmissions Logged' : 'No Matching Sessions'}
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-slate-400">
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
              className="mt-5 inline-flex items-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/25"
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
                  className="glass-panel-subtle flex flex-col justify-between gap-4 rounded-2xl p-4 transition hover:border-cyan-400/35 sm:flex-row sm:items-center"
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
                          className="w-full rounded-lg border border-cyan-400/45 bg-slate-950 px-3 py-1.5 text-sm text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveRename(conv.id)}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
                          aria-label="Save title"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 text-slate-400 hover:text-white"
                          aria-label="Cancel rename"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2.5">
                        <MessageSquare className="h-4 w-4 shrink-0 text-cyan-400" />
                        <h3 className="truncate text-sm font-semibold text-white">{conv.title}</h3>
                        <span className="shrink-0 rounded border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-slate-400">
                          {count} msgs
                        </span>
                      </div>
                    )}

                    {conv.lastMessagePreview && (
                      <p className="mt-1.5 line-clamp-1 text-xs text-slate-400">
                        {conv.lastMessagePreview}
                      </p>
                    )}
                    <div className="mt-1.5 font-mono text-[10px] text-slate-500">
                      {formatDateTime(conv.updatedAt) ? `Updated ${formatDateTime(conv.updatedAt)}` : 'Recently updated'}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleResume(conv.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-100 transition hover:bg-cyan-500/25"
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
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 text-slate-400 transition hover:border-cyan-400/40 hover:bg-cyan-500/15 hover:text-cyan-200"
                      aria-label={`Rename ${conv.title}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteConversation(conv.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 text-slate-400 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200"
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
