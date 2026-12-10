import React from 'react';
import { driveEmbedUrl } from '../lib/utils';
import { DriveEmbedPlayerProps } from './DriveEmbedPlayer.types';

export function DriveEmbedPlayer({
  fileId,
  width,
  height,
  onReady,
  onError,
}: DriveEmbedPlayerProps): React.JSX.Element {
  return (
    <div
      style={{
        width,
        height,
        backgroundColor: '#000',
        overflow: 'hidden',
      }}
    >
      <iframe
        title={`Google Drive video ${fileId}`}
        src={driveEmbedUrl(fileId)}
        width="100%"
        height="100%"
        style={{ border: 0, width: '100%', height: '100%', display: 'block' }}
        allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
        allowFullScreen
        onLoad={() => onReady?.()}
        onError={() => onError?.()}
      />
    </div>
  );
}
