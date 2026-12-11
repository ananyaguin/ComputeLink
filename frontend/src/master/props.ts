import type { SocketState } from "../socket";
import type { DashboardData } from "../types";

export type PanelProps = {
  data: DashboardData;
  now: number;
  masterToken: string;
  joinUrl: string;
  socketState: SocketState;
  reload: () => Promise<void>;
  setJoinUrl: (url: string) => void;
  reportError: (message: string) => void;
  onForget: () => void;
};
