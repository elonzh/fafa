import { FileTree, useFileTree } from "@pierre/trees/react";
import { useEffect, useMemo, useRef } from "react";
import type { ContentDocument } from "../../../shared.js";

interface ContentTreeProps {
  documents: ContentDocument[];
  selectedPath: string;
  onSelect: (path: string) => boolean;
}

export function ContentTree({ documents, selectedPath, onSelect }: ContentTreeProps): React.JSX.Element {
  const paths = useMemo(() => documents.map((document) => document.path), [documents]);
  const documentPaths = useRef(new Set(paths));
  const onSelectRef = useRef(onSelect);
  const selectedPathRef = useRef(selectedPath);
  const modelRef = useRef<ReturnType<typeof useFileTree>["model"] | undefined>(undefined);
  documentPaths.current = new Set(paths);
  onSelectRef.current = onSelect;
  selectedPathRef.current = selectedPath;

  const { model } = useFileTree({
    paths,
    density: "compact",
    flattenEmptyDirectories: false,
    icons: { set: "minimal", colored: false },
    initialExpansion: "open",
    initialSelectedPaths: selectedPath ? [selectedPath] : [],
    onSelectionChange(selectedPaths) {
      const path = selectedPaths.at(-1);
      if (!path || !documentPaths.current.has(path) || onSelectRef.current(path)) return;
      queueMicrotask(() => {
        const tree = modelRef.current;
        if (!tree) return;
        for (const selected of tree.getSelectedPaths()) tree.getItem(selected)?.deselect();
        const previous = tree.getItem(selectedPathRef.current);
        previous?.select();
      });
    },
  });
  modelRef.current = model;

  useEffect(() => {
    model.resetPaths(paths);
  }, [model, paths]);

  useEffect(() => {
    if (!selectedPath) return;
    const item = model.getItem(selectedPath);
    if (!item || item.isSelected()) return;
    for (const path of model.getSelectedPaths()) model.getItem(path)?.deselect();
    item.select();
    model.scrollToPath(selectedPath, { focus: false, offset: "nearest" });
  }, [model, selectedPath]);

  return (
    <FileTree
      model={model}
      aria-label="内容库文件树"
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
