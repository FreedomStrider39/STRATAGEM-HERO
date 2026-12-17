import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter, Routes, Route, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useRef } from "react";
import { AuthProvider, useAuth } from "./components/AuthProvider";
import { supabase } from "./integrations/supabase/client";
import { hasRecoveryLink, consumeRecoveryLink } from "./integrations/supabase/client";
import Game from "./pages/Game";
import Stats from "./pages/Stats";
import Login from "./pages/Login";
import Auth from "./pages/Auth";
import Privacy from "./pages/Privacy";
import Terms from "./pages/Terms";
import Index from "./pages/Index";
import Encyclopedia from "./pages/Encyclopedia";
import ResetPassword from "./pages/ResetPassword";
import Social from "./pages/Social";
import Profile from "./pages/Profile";
import InputSetup from "./pages/InputSetup";
import Multiplayer from "./pages/Multiplayer";
import DailyExtraction from "./pages/DailyExtraction";
import TerminalArcade from "./pages/TerminalArcade";

const queryClient = new QueryClient();

/**
 * Sends anyone arriving from a password-reset email to the reset screen.
 *
 * Recovery links put the session tokens in the URL fragment, which a hash
 * router reads as a route. We detect the link at startup (see
 * integrations/supabase/client) and force the route here, so it works no
 * matter what the router made of the fragment.
 */
const RecoveryGate = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    if (!hasRecoveryLink()) return;

    // One-shot: consume before navigating, or every later route change would
    // be forced back here (the redirect loop after changing the password).
    consumeRecoveryLink();

    if (pathname !== "/reset-password") {
      navigate("/reset-password", { replace: true });
    }
  }, [pathname, navigate]);

  return null;
};

/**
 * First sign-in: if the player has not chosen a control scheme yet, send them
 * to /setup once. Failures are ignored so a missing column can never block the
 * game.
 */
const InputSetupGate = () => {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const checkedRef = useRef<string | null>(null);

  useEffect(() => {
    if (loading || !user) return;
    if (pathname === "/setup") {
      checkedRef.current = user.id;
      return;
    }
    if (checkedRef.current === user.id) return;
    checkedRef.current = user.id;

    supabase
      .from("profiles")
      .select("input_method")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) return;
        if (!data?.input_method) navigate("/setup", { replace: true });
      });
  }, [user, loading, pathname, navigate]);

  return null;
};

/**
 * Catch-all for unknown routes.
 *
 * A recovery link's token fragment (`#access_token=...`) reaches the router as
 * a bogus path. RecoveryGate owns that case, so stay out of its way instead of
 * racing it back to the welcome page.
 */
const UnknownRoute = () => {
  if (hasRecoveryLink()) return null;
  return <Navigate to="/" replace />;
};

const App = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          
          <HashRouter>
            <RecoveryGate />
            <InputSetupGate />
            <Routes>
              <Route path="/" element={<Index />} />
              <Route path="/login" element={<Login />} />
              <Route path="/game" element={<Game />} />
              <Route path="/multiplayer" element={<Multiplayer />} />
              <Route path="/daily" element={<DailyExtraction />} />
              <Route path="/terminal" element={<TerminalArcade />} />
              <Route path="/setup" element={<InputSetup />} />
              <Route path="/stats" element={<Stats />} />
              <Route path="/social" element={<Social />} />
              <Route path="/u/:username" element={<Profile />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/intel" element={<Encyclopedia />} />
              <Route path="*" element={<UnknownRoute />} />
            </Routes>
          </HashRouter>
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
};

export default App;
