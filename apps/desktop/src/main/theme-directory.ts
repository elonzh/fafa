import { join, resolve } from "node:path";

export interface DesktopThemeDirectoryOptions {
  appPath: string;
  isPackaged: boolean;
  resourcesPath: string;
}

export function resolveDesktopThemeDirectory({
  appPath,
  isPackaged,
  resourcesPath,
}: DesktopThemeDirectoryOptions): string {
  return isPackaged
    ? join(resourcesPath, "themes")
    : resolve(appPath, "../../packages/renderer-wechat/themes");
}
