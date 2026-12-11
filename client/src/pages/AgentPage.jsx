import { motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  History,
  Loader2,
  Mic,
  MicOff,
  Play,
  Shield,
  ShieldAlert,
  Square,
  Terminal,
  VolumeX,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAssistant } from '../hooks/useAssistant';
import {
  approveAgentTaskStepApi,
  cancelAgentTaskApi,
  createAgentTaskApi,
  fetchAgentCapabilities,
  fetchAgentTasks,
  rejectAgentTaskStepApi,
  subscribeToAgentTaskStream,
} from '../services/agentService';
import {
  getSpeechRecognitionConstructor,
  mapRecognitionError,
} from '../services/voiceService';
import { formatMessageTime } from '../utils/dateFormatter';

const EXAMPLE_WORKFLOWS = [
  'Check Git status and recent commit log',
  'Create folder project-notes in agent-workspace and write overview.md inside it',
  'Check Node and npm versions',
  'Run client production build check',
];

const STATUS_STYLES = {
  PENDING: 'border-slate-400/30 bg-slate-500/15 text-slate-200',
  PLANNING: 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200',
  WAITING_APPROVAL: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
  RUNNING: 'border-blue-400/45 bg-blue-500/15 text-blue-200',
  COMPLETED: 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200',
  FAILED: 'border-rose-400/45 bg-rose-500/15 text-rose-200',
  CANCELLED: 'border-slate-500/35 bg-slate-700/25 text-slate-300',
};

const RISK_STYLES = {
  READ_ONLY: 'border-emerald-400/30 bg-emerald-500/12 text-emerald-200',
  LOW_RISK: 'border-cyan-400/30 bg-cyan-500/12 text-cyan-200',
  MODERATE_RISK: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
  HIGH_RISK: 'border-rose-400/45 bg-rose-500/15 text-rose-200',
};

function renderStepStatusIcon(stepStatus) {
  switch (stepStatus) {
    case 'COMPLETED':
      return <CheckCircle2 className="h-4 w-4 text-emerald-400" />;
    case 'RUNNING':
      return <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />;
    case 'WAITING_APPROVAL':
      return <ShieldAlert className="h-4 w-4 text-amber-300" />;
    case 'FAILED':
      return <XCircle className="h-4 w-4 text-rose-400" />;
    case 'CANCELLED':
      return <Square className="h-3.5 w-3.5 text-slate-400" />;
    default:
      return <Clock className="h-4 w-4 text-slate-400" />;
  }
}

