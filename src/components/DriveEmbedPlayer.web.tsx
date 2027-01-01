import React, { forwardRef, useImperativeHandle } from 'react';
import { driveEmbedUrl } from '../lib/utils';
import { DriveEmbedPlayerProps, DriveEmbedPlayerRef } from './DriveEmbedPlayer.types';

/**
 * Web fallback iframe for Google Drive `/preview` when browsers block direct CDN video streaming.
 * Cross-origin browser security restricts programmatic iframe play/seek; OAuth direct mode gives full sync.
 */
export const DriveEmbedPlayer = forwardRef<DriveEmbedPlayerRef, DriveEmbedPlayerProps>(
  function DriveEmbedPlayer({ fileId, width, height, onReady, onError }, ref): React.JSX.Element {
    useImperativeHandle(ref, () => ({
      play: () => {},
      pause: () => {},
      seekTo: () => {},
      getCurrentTime: async () => 0,
    }));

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
);
