import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Header from './components/Header';
import ProtectedRoute from './components/ProtectedRoute';
import Sidebar from './components/Sidebar';
import ToastContainer from './components/ToastContainer';
import { LoadingIndicator } from './components/ui/Primitives';
import { AssistantProvider } from './context/AssistantContext';
import { AuthProvider } from './context/AuthContext';
import { useAssistant } from './hooks/useAssistant';
import { useAuth } from './hooks/useAuth';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';

const AgentPage = lazy(() => import('./pages/AgentPage'));
const HistoryPage = lazy(() => import('./pages/HistoryPage'));
const MemoryPage = lazy(() => import('./pages/MemoryPage'));
const PlannerPage = lazy(() => import('./pages/PlannerPage'));
const ProductivityPage = lazy(() => import('./pages/ProductivityPage'));
const RemindersPage = lazy(() => import('./pages/RemindersPage'));
const Settings = lazy(() => import('./components/Settings'));
const TasksPage = lazy(() => import('./pages/TasksPage'));
const VisionPage = lazy(() => import('./pages/VisionPage'));

function PublicOnlyRoute({ children }) {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function DashboardShell() {
  const { settings } = useAssistant();

  return (
    <div className="relative flex h-dvh w-full overflow-hidden bg-[#171717] text-[#F5F5F5]">
      {settings.showHudGrid && (
        <div className="hud-grid-bg pointer-events-none fixed inset-0 z-0 opacity-60" />
      )}

      {/* Left Sidebar */}
      <div className="flex h-full shrink-0">
        <Sidebar />
      </div>

      {/* Main Content Area */}
      <div className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#171717]">
        <Header />
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center">
                <LoadingIndicator label="Loading workspace..." />
              </div>
            }
          >
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/agent" element={<AgentPage />} />
              <Route path="/tasks" element={<TasksPage />} />
              <Route path="/reminders" element={<RemindersPage />} />
              <Route path="/planner" element={<PlannerPage />} />
              <Route path="/productivity" element={<ProductivityPage />} />
              <Route path="/vision" element={<VisionPage />} />
              <Route path="/memory" element={<MemoryPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>
      <ToastContainer />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <LoginPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/register"
            element={
              <PublicOnlyRoute>
                <RegisterPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/*"
            element={
              <ProtectedRoute>
                <AssistantProvider>
                  <DashboardShell />
                </AssistantProvider>
              </ProtectedRoute>
            }
          />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
