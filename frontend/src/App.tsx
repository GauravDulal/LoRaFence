import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import type { ReactNode } from "react";
import { AuthProvider, useAuth } from "./auth";
import { AppLayout } from "./components/AppLayout";
import { Spinner } from "./components/ui";
import { AdminPage } from "./pages/AdminPage";
import { AlertsPage } from "./pages/AlertsPage";
import { GeofencesPage } from "./pages/GeofencesPage";
import { LandingPage } from "./pages/LandingPage";
import { LoginPage } from "./pages/LoginPage";
import { MapPage } from "./pages/MapPage";
import { NodeDetailPage } from "./pages/NodeDetailPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import type { Role } from "./types";

function RequireAuth({ children, role = "viewer" }: { children: ReactNode; role?: Role }) {
  const { user, ready, can } = useAuth();
  const location = useLocation();
  if (!ready) return <Spinner label="Restoring session" fullscreen />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!can(role)) return <Navigate to="/app/map" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/app"
            element={
              <RequireAuth>
                <AppLayout />
              </RequireAuth>
            }
          >
            <Route index element={<Navigate to="map" replace />} />
            <Route path="map" element={<MapPage />} />
            <Route path="nodes/:id" element={<NodeDetailPage />} />
            <Route path="alerts" element={<AlertsPage />} />
            <Route path="geofences" element={<GeofencesPage />} />
            <Route
              path="admin"
              element={
                <RequireAuth role="admin">
                  <AdminPage />
                </RequireAuth>
              }
            />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
