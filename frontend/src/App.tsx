import { Dashboard } from "./master/Dashboard";
import { AccountPage } from "./pages/AccountPage";
import { Join } from "./pages/Join";

export function App() {
  const path = window.location.pathname.replace(/\/$/, "");
  if (path === "/account") return <AccountPage />;
  const join = path.match(/^\/join\/([^/]+)$/);
  if (!join) return <Dashboard />;
  const segment = decodeURIComponent(join[1]);
  const queryToken = new URLSearchParams(window.location.search).get("token") ?? "";
  if (/^[a-f0-9]{32}$/i.test(segment) && queryToken) {
    return <Join sessionId={segment} token={queryToken} />;
  }
  return <Join sessionId="" token={segment} />;
}
