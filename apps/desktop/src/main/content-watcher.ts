import { watch } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { createContentDiscoveryFilter, type ContentDiscoveryFilter, type LoadedProject } from "@fafa/config";

export interface ContentProjectWatcher {
  close(): void;
}

export type ContentWatchFactory = (
  path: string,
  options: { recursive: boolean },
  listener: (event: string, filename: string | Buffer | null) => void,
) => { close(): void };

function portableRelativePath(projectRoot: string, candidate: string): string | undefined {
  const path = relative(projectRoot, candidate);
  if (path === "" || path === ".." || path.startsWith(`..${sep}`)) return undefined;
  return path.split(sep).join("/");
}

export async function watchContentProject(
  project: LoadedProject,
  onChange: () => void,
  watchFactory: ContentWatchFactory = watch as ContentWatchFactory,
): Promise<ContentProjectWatcher> {
  let filter: ContentDiscoveryFilter = await createContentDiscoveryFilter(project.root);
  const watchers: { close(): void }[] = [];

  watchers.push(
    watchFactory(project.root, { recursive: false }, (_event, filename) => {
      if (String(filename ?? "") !== ".gitignore") return;
      void createContentDiscoveryFilter(project.root).then((nextFilter) => {
        filter = nextFilter;
        onChange();
      });
    }),
  );

  for (const contentRoot of project.contentRoots) {
    watchers.push(
      watchFactory(contentRoot, { recursive: true }, (_event, filename) => {
        if (filename === null) {
          onChange();
          return;
        }
        const inputPath = portableRelativePath(project.root, resolve(contentRoot, String(filename)));
        if (!inputPath || inputPath === ".gitignore") return;
        if (filter.ignores(inputPath) || filter.ignores(inputPath, true)) return;
        onChange();
      }),
    );
  }

  return {
    close(): void {
      for (const watcher of watchers) watcher.close();
    },
  };
}
