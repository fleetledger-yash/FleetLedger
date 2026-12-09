import { ReactNode } from 'react';
import { useAuth } from '../../context/AuthContext';
import { AccessBlockedScreen, AuthLoadingScreen } from '../../pages/auth/AccessBlockedScreen';

interface ProtectedRouteProps {
  unauthenticatedFallback: ReactNode;
  children: ReactNode;
}

export function ProtectedRoute({ unauthenticatedFallback, children }: ProtectedRouteProps) {
  const { authStatus } = useAuth();

  if (authStatus === 'loading') {
    return <AuthLoadingScreen />;
  }

  if (authStatus === 'unauthenticated') {
    return <>{unauthenticatedFallback}</>;
  }

  if (authStatus === 'inactive') {
    return <AccessBlockedScreen reason="inactive" />;
  }

  if (authStatus === 'missing_profile') {
    return <AccessBlockedScreen reason="missing_profile" />;
  }

  return <>{children}</>;
}
