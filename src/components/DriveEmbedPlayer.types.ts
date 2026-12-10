export interface DriveEmbedPlayerProps {
  fileId: string;
  width: number;
  height: number;
  onReady?: () => void;
  onError?: () => void;
}
