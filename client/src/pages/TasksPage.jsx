import { motion } from 'framer-motion';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  ListChecks,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createTask, deleteTask, fetchTasks, updateTask } from '../services/taskService';
import { formatDateTime } from '../utils/dateFormatter';

const PRIORITY_STYLES = {
  HIGH: 'border-[#EF4444]/40 bg-[#EF4444]/12 text-red-200',
  MEDIUM: 'border-[#F59E0B]/40 bg-[#F59E0B]/12 text-amber-200',
  LOW: 'border-[#303030] bg-[#262626] text-[#A3A3A3]',
};

const STATUS_STYLES = {
  COMPLETED: 'border-[#10A37F]/40 bg-[#10A37F]/12 text-[#10A37F]',
  IN_PROGRESS: 'border-[#F59E0B]/40 bg-[#F59E0B]/12 text-amber-200',
  PENDING: 'border-[#303030] bg-[#262626] text-[#A3A3A3]',
};

function toDateInputValue(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

export default function TasksPage() {
  const [tasks, setTasks] = useState([]);
  const [summary, setSummary] = useState({ total: 0, pending: 0, inProgress: 0, completed: 0 });
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [sortOrder, setSortOrder] = useState('asc');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  // Create form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newPriority, setNewPriority] = useState('MEDIUM');
  const [isCreating, setIsCreating] = useState(false);

  // Edit state
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({
    title: '',
    description: '',
    dueDate: '',
    priority: 'MEDIUM',
    status: 'PENDING',
  });

  // Delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const loadTasks = useCallback(async () => {
    setError('');
    try {
      const data = await fetchTasks({
        status: statusFilter,
        priority: priorityFilter,
        sortBy: 'dueDate',
        sortOrder,
      });
      setTasks(data?.tasks || []);
      if (data?.summary) setSummary(data.summary);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to load tasks.');
    } finally {
      setIsLoading(false);
    }
  }, [priorityFilter, sortOrder, statusFilter]);

  useEffect(() => {
    let active = true;
    async function syncTasks() {
      try {
        const data = await fetchTasks({
          status: statusFilter,
          priority: priorityFilter,
          sortBy: 'dueDate',
          sortOrder,
        });
        if (!active) return;
        setError('');
        setTasks(data?.tasks || []);
        if (data?.summary) setSummary(data.summary);
      } catch (err) {
        if (active) {
          setError(err?.response?.data?.message || 'Failed to load tasks.');
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }
    syncTasks();
    return () => {
      active = false;
    };
  }, [priorityFilter, sortOrder, statusFilter]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      setError('Task title is required.');
      return;
    }

    setError('');
    setIsCreating(true);
    try {
      await createTask({
        title: newTitle.trim(),
        description: newDescription.trim(),
        dueDate: newDueDate || null,
        priority: newPriority,
      });
      setNewTitle('');
      setNewDescription('');
      setNewDueDate('');
      setNewPriority('MEDIUM');
      setShowCreateForm(false);
      await loadTasks();
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to create task.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleToggleComplete = async (task) => {
    const nextStatus = task.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
    setError('');
    try {
      await updateTask(task.id, { status: nextStatus });
      await loadTasks();
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to update task status.');
    }
  };

  const beginEdit = (task) => {
    setEditingId(task.id);
    setEditForm({
      title: task.title,
      description: task.description || '',
      dueDate: toDateInputValue(task.dueDate),
      priority: task.priority,
      status: task.status,
    });
  };

  const handleSaveEdit = async (taskId) => {
    if (!editForm.title.trim()) {
      setError('Task title cannot be empty.');
      return;
    }
    setError('');
    try {
      await updateTask(taskId, {
        title: editForm.title.trim(),
        description: editForm.description.trim(),
        dueDate: editForm.dueDate || null,
        priority: editForm.priority,
        status: editForm.status,
      });
      setEditingId(null);
      await loadTasks();
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to save task changes.');
    }
  };

  const handleConfirmDelete = async (taskId) => {
    setError('');
    setDeletingId(taskId);
    try {
      await deleteTask(taskId);
      setConfirmDeleteId(null);
      await loadTasks();
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to delete task.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 sm:px-8">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-auto max-w-5xl space-y-6 pb-8"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#303030] pb-5">
          <div>
            <div className="text-[11px] font-medium tracking-wider text-[#10A37F] uppercase">
              Operations & Reminders
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#F5F5F5] sm:text-3xl">
              Task Management
            </h1>
            <p className="mt-1 text-sm text-[#A3A3A3]">
              Manage your personal tasks or ask J.A.R.V.I.S. to create and update them via chat.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#10A37F] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#0E8F70]"
          >
            <Plus className="h-4 w-4" />
            {showCreateForm ? 'Close Form' : 'New Task'}
          </button>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4">
            <div className="text-xs font-medium text-[#A3A3A3]">
              Total Tasks
            </div>
            <div className="mt-1 text-3xl font-semibold text-[#F5F5F5]">{summary.total}</div>
          </div>
          <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4">
            <div className="text-xs font-medium text-[#F59E0B]">
              Pending & Active
            </div>
            <div className="mt-1 text-3xl font-semibold text-[#F5F5F5]">
              {summary.pending + summary.inProgress}
            </div>
          </div>
          <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4">
            <div className="text-xs font-medium text-[#10A37F]">
              Completed
            </div>
            <div className="mt-1 text-3xl font-semibold text-[#F5F5F5]">
              {summary.completed}
            </div>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-red-200"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              <span>{error}</span>
            </div>
            <button type="button" onClick={() => setError('')} className="text-red-300 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Create Task Form */}
        {showCreateForm && (
          <form onSubmit={handleCreate} className="space-y-4 rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5">
            <h2 className="text-base font-semibold text-[#F5F5F5]">
              Create New Task
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="new-task-title"
                  className="mb-1.5 block text-xs font-medium text-[#A3A3A3]"
                >
                  Title
                </label>
                <input
                  id="new-task-title"
                  type="text"
                  maxLength={160}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Complete DSA practice..."
                  className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder:text-[#737373] transition focus:border-[#10A37F] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="new-task-desc"
                  className="mb-1.5 block text-xs font-medium text-[#A3A3A3]"
                >
                  Description (Optional)
                </label>
                <textarea
                  id="new-task-desc"
                  rows={2}
                  maxLength={1000}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Add notes or checklist details..."
                  className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2 text-sm text-[#F5F5F5] placeholder:text-[#737373] transition focus:border-[#10A37F] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="new-task-due"
                  className="mb-1.5 block text-xs font-medium text-[#A3A3A3]"
                >
                  Due Date
                </label>
                <input
                  id="new-task-due"
                  type="date"
                  value={newDueDate}
                  onChange={(e) => setNewDueDate(e.target.value)}
                  className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-sm text-[#F5F5F5] transition focus:border-[#10A37F] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="new-task-priority"
                  className="mb-1.5 block text-xs font-medium text-[#A3A3A3]"
                >
                  Priority
                </label>
                <select
                  id="new-task-priority"
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value)}
                  className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3.5 py-2.5 text-sm text-[#F5F5F5] transition focus:border-[#10A37F] focus:outline-none"
                >
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="rounded-xl border border-[#303030] bg-[#262626] px-4 py-2 text-xs font-medium text-[#A3A3A3] hover:text-[#F5F5F5]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isCreating}
                className="rounded-xl bg-[#10A37F] px-4 py-2 text-xs font-medium text-white hover:bg-[#0E8F70] disabled:opacity-50"
              >
                {isCreating ? 'Saving...' : 'Create Task'}
              </button>
            </div>
          </form>
        )}

        {/* Filter & Sort Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#303030] bg-[#1E1E1E] p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none"
            >
              <option value="ALL">Status: All</option>
              <option value="PENDING">Pending</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="COMPLETED">Completed</option>
            </select>

            <select
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="rounded-xl border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none"
            >
              <option value="ALL">Priority: All</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs text-[#A3A3A3] transition hover:text-[#F5F5F5]"
          >
            <Clock className="h-3.5 w-3.5 text-[#10A37F]" />
            Due Date: {sortOrder === 'asc' ? 'Earliest First' : 'Latest First'}
          </button>
        </div>

        {/* Task List */}
        {isLoading ? (
          <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-10 text-center text-xs text-[#A3A3A3]">
            Loading tasks from MongoDB...
          </div>
        ) : tasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#303030] bg-[#1E1E1E] px-6 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#303030] bg-[#262626] text-[#10A37F]">
              <ListChecks className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-[#F5F5F5]">
              No Tasks Found
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-[#A3A3A3]">
              Create a task above or ask J.A.R.V.I.S. in chat (e.g. &quot;Create a task to
              complete my DSA practice tomorrow&quot;).
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {tasks.map((task) => {
              const isCompleted = task.status === 'COMPLETED';
              const isEditing = editingId === task.id;
              const isConfirmingDelete = confirmDeleteId === task.id;

              return (
                <div
                  key={task.id}
                  className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4 transition hover:border-[#404040]"
                >
                  {isEditing ? (
                    <div className="space-y-3">
                      <input
                        type="text"
                        value={editForm.title}
                        onChange={(e) => setEditForm((p) => ({ ...p, title: e.target.value }))}
                        className="w-full rounded-xl border border-[#10A37F] bg-[#171717] px-3 py-2 text-sm text-[#F5F5F5] focus:outline-none"
                      />
                      <textarea
                        rows={2}
                        value={editForm.description}
                        onChange={(e) =>
                          setEditForm((p) => ({ ...p, description: e.target.value }))
                        }
                        placeholder="Description..."
                        className="w-full rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none"
                      />
                      <div className="grid gap-3 sm:grid-cols-3">
                        <input
                          type="date"
                          value={editForm.dueDate}
                          onChange={(e) =>
                            setEditForm((p) => ({ ...p, dueDate: e.target.value }))
                          }
                          className="rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] focus:outline-none"
                        />
                        <select
                          value={editForm.priority}
                          onChange={(e) =>
                            setEditForm((p) => ({ ...p, priority: e.target.value }))
                          }
                          className="rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] focus:outline-none"
                        >
                          <option value="LOW">LOW</option>
                          <option value="MEDIUM">MEDIUM</option>
                          <option value="HIGH">HIGH</option>
                        </select>
                        <select
                          value={editForm.status}
                          onChange={(e) => setEditForm((p) => ({ ...p, status: e.target.value }))}
                          className="rounded-xl border border-[#303030] bg-[#171717] px-3 py-2 text-xs text-[#F5F5F5] focus:outline-none"
                        >
                          <option value="PENDING">PENDING</option>
                          <option value="IN_PROGRESS">IN_PROGRESS</option>
                          <option value="COMPLETED">COMPLETED</option>
                        </select>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs text-[#A3A3A3]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(task.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#10A37F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0E8F70]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <button
                          type="button"
                          onClick={() => handleToggleComplete(task)}
                          className="mt-0.5 shrink-0 text-[#10A37F] transition hover:scale-110"
                          aria-label={isCompleted ? 'Mark task as pending' : 'Mark task completed'}
                          title={isCompleted ? 'Mark pending' : 'Mark completed'}
                        >
                          {isCompleted ? (
                            <CheckCircle2 className="h-5 w-5 text-[#10A37F]" />
                          ) : (
                            <Circle className="h-5 w-5 text-[#737373] hover:text-[#10A37F]" />
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3
                              className={`text-sm font-semibold ${
                                isCompleted ? 'text-[#737373] line-through' : 'text-[#F5F5F5]'
                              }`}
                            >
                              {task.title}
                            </h3>
                            <span
                              className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                                PRIORITY_STYLES[task.priority] || PRIORITY_STYLES.MEDIUM
                              }`}
                            >
                              {task.priority}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                                STATUS_STYLES[task.status] || STATUS_STYLES.PENDING
                              }`}
                            >
                              {task.status.replace('_', ' ')}
                            </span>
                          </div>

                          {task.description && (
                            <p className="mt-1 text-xs leading-relaxed text-[#A3A3A3]">
                              {task.description}
                            </p>
                          )}

                          <div className="mt-2 flex flex-wrap items-center gap-4 font-mono text-[10px] text-[#737373]">
                            {task.dueDate && (
                              <span className="inline-flex items-center gap-1 text-[#10A37F]">
                                <Calendar className="h-3 w-3" />
                                Due: {new Date(task.dueDate).toLocaleDateString()}
                              </span>
                            )}
                            {formatDateTime(task.updatedAt) && (
                              <span>Updated {formatDateTime(task.updatedAt)}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 self-end sm:self-start">
                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-1.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1">
                            <span className="font-mono text-[10px] text-red-200">Delete?</span>
                            <button
                              type="button"
                              disabled={deletingId === task.id}
                              onClick={() => handleConfirmDelete(task.id)}
                              className="rounded bg-[#EF4444] px-2 py-0.5 font-mono text-[10px] font-medium text-white hover:bg-red-600"
                            >
                              {deletingId === task.id ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-0.5 font-mono text-[10px] text-[#A3A3A3] hover:text-[#F5F5F5]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => beginEdit(task)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#303030] bg-[#262626] text-[#A3A3A3] transition hover:text-[#F5F5F5]"
                              aria-label={`Edit ${task.title}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(task.id)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#303030] bg-[#262626] text-[#A3A3A3] transition hover:border-[#EF4444]/40 hover:bg-[#EF4444]/15 hover:text-red-300"
                              aria-label={`Delete ${task.title}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </motion.div>
    </div>
  );
}
