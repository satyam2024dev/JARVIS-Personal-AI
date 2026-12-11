import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import AssistantOrb from './AssistantOrb';

export default function ProtectedRoute({ children }) {
  const { isAuthenticated, isAuthLoading } = useAuth();
  const location = useLocation();

  if (isAuthLoading) {
    return (
      <div className="relative flex h-dvh w-full flex-col items-center justify-center overflow-hidden bg-[#171717] px-4 text-[#F5F5F5]">
        <div className="flex flex-col items-center gap-4 text-center">
          <AssistantOrb size="md" status="THINKING" />
          <div>
            <p className="text-base font-semibold text-[#F5F5F5]">
              Verifying Session
            </p>
            <p className="mt-1 text-xs text-[#737373]">
              Checking authentication status...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return children;
}
