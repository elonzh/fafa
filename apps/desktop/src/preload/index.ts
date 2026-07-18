import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApi, IpcResult } from "../shared.js";

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>;
  if (!result.ok) {
    const error = new Error(result.error.message);
    error.name = result.error.code;
    throw error;
  }
  return result.data;
}

const api: DesktopApi = {
  chooseProject: () => invoke("project:choose"),
  openProject: (path) => invoke("project:open", path),
  inspectProject: (path) => invoke("project:inspect", path),
  listRecentProjects: () => invoke("project:recent"),
  forgetRecentProject: (path) => invoke("project:forget", path),
  refreshProject: () => invoke("project:refresh"),
  listAccounts: () => invoke("accounts:list"),
  build: (article, account) => invoke("project:build", article, account),
  planDraft: (article, account) => invoke("draft:plan", article, account),
  pushDraft: (article, account) => invoke("draft:push", article, account),
  listOperations: () => invoke("operations:list"),
  saveAccount: (input) => invoke("accounts:save", input),
  removeAccount: (id) => invoke("accounts:remove", id),
  probeAccount: (id) => invoke("accounts:probe", id),
  readSource: (path) => invoke("source:read", path),
  saveSource: (path, markdown, expectedRevision) => invoke("source:save", path, markdown, expectedRevision),
  openSource: (path) => invoke("source:open", path),
  onProjectChanged: (listener) => {
    const wrapped = (): void => listener();
    ipcRenderer.on("project:changed", wrapped);
    return () => ipcRenderer.removeListener("project:changed", wrapped);
  },
};

contextBridge.exposeInMainWorld("fafa", api);
