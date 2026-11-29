export {};

declare global {
  interface Window {
    shaka?: ShakaNamespace;
    muxjs?: unknown;
  }

  interface Document {
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => Promise<void> | void;
  }

  interface HTMLElement {
    webkitRequestFullscreen?: () => Promise<void> | void;
  }

  interface HTMLVideoElement {
    webkitEnterFullscreen?: () => void;
  }
}

export interface ShakaErrorDetail {
  code?: number;
  category?: number;
  severity?: number;
  message?: string;
  data?: unknown[];
}

export interface ShakaNetworkRequest {
  uris: string[];
  headers: Record<string, string>;
  method: string;
}

export interface ShakaNetworkResponse {
  uri: string;
  originalUri: string;
  headers: Record<string, string>;
  data: ArrayBuffer;
}

export interface ShakaNetworkingEngine {
  registerRequestFilter: (
    cb: (type: number, request: ShakaNetworkRequest) => void | Promise<void>,
  ) => void;
  registerResponseFilter: (
    cb: (type: number, response: ShakaNetworkResponse) => void | Promise<void>,
  ) => void;
}

export interface ShakaPlayerInstance {
  configure: (cfg: Record<string, unknown>) => void;
  load: (uri: string) => Promise<void>;
  destroy: () => Promise<void> | void;
  seekRange: () => { start: number; end: number };
  getNetworkingEngine: () => ShakaNetworkingEngine;
  addEventListener: (
    event: string,
    handler: (ev: { detail?: ShakaErrorDetail }) => void,
  ) => void;
}

export interface ShakaUiControls {
  anySettingsMenusAreOpen: () => boolean;
}

export interface ShakaUiOverlay {
  configure: (cfg: Record<string, unknown>) => void;
  destroy: () => Promise<void> | void;
  getControls?: () => ShakaUiControls | null;
}

export interface ShakaNamespace {
  polyfill: {
    installAll: () => void;
  };
  Player: {
    new (mediaElement: HTMLMediaElement): ShakaPlayerInstance;
    isBrowserSupported: () => boolean;
  };
  ui: {
    Overlay: {
      new (
        player: ShakaPlayerInstance,
        videoContainer: HTMLElement,
        mediaElement: HTMLMediaElement,
      ): ShakaUiOverlay;
    };
  };
  net: {
    NetworkingEngine: {
      RequestType: {
        MANIFEST: number;
        SEGMENT: number;
        LICENSE: number;
        APP: number;
        TIMING: number;
        KEY: number;
      };
    };
  };
}
