import { Dashboard } from "./master/Dashboard";
import { Join } from "./pages/Join";

export function App() {
  const path = window.location.pathname.replace(/\/$/, "");
  const join = path.match(/^\/join\/([a-f0-9]+)$/i);
  if (join) return <Join sessionId={join[1]} />;
  return <Dashboard />;
}
