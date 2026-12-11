import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Brain,
  Calendar,
  Check,
  Edit3,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAssistant } from '../hooks/useAssistant';
import { MEMORY_CATEGORIES } from '../services/assistantConfig';
import {
  createMemory,
  deleteMemoryById,
  fetchMemories,
  searchMemories,
  updateMemoryById,
} from '../services/memoryService';

const CATEGORY_BADGES = {
  PERSONAL: 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200',
  PREFERENCES: 'border-violet-400/35 bg-violet-500/15 text-violet-200',
  WORK: 'border-blue-400/35 bg-blue-500/15 text-blue-200',
  EDUCATION: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
  PROJECTS: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  GOALS: 'border-rose-400/35 bg-rose-500/15 text-rose-200',
  GENERAL: 'border-slate-400/30 bg-slate-500/15 text-slate-200',
};

function formatMemoryDate(value) {
  if (!value) return 'Unknown date';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function parseTagInput(raw = '') {
  return raw
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 10);
}

export default function MemoryPage() {
  const navigate = useNavigate();
  const { settings, clearAllMemories } = useAssistant();

  const [memories, setMemories] = useState([]);
  const [totalActive, setTotalActive] = useState(0);
  const [categoryCounts, setCategoryCounts] = useState({});
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchTerm, setActiveSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  // Create form state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState('GENERAL');
  const [newImportance, setNewImportance] = useState(6);
  const [newTags, setNewTags] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edit state
  const [editingId, setEditingId] = useState(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState('GENERAL');
  const [editImportance, setEditImportance] = useState(5);
  const [editTags, setEditTags] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Delete / Clear all states
  const [deletingId, setDeletingId] = useState(null);
  const [confirmClearAllOpen, setConfirmClearAllOpen] = useState(false);
  const [isClearingAll, setIsClearingAll] = useState(false);

  const loadMemories = useCallback(async (categoryFilter, queryText) => {
    setIsLoading(true);
    setError('');
    try {
      const trimmedQ = (queryText || '').trim();
      if (trimmedQ) {
        const res = await searchMemories(trimmedQ, categoryFilter);
        setMemories(res.memories);
      } else {
        const res = await fetchMemories({ category: categoryFilter });
        setMemories(res.memories);
        setTotalActive(res.totalActive);
        setCategoryCounts(res.categoryCounts || {});
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to load long-term memories.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const res = await fetchMemories({ category: selectedCategory });
        if (!active) return;
        setMemories(res.memories);
        setTotalActive(res.totalActive);
        setCategoryCounts(res.categoryCounts || {});
      } catch (err) {
        if (!active) return;
        setError(err?.response?.data?.message || 'Unable to load long-term memories.');
      } finally {
        if (active) setIsLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [selectedCategory]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    setActiveSearchTerm(trimmed);
    loadMemories(selectedCategory, trimmed);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setActiveSearchTerm('');
    loadMemories(selectedCategory, '');
  };

  const handleCategoryChange = (cat) => {
    setSelectedCategory(cat);
    if (activeSearchTerm) {
      loadMemories(cat, activeSearchTerm);
    }
  };

  const handleCreateMemory = async (e) => {
    e.preventDefault();
    if (!newContent.trim() || isSubmitting) return;

    setIsSubmitting(true);
    setError('');
    try {
      await createMemory({
        content: newContent.trim(),
        category: newCategory,
        importance: Number(newImportance),
        tags: parseTagInput(newTags),
      });
      setNewContent('');
      setNewCategory('GENERAL');
      setNewImportance(6);
      setNewTags('');
      setIsAddOpen(false);
      await loadMemories(selectedCategory, activeSearchTerm);
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to save new memory.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const startEditing = (memory) => {
    setEditingId(memory.id);
    setEditContent(memory.content);
    setEditCategory(memory.category || 'GENERAL');
    setEditImportance(memory.importance ?? 5);
    setEditTags(Array.isArray(memory.tags) ? memory.tags.join(', ') : '');
    setError('');
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditContent('');
    setEditTags('');
  };

  const handleSaveEdit = async (id) => {
    if (!editContent.trim() || isSavingEdit) return;
    setIsSavingEdit(true);
    setError('');
    try {
      const updated = await updateMemoryById(id, {
        content: editContent.trim(),
        category: editCategory,
        importance: Number(editImportance),
        tags: parseTagInput(editTags),
      });
      setMemories((prev) => prev.map((m) => (m.id === id ? { ...m, ...updated } : m)));
      setEditingId(null);
      await loadMemories(selectedCategory, activeSearchTerm);
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to update memory.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteOne = async (id) => {
    setDeletingId(id);
    setError('');
    try {
      await deleteMemoryById(id);
      await loadMemories(selectedCategory, activeSearchTerm);
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to delete memory.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleConfirmClearAll = async () => {
    setIsClearingAll(true);
    setError('');
    try {
      await clearAllMemories();
      setMemories([]);
      setTotalActive(0);
      setCategoryCounts({});
      setConfirmClearAllOpen(false);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to clear all memories.');
    } finally {
      setIsClearingAll(false);
    }
  };

  const activeCategoryCount = Object.values(categoryCounts).filter((v) => v > 0).length;

  return (
    <div className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 sm:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="mx-auto max-w-5xl space-y-6 pb-8"
      >
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-cyan-400/12 pb-5">
          <div>
            <div className="font-mono text-[11px] tracking-[0.2em] text-cyan-400 uppercase">
              Neural Personalization Core
            </div>
            <h1 className="mt-1 flex items-center gap-2.5 font-display text-2xl font-bold tracking-wider text-white uppercase sm:text-3xl">
              <Brain className="h-6 w-6 text-cyan-400" />
              <span>AI Memory Vault</span>
            </h1>
            <p className="mt-1 text-xs text-slate-400 sm:text-sm">
              Inspect, curate, search, and control long-term facts {settings.assistantName} uses across conversations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsAddOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-100 shadow-[0_0_20px_rgba(0,229,255,0.12)] transition hover:border-cyan-300 hover:bg-cyan-500/25"
            >
              <Plus className="h-4 w-4" />
              <span>{isAddOpen ? 'Close Form' : 'Add Memory'}</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmClearAllOpen(true)}
              disabled={totalActive === 0 && memories.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-200 transition hover:border-rose-400/60 hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear All</span>
            </button>
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="glass-panel rounded-2xl p-4">
            <div className="font-mono text-[10px] tracking-widest text-slate-400 uppercase">
              Stored Active Memories
            </div>
            <div className="mt-1 font-display text-2xl font-bold text-white">{totalActive}</div>
          </div>

          <div className="glass-panel rounded-2xl p-4">
            <div className="font-mono text-[10px] tracking-widest text-slate-400 uppercase">
              Active Domains
            </div>
            <div className="mt-1 font-display text-2xl font-bold text-cyan-300">
              {activeCategoryCount} <span className="text-xs font-normal text-slate-400">/ {MEMORY_CATEGORIES.length}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="glass-panel flex items-center justify-between rounded-2xl p-4 text-left transition hover:border-cyan-400/35"
          >
            <div>
              <div className="font-mono text-[10px] tracking-widest text-slate-400 uppercase">
                Memory Retrieval Status
              </div>
              <div className="mt-1 flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    settings.memoryEnabled ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-amber-400'
                  }`}
                />
                <span className="text-sm font-semibold text-white">
                  {settings.memoryEnabled ? 'Enabled & Active' : 'Disabled in Settings'}
                </span>
              </div>
            </div>
            <Sparkles className="h-4 w-4 text-cyan-400" />
          </button>
        </div>

        {!settings.memoryEnabled && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
            <span>
              AI Memory is currently <strong>disabled</strong>. Saved memories will not be injected into Gemini responses or automatically extracted until re-enabled.
            </span>
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="rounded-lg border border-amber-300/40 bg-amber-400/15 px-3 py-1 font-semibold text-amber-100 transition hover:bg-amber-400/25"
            >
              Open Settings
            </button>
          </div>
        )}

        {error && (
          <div className="flex items-start justify-between gap-3 rounded-2xl border border-rose-500/35 bg-rose-500/12 px-4 py-3 text-xs text-rose-100">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
              <span>{error}</span>
            </div>
            <button type="button" onClick={() => setError('')} aria-label="Dismiss error">
              <X className="h-4 w-4 text-rose-200" />
            </button>
          </div>
        )}

        {/* Create New Memory Form */}
        <AnimatePresence>
          {isAddOpen && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              onSubmit={handleCreateMemory}
              className="glass-panel overflow-hidden rounded-2xl border border-cyan-400/30 p-5"
            >
              <h2 className="font-display text-sm font-semibold tracking-wider text-white uppercase">
                Store Explicit Long-Term Memory
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block font-mono text-[11px] tracking-wider text-slate-400 uppercase">
                    Memory Statement
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    required
                    value={newContent}
                    onChange={(e) => setNewContent(e.target.value)}
                    placeholder="e.g. User is building JARVIS using React, Node.js, Express, and MongoDB."
                    className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] tracking-wider text-slate-400 uppercase">
                    Category
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  >
                    {MEMORY_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 flex justify-between font-mono text-[11px] tracking-wider text-slate-400 uppercase">
                    <span>Importance Score</span>
                    <span className="text-cyan-300">{newImportance} / 10</span>
                  </label>
                  <input
                    type="range"
                    min="1"
                    max="10"
                    value={newImportance}
                    onChange={(e) => setNewImportance(Number(e.target.value))}
                    className="mt-2 w-full accent-cyan-400"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1.5 block font-mono text-[11px] tracking-wider text-slate-400 uppercase">
                    Tags (comma separated)
                  </label>
                  <input
                    type="text"
                    value={newTags}
                    onChange={(e) => setNewTags(e.target.value)}
                    placeholder="mern, project, react"
                    className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/80 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="rounded-xl border border-white/10 px-4 py-2 text-xs text-slate-300 transition hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || newContent.trim().length < 2}
                  className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/30 disabled:opacity-50"
                >
                  {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Memory</span>
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Search & Category Filter Controls */}
        <div className="space-y-3">
          <form onSubmit={handleSearchSubmit} className="flex flex-wrap gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search memories by keyword, project, preference, or tag..."
                className="w-full rounded-xl border border-cyan-400/20 bg-slate-950/75 py-2.5 pr-9 pl-10 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-4 py-2.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
            >
              Search
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {['ALL', ...MEMORY_CATEGORIES].map((cat) => {
              const isSelected = selectedCategory === cat;
              const badgeCount = cat === 'ALL' ? totalActive : categoryCounts[cat] || 0;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategoryChange(cat)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] transition ${
                    isSelected
                      ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100 shadow-[0_0_12px_rgba(0,229,255,0.2)]'
                      : 'border-white/10 bg-slate-900/60 text-slate-400 hover:border-cyan-400/30 hover:text-slate-200'
                  }`}
                >
                  <span>{cat}</span>
                  <span className="rounded bg-white/10 px-1.5 text-[10px] text-slate-300">
                    {badgeCount}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Memory Cards List / Skeleton / Empty State */}
        {isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {[1, 2, 3, 4].map((skeleton) => (
              <div
                key={skeleton}
                className="glass-panel animate-pulse rounded-2xl border border-white/5 p-5"
              >
                <div className="flex items-center justify-between">
                  <div className="h-5 w-24 rounded-full bg-slate-800" />
                  <div className="h-4 w-16 rounded bg-slate-800" />
                </div>
                <div className="mt-4 h-4 w-full rounded bg-slate-800" />
                <div className="mt-2 h-4 w-3/4 rounded bg-slate-800" />
                <div className="mt-5 h-3 w-36 rounded bg-slate-800" />
              </div>
            ))}
          </div>
        ) : memories.length === 0 ? (
          <div className="glass-panel flex flex-col items-center justify-center rounded-2xl px-6 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-400/30 bg-cyan-500/10 text-cyan-300">
              <Brain className="h-6 w-6" />
            </div>
            <h3 className="mt-4 font-display text-lg font-semibold tracking-wider text-white uppercase">
              {activeSearchTerm || selectedCategory !== 'ALL'
                ? 'No Matching Memories Found'
                : 'Memory Vault Empty'}
            </h3>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-400 sm:text-sm">
              {activeSearchTerm || selectedCategory !== 'ALL'
                ? 'Try clearing your search filter or switching to ALL categories.'
                : `Share your preferences, projects, goals, or study context with ${settings.assistantName} in chat, or click "Add Memory" above to create one manually.`}
            </p>
            {(activeSearchTerm || selectedCategory !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('ALL');
                  handleClearSearch();
                }}
                className="mt-4 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {memories.map((memory) => {
              const isEditing = editingId === memory.id;
              const badgeStyle = CATEGORY_BADGES[memory.category] || CATEGORY_BADGES.GENERAL;

              return (
                <motion.div
                  key={memory.id}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="glass-panel flex flex-col justify-between rounded-2xl border border-cyan-400/15 p-5 transition hover:border-cyan-400/35"
                >
                  {isEditing ? (
                    <div className="space-y-3">
                      <textarea
                        rows={3}
                        maxLength={500}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="w-full rounded-xl border border-cyan-400/30 bg-slate-950/90 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={editCategory}
                          onChange={(e) => setEditCategory(e.target.value)}
                          className="rounded-xl border border-white/15 bg-slate-950/85 px-2.5 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                        >
                          {MEMORY_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950/85 px-2.5 py-1.5 text-xs text-slate-300">
                          <span>Imp:</span>
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={editImportance}
                            onChange={(e) => setEditImportance(Number(e.target.value))}
                            className="w-full bg-transparent text-white focus:outline-none"
                          />
                        </div>
                      </div>
                      <input
                        type="text"
                        value={editTags}
                        onChange={(e) => setEditTags(e.target.value)}
                        placeholder="Tags (comma separated)"
                        className="w-full rounded-xl border border-white/15 bg-slate-950/85 px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                      />
                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={cancelEditing}
                          className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(memory.id)}
                          disabled={isSavingEdit || editContent.trim().length < 2}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/45 bg-cyan-500/20 px-3 py-1.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
                        >
                          {isSavingEdit ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Check className="h-3 w-3" />
                          )}
                          <span>Save</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider ${badgeStyle}`}
                            >
                              {memory.category}
                            </span>
                            <span className="rounded-full border border-white/10 bg-slate-900/70 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                              Imp {memory.importance}/10
                            </span>
                            {typeof memory.relevanceScore === 'number' && (
                              <span className="rounded-full border border-cyan-400/25 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
                                Match {Math.round(memory.relevanceScore * 100)}%
                              </span>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => startEditing(memory)}
                              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-cyan-500/15 hover:text-cyan-200"
                              title="Edit memory"
                              aria-label="Edit memory"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteOne(memory.id)}
                              disabled={deletingId === memory.id}
                              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                              title="Delete memory"
                              aria-label="Delete memory"
                            >
                              {deletingId === memory.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        <p className="mt-3 text-sm leading-relaxed text-slate-100">{memory.content}</p>

                        {Array.isArray(memory.tags) && memory.tags.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {memory.tags.map((tag) => (
                              <span
                                key={tag}
                                className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-slate-950/60 px-2 py-0.5 font-mono text-[10px] text-slate-400"
                              >
                                <Tag className="h-2.5 w-2.5 text-cyan-400/70" />
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-3 font-mono text-[10px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3 text-cyan-400/70" />
                          Created {formatMemoryDate(memory.createdAt)}
                        </span>
                        <span>Conf {Math.round((memory.confidence ?? 0.85) * 100)}%</span>
                      </div>
                    </>
                  )}
                </motion.div>
              );
            })}
          </div>
        )}
      </motion.div>

      {/* Clear All Confirmation Dialog */}
      <AnimatePresence>
        {confirmClearAllOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="glass-panel w-full max-w-md rounded-2xl border border-rose-400/40 p-6"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-400/40 bg-rose-500/15 text-rose-300">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold tracking-wider text-white uppercase">
                    Erase All Long-Term Memories?
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    This action permanently deletes all {totalActive} saved memories for your account and cannot be undone.
                  </p>
                </div>
              </div>

              <div className="mt-6 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmClearAllOpen(false)}
                  disabled={isClearingAll}
                  className="rounded-xl border border-white/15 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmClearAll}
                  disabled={isClearingAll}
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-400/50 bg-rose-500/25 px-4 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/35 disabled:opacity-50"
                >
                  {isClearingAll && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Confirm Clear All</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
