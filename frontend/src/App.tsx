import { Dashboard } from "./master/Dashboard";
import { Join } from "./pages/Join";

export function App() {
  const path = window.location.pathname.replace(/\/$/, "");
  const join = path.match(/^\/join\/([^/]+)$/);
  if (!join) return <Dashboard />;
  const segment = decodeURIComponent(join[1]);
  const queryToken = new URLSearchParams(window.location.search).get("token") ?? "";
  if (/^[a-f0-9]{32}$/i.test(segment) && queryToken) {
    return <Join sessionId={segment} token={queryToken} />;
  }
  return <Join sessionId="" token={segment} />;
}
