export interface CamBubbleViewProps {
  name: string;
  color: string;
  isMe: boolean;
  isHost: boolean;
  speaking: boolean;
  muted: boolean;
  camOn: boolean;
  mirror?: boolean;
  streamUrl?: string | null;
  webStream?: unknown | null;
  zOrder?: 0 | 1 | 2;
  hideVideo?: boolean;
  expanded?: boolean;
  onPress?: () => void;
}
