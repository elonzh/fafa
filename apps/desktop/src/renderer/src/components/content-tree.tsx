import { FileTree, useFileTree } from "@pierre/trees/react";
import { useEffect, useMemo, useRef } from "react";
import type { ContentLibrarySnapshot, RecentProject } from "../../../shared.js";
import type { DesktopTranslator } from "../i18n";

export interface ContentTreeTarget {
  projectRoot: string;
  documentPath?: string;
}

interface ContentTreeProps {
  projects: RecentProject[];
  libraries: Readonly<Record<string, ContentLibrarySnapshot>>;
  activeRoot: string | undefined;
  selectedPath: string;
  onSelect: (target: ContentTreeTarget) => boolean;
  t: DesktopTranslator;
}

interface TreeInput {
  paths: string[];
  projectPaths: Map<string, string>;
  targets: Map<string, ContentTreeTarget>;
  selectedPath: string;
}

function projectName(path: string): string {
  const segments = path.split(/[\\/]/);
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const segment = segments[index];
    if (segment) return segment;
  }
  return path;
}

function documentDisplayPath(documentPath: string, contentDir: string): string {
  const normalizedDocument = documentPath.replaceAll("\\", "/");
  const normalizedContentDir = contentDir
    .replaceAll("\\", "/")
    .replace(/^\.?\//, "")
    .replace(/\/$/, "");
  const prefix = normalizedContentDir ? `${normalizedContentDir}/` : "";
  return prefix && normalizedDocument.startsWith(prefix)
    ? normalizedDocument.slice(prefix.length)
    : normalizedDocument;
}

function treeInput(
  projects: RecentProject[],
  libraries: Readonly<Record<string, ContentLibrarySnapshot>>,
  activeRoot: string | undefined,
  selectedDocument: string,
): TreeInput {
  const usedNames = new Map<string, number>();
  const paths: string[] = [];
  const projectPaths = new Map<string, string>();
  const targets = new Map<string, ContentTreeTarget>();
  let selectedPath = "";

  for (const project of projects) {
    const name = projectName(project.path);
    const occurrence = (usedNames.get(name) ?? 0) + 1;
    usedNames.set(name, occurrence);
    const rootPath = occurrence === 1 ? name : `${name} (${occurrence})`;
    const canonicalRootPath = `${rootPath}/`;
    const library = libraries[project.path];

    paths.push(canonicalRootPath);
    projectPaths.set(canonicalRootPath, project.path);
    targets.set(canonicalRootPath, { projectRoot: project.path });

    if (project.path === activeRoot && !selectedDocument) selectedPath = canonicalRootPath;
    if (!library) continue;

    for (const document of library.documents) {
      const path = `${rootPath}/${documentDisplayPath(document.path, library.contentDir)}`;
      paths.push(path);
      targets.set(path, { projectRoot: project.path, documentPath: document.path });
      if (project.path === activeRoot && document.path === selectedDocument) selectedPath = path;
    }
  }

  return { paths, projectPaths, targets, selectedPath };
}

export function ContentTree({
  projects,
  libraries,
  activeRoot,
  selectedPath,
  onSelect,
  t,
}: ContentTreeProps): React.JSX.Element {
  const input = useMemo(
    () => treeInput(projects, libraries, activeRoot, selectedPath),
    [activeRoot, libraries, projects, selectedPath],
  );
  const onSelectRef = useRef(onSelect);
  const inputRef = useRef(input);
  const selectedPathRef = useRef(input.selectedPath);
  const modelRef = useRef<ReturnType<typeof useFileTree>["model"] | undefined>(undefined);
  onSelectRef.current = onSelect;
  inputRef.current = input;
  selectedPathRef.current = input.selectedPath;

  const { model } = useFileTree({
    paths: input.paths,
    density: "compact",
    flattenEmptyDirectories: false,
    icons: { set: "minimal", colored: false },
    initialExpansion: "open",
    initialSelectedPaths: input.selectedPath ? [input.selectedPath] : [],
    stickyFolders: false,
    onSelectionChange(selectedPaths) {
      const path = selectedPaths.at(-1);
      if (!path) return;
      const currentInput = inputRef.current;
      const target =
        currentInput.targets.get(path) ??
        [...currentInput.projectPaths].find(
          ([projectPath]) => path === projectPath || path.startsWith(`${projectPath}/`),
        )?.[1];
      const normalizedTarget = typeof target === "string" ? { projectRoot: target } : target;
      if (!normalizedTarget || onSelectRef.current(normalizedTarget)) return;

      queueMicrotask(() => {
        const tree = modelRef.current;
        if (!tree) return;
        for (const selected of tree.getSelectedPaths()) tree.getItem(selected)?.deselect();
        tree.getItem(selectedPathRef.current)?.select();
      });
    },
  });
  modelRef.current = model;

  useEffect(() => {
    model.resetPaths(input.paths, { initialExpandedPaths: [...input.projectPaths.keys()] });
  }, [input.paths, input.projectPaths, model]);

  useEffect(() => {
    for (const path of model.getSelectedPaths()) {
      if (path !== input.selectedPath) model.getItem(path)?.deselect();
    }
    if (!input.selectedPath) return;
    const item = model.getItem(input.selectedPath);
    if (!item || item.isSelected()) return;
    item.select();
    model.scrollToPath(input.selectedPath, { focus: false, offset: "nearest" });
  }, [input.selectedPath, model]);

  return (
    <FileTree
      model={model}
      aria-label={t("tree.label")}
      className="size-full"
      style={
        {
          height: "100%",
          "--trees-bg-override": "transparent",
          "--trees-fg-override": "var(--foreground)",
          "--trees-border-color-override": "transparent",
          "--trees-hover-bg-override": "var(--accent)",
          "--trees-selected-bg-override": "var(--secondary)",
          "--trees-selected-fg-override": "var(--secondary-foreground)",
          "--trees-focus-outline-override": "var(--ring)",
        } as React.CSSProperties
      }
    />
  );
}
