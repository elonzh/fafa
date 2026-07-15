/// <reference types="vite/client" />

import type { DesktopApi } from "../../shared.js";

declare global {
  interface Window {
    fafa: DesktopApi;
  }
}