export default function AgentPage() {
  const { settings, speakText, stopSpeaking, isSpeakingAudio } = useAssistant();

  const [prompt, setPrompt] = useState('');
  const [tasks, setTasks] = useState([]);
  const [selectedTask, setSelectedTask] = useState(null);
  const [capabilities, setCapabilities] = useState(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState('');

  // Agent Voice input states
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const recognitionRef = useRef(null);
  const streamUnsubRef = useRef(null);
  const lastSpokenStateRef = useRef('');

  const upsertTaskInList = useCallback((taskObj) => {
    if (!taskObj?.id) return;
    setSelectedTask((prev) => (prev?.id === taskObj.id ? taskObj : prev));
    setTasks((prev) => {
      const exists = prev.some((t) => t.id === taskObj.id);
      if (!exists) return [taskObj, ...prev];
      return prev.map((t) => (t.id === taskObj.id ? taskObj : t));
    });
  }, []);

  const attachStream = useCallback(
    (taskId) => {
      if (streamUnsubRef.current) {
        streamUnsubRef.current();
        streamUnsubRef.current = null;
      }

      const unsub = subscribeToAgentTaskStream(taskId, {
        onUpdate: (updatedTask) => {
          upsertTaskInList(updatedTask);

          const speakKey = `${updatedTask.id}:${updatedTask.status}`;
          if (
            settings.voiceResponsesEnabled &&
            lastSpokenStateRef.current !== speakKey &&
            ['COMPLETED', 'WAITING_APPROVAL', 'FAILED'].includes(updatedTask.status)
          ) {
            lastSpokenStateRef.current = speakKey;
            if (updatedTask.status === 'COMPLETED') {
              speakText(
                `${settings.assistantName} completed your agent workflow. ${updatedTask.results?.summary || ''}`
              );
            } else if (updatedTask.status === 'WAITING_APPROVAL') {
              speakText(
                'Action paused. Explicit permission approval is required in the Agent Workspace before continuing.'
              );
            } else if (updatedTask.status === 'FAILED') {
              speakText(
                `Agent task encountered an error: ${updatedTask.error?.message || 'Execution failed'}`
              );
            }
          }
        },
        onError: () => {
          streamUnsubRef.current = null;
        },
      });

      streamUnsubRef.current = unsub;
    },
    [settings.assistantName, settings.voiceResponsesEnabled, speakText, upsertTaskInList]
  );

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [taskList, caps] = await Promise.all([
          fetchAgentTasks(statusFilter),
          fetchAgentCapabilities().catch(() => null),
        ]);
        if (!active) return;
        setTasks(taskList);
        if (caps) setCapabilities(caps);
        if (taskList.length > 0) {
          setSelectedTask((prev) => {
            if (prev && taskList.some((t) => t.id === prev.id)) {
              return taskList.find((t) => t.id === prev.id);
            }
            return taskList[0];
          });
        }
      } catch (err) {
        if (!active) return;
        setError(err?.response?.data?.message || 'Unable to load Agent Workspace data.');
      } finally {
        if (active) setIsLoading(false);
      }
    }
    init();

    return () => {
      active = false;
    };
  }, [statusFilter]);

  useEffect(() => {
    return () => {
      if (streamUnsubRef.current) streamUnsubRef.current();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  const submitAgentPrompt = useCallback(
    async (rawText, source = 'TEXT') => {
      const trimmed = (rawText || '').trim();
      if (!trimmed || isSubmitting) return;

      setIsSubmitting(true);
      setError('');
      try {
        const created = await createAgentTaskApi({ description: trimmed, source });
        setPrompt('');
        upsertTaskInList(created);
        setSelectedTask(created);

        if (created?.id && !['COMPLETED', 'FAILED', 'CANCELLED'].includes(created.status)) {
          attachStream(created.id);
        }
      } catch (err) {
        setError(err?.response?.data?.message || 'Failed to launch autonomous agent workflow.');
      } finally {
        setIsSubmitting(false);
      }
    },
    [attachStream, isSubmitting, upsertTaskInList]
  );

  const handleSelectTask = (task) => {
    setSelectedTask(task);
    if (task?.id && !['COMPLETED', 'FAILED', 'CANCELLED'].includes(task.status)) {
      attachStream(task.id);
    } else if (streamUnsubRef.current) {
      streamUnsubRef.current();
      streamUnsubRef.current = null;
    }
  };

  const handleApproveStep = async (stepIndex) => {
    if (!selectedTask?.id || actionBusy) return;
    setActionBusy(true);
    setError('');
    try {
      const updated = await approveAgentTaskStepApi(selectedTask.id, stepIndex);
      upsertTaskInList(updated);
      if (updated?.id && !['COMPLETED', 'FAILED', 'CANCELLED'].includes(updated.status)) {
        attachStream(updated.id);
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to approve agent step.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRejectStep = async (stepIndex) => {
    if (!selectedTask?.id || actionBusy) return;
    setActionBusy(true);
    setError('');
    try {
      const updated = await rejectAgentTaskStepApi(
        selectedTask.id,
        stepIndex,
        'Rejected by operator from Agent Workspace.'
      );
      upsertTaskInList(updated);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to reject agent step.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelTask = async () => {
    if (!selectedTask?.id || actionBusy) return;
    setActionBusy(true);
    setError('');
    try {
      const updated = await cancelAgentTaskApi(selectedTask.id);
      upsertTaskInList(updated);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to cancel agent task.');
    } finally {
      setActionBusy(false);
    }
  };

  const toggleVoiceCommand = () => {
    if (isListeningVoice && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      setIsListeningVoice(false);
      return;
    }

    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      setError('Speech recognition is not supported in this browser. Please type your command.');
      return;
    }

    stopSpeaking();
    setError('');
    setVoiceTranscript('');

    const recognition = new RecognitionCtor();
    recognition.lang = settings.recognitionLang || 'en-IN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    let finalCaptured = '';

    recognition.onstart = () => setIsListeningVoice(true);
    recognition.onresult = (event) => {
      let fin = '';
      let inter = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const t = event.results[i]?.[0]?.transcript || '';
        if (event.results[i].isFinal) fin += `${t} `;
        else inter += `${t} `;
      }
      if (fin.trim()) finalCaptured = fin.trim();
      setVoiceTranscript([fin.trim(), inter.trim()].filter(Boolean).join(' ').trim());
    };
    recognition.onerror = (event) => {
      const mapped = mapRecognitionError(event?.error);
      if (mapped) setError(mapped.message);
      setIsListeningVoice(false);
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setIsListeningVoice(false);
      setVoiceTranscript('');
      if (finalCaptured) {
        if (settings.autoSubmitVoice) {
          submitAgentPrompt(finalCaptured, 'VOICE');
        } else {
          setPrompt(finalCaptured);
        }
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setIsListeningVoice(false);
      setError('Could not start voice command capture.');
    }
  };

  const activeIsRunning =
    selectedTask && ['PENDING', 'PLANNING', 'RUNNING', 'WAITING_APPROVAL'].includes(selectedTask.status);

  return (
    <div className="jarvis-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-6 sm:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="mx-auto max-w-6xl space-y-6 pb-8"
      >
        {/* Header Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#303030] pb-5">
          <div>
            <div className="text-[11px] font-medium tracking-wider text-[#10A37F] uppercase">
              Autonomous Orchestration Engine
            </div>
            <h1 className="mt-1 flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-[#F5F5F5] sm:text-3xl">
              <Bot className="h-6 w-6 text-[#10A37F]" />
              <span>Agent Workspace</span>
            </h1>
            <p className="mt-1 text-xs text-[#A3A3A3] sm:text-sm">
              Plan and execute multi-step desktop, workspace file, Git/npm command, and Playwright workflows with strict permission gates.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isSpeakingAudio && (
              <button
                type="button"
                onClick={stopSpeaking}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/15 px-3 py-2 text-xs font-medium text-amber-200 transition hover:bg-[#F59E0B]/25"
              >
                <VolumeX className="h-3.5 w-3.5" />
                <span>Stop Voice</span>
              </button>
            )}
            {capabilities && (
              <div className="rounded-xl border border-[#303030] bg-[#1E1E1E] px-3 py-1.5 font-mono text-[11px] text-[#A3A3A3]">
                {capabilities.applications?.filter((a) => a.available).length || 0} Apps ·{' '}
                {capabilities.commands?.length || 0} Commands
              </div>
            )}
          </div>
        </div>

        {/* Command / Task Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitAgentPrompt(prompt, 'TEXT');
          }}
          className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5"
        >
          <label className="mb-2 flex items-center justify-between text-xs font-medium text-[#10A37F]">
            <span>New Autonomous Objective</span>
            {isListeningVoice && (
              <span className="flex items-center gap-1.5 text-[#EF4444]">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#EF4444]" />
                Listening...
              </span>
            )}
          </label>

          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              value={isListeningVoice && voiceTranscript ? voiceTranscript : prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder='e.g. "Jarvis, create folder demo-app and check Git status"'
              className="min-w-0 flex-1 rounded-xl border border-[#303030] bg-[#171717] px-4 py-3 text-sm text-[#F5F5F5] placeholder-[#737373] focus:border-[#10A37F] focus:outline-none"
            />
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={toggleVoiceCommand}
                title={isListeningVoice ? 'Stop listening' : 'Voice agent command'}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 py-3 text-xs font-medium transition ${
                  isListeningVoice
                    ? 'border-[#EF4444]/60 bg-[#EF4444]/20 text-red-100'
                    : 'border-[#303030] bg-[#262626] text-[#A3A3A3] hover:text-[#F5F5F5]'
                }`}
              >
                {isListeningVoice ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                <span>{isListeningVoice ? 'Stop' : 'Voice'}</span>
              </button>

              <button
                type="submit"
                disabled={isSubmitting || !prompt.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#10A37F] px-5 py-3 text-xs font-medium text-white transition hover:bg-[#0E8F70] disabled:opacity-45"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                <span>Deploy Agent</span>
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {EXAMPLE_WORKFLOWS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setPrompt(sample)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#303030] bg-[#262626] px-2.5 py-1 text-[11px] text-[#A3A3A3] transition hover:border-[#10A37F]/50 hover:text-[#F5F5F5]"
              >
                <Terminal className="h-3 w-3 text-[#10A37F]" />
                <span>{sample}</span>
              </button>
            ))}
          </div>
        </form>

        {error && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-4 py-3 text-xs text-red-100">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444]" />
              <span>{error}</span>
            </div>
            <button type="button" onClick={() => setError('')} aria-label="Dismiss error">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Two-column Workspace: Timeline Detail + Execution History */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Active Task Timeline (Left/Main 8 cols) */}
          <div className="space-y-4 lg:col-span-8">
            {isLoading ? (
              <div className="flex items-center justify-center rounded-2xl border border-[#303030] bg-[#1E1E1E] p-12">
                <Loader2 className="h-7 w-7 animate-spin text-[#10A37F]" />
              </div>
            ) : !selectedTask ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-[#303030] bg-[#1E1E1E] px-6 py-14 text-center">
                <Cpu className="h-10 w-10 text-[#10A37F]" />
                <h2 className="mt-3 text-lg font-semibold text-[#F5F5F5]">
                  No Agent Missions Selected
                </h2>
                <p className="mt-1 max-w-md text-xs text-[#A3A3A3] sm:text-sm">
                  Describe a multi-step file, application, developer command, or Playwright browser objective above to deploy Jarvis.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-5 sm:p-6">
                {/* Task Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#303030] pb-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider ${
                          STATUS_STYLES[selectedTask.status] || STATUS_STYLES.PENDING
                        }`}
                      >
                        {selectedTask.status}
                      </span>
                      <span className="rounded-full border border-[#303030] bg-[#262626] px-2 py-0.5 font-mono text-[10px] text-[#A3A3A3]">
                        {selectedTask.metadata?.source || 'TEXT'}
                      </span>
                      <span className="font-mono text-[11px] text-[#737373]">
                        {formatMessageTime(selectedTask.createdAt)}
                      </span>
                    </div>
                    <h2 className="mt-2 text-base font-semibold text-[#F5F5F5] sm:text-lg">
                      {selectedTask.description}
                    </h2>
                    {selectedTask.plan?.summary && (
                      <p className="mt-1 text-xs text-[#A3A3A3]">{selectedTask.plan.summary}</p>
                    )}
                  </div>

                  {activeIsRunning && (
                    <button
                      type="button"
                      onClick={handleCancelTask}
                      disabled={actionBusy}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#EF4444]/45 bg-[#EF4444]/15 px-3 py-1.5 text-xs font-medium text-red-100 transition hover:bg-[#EF4444]/25 disabled:opacity-50"
                    >
                      <Square className="h-3.5 w-3.5" />
                      <span>Cancel Task</span>
                    </button>
                  )}
                </div>

                {/* Memory Context Used */}
                {selectedTask.plan?.memoryContextUsed?.length > 0 && (
                  <div className="mt-4 rounded-xl border border-[#10A37F]/30 bg-[#10A37F]/10 px-3.5 py-2.5 text-xs text-[#F5F5F5]">
                    <div className="font-mono text-[10px] tracking-wider text-[#10A37F] uppercase">
                      Personalized with Phase 4 Memory
                    </div>
                    <div className="mt-1 text-[11px] text-[#A3A3A3]">
                      Workspace: <code className="text-[#F5F5F5]">{selectedTask.metadata?.preferredWorkspaceUsed}</code>
                    </div>
                  </div>
                )}

                {/* Global Error Banner */}
                {selectedTask.error?.message && (
                  <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-red-100">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
                    <span>{selectedTask.error.message}</span>
                  </div>
                )}

                {/* Step Timeline */}
                <div className="mt-5 space-y-3">
                  <div className="font-mono text-[11px] tracking-wider text-[#A3A3A3] uppercase">
                    Execution Timeline ({selectedTask.steps?.length || 0} steps)
                  </div>

                  {(selectedTask.steps || []).map((step) => {
                    const isWaitingApproval = step.status === 'WAITING_APPROVAL';
                    const riskBadge = RISK_STYLES[step.riskLevel] || RISK_STYLES.READ_ONLY;

                    return (
                      <div
                        key={step.stepIndex}
                        className={`rounded-xl border p-4 transition ${
                          isWaitingApproval
                            ? 'border-[#F59E0B]/50 bg-[#F59E0B]/8'
                            : 'border-[#303030] bg-[#171717]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            {renderStepStatusIcon(step.status)}
                            <span className="font-mono text-xs text-[#737373]">
                              #{step.stepIndex + 1}
                            </span>
                            <span className="text-sm font-semibold text-[#F5F5F5]">{step.title}</span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#303030] bg-[#262626] px-2 py-0.5 font-mono text-[10px] text-[#F5F5F5]">
                              <Wrench className="h-2.5 w-2.5 text-[#10A37F]" />
                              {step.toolName}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] ${riskBadge}`}
                            >
                              <Shield className="h-2.5 w-2.5" />
                              {step.riskLevel}
                            </span>
                          </div>
                        </div>

                        {step.arguments && Object.keys(step.arguments).length > 0 && (
                          <pre className="jarvis-scroll mt-2.5 overflow-x-auto rounded-lg border border-[#303030] bg-[#111111] p-2.5 font-mono text-[11px] text-[#A3A3A3]">
                            {JSON.stringify(step.arguments, null, 2)}
                          </pre>
                        )}

                        {step.error && (
                          <div className="mt-2.5 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-2 text-xs text-red-200">
                            {step.error}
                          </div>
                        )}

                        {step.result && !step.error && (
                          <div className="mt-2.5 rounded-lg border border-[#10A37F]/25 bg-[#10A37F]/8 p-2.5">
                            <div className="font-mono text-[10px] text-[#10A37F] uppercase">
                              Output
                            </div>
                            <pre className="jarvis-scroll mt-1 max-h-40 overflow-auto font-mono text-[11px] text-[#F5F5F5]">
                              {typeof step.result.stdout === 'string' && step.result.stdout
                                ? step.result.stdout
                                : JSON.stringify(step.result, null, 2)}
                            </pre>
                          </div>
                        )}

                        {/* Trusted Human Approval Card */}
                        {isWaitingApproval && (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F59E0B]/40 bg-[#1E1E1E] px-4 py-3">
                            <div>
                              <div className="font-mono text-[11px] font-semibold text-[#F59E0B] uppercase">
                                Permission Required · {step.riskLevel}
                              </div>
                              <p className="mt-0.5 text-xs text-[#A3A3A3]">
                                {step.approvalReason ||
                                  'This operation modifies state and requires explicit approval.'}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => handleRejectStep(step.stepIndex)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#303030] bg-[#262626] px-3 py-1.5 text-xs text-[#A3A3A3] hover:text-[#F5F5F5] disabled:opacity-50"
                              >
                                <X className="h-3.5 w-3.5" />
                                <span>Reject</span>
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => handleApproveStep(step.stepIndex)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#F59E0B] px-3.5 py-1.5 text-xs font-medium text-black hover:brightness-110 disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>Approve & Execute</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Final Results Panel */}
                {selectedTask.status === 'COMPLETED' && selectedTask.results?.finalOutput && (
                  <div className="mt-5 rounded-xl border border-[#10A37F]/35 bg-[#10A37F]/10 p-4">
                    <div className="font-mono text-[11px] font-semibold tracking-wider text-[#10A37F] uppercase">
                      Mission Summary
                    </div>
                    <pre className="mt-1.5 whitespace-pre-wrap font-mono text-xs leading-relaxed text-[#F5F5F5]">
                      {selectedTask.results.finalOutput}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Panel: Execution History (4 cols) */}
          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-2xl border border-[#303030] bg-[#1E1E1E] p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#F5F5F5]">
                  <History className="h-4 w-4 text-[#10A37F]" />
                  <span>Execution History</span>
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-lg border border-[#303030] bg-[#262626] px-2 py-1 font-mono text-[10px] text-[#F5F5F5] focus:border-[#10A37F] focus:outline-none"
                >
                  <option value="ALL">ALL</option>
                  <option value="COMPLETED">COMPLETED</option>
                  <option value="WAITING_APPROVAL">WAITING_APPROVAL</option>
                  <option value="RUNNING">RUNNING</option>
                  <option value="FAILED">FAILED</option>
                  <option value="CANCELLED">CANCELLED</option>
                </select>
              </div>

              {tasks.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#737373]">
                  No agent missions recorded yet.
                </p>
              ) : (
                <div className="jarvis-scroll max-h-[520px] space-y-2 overflow-y-auto pr-1">
                  {tasks.map((task) => {
                    const isSelected = selectedTask?.id === task.id;
                    return (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => handleSelectTask(task)}
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          isSelected
                            ? 'border-[#10A37F]/70 bg-[#10A37F]/12'
                            : 'border-[#303030] bg-[#171717] hover:border-[#404040]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold ${
                              STATUS_STYLES[task.status] || STATUS_STYLES.PENDING
                            }`}
                          >
                            {task.status}
                          </span>
                          <span className="font-mono text-[10px] text-[#737373]">
                            {formatMessageTime(task.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-xs font-medium text-[#F5F5F5]">
                          {task.description}
                        </p>
                        <div className="mt-1.5 font-mono text-[10px] text-[#A3A3A3]">
                          {task.steps?.length || 0} step(s)
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
