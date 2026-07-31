import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import yauzl from "yauzl";

function inside(root, path) {
  return path === root || path.startsWith(`${root}${sep}`);
}

export async function extractZip(archive, destination) {
  const root = resolve(destination);
  await mkdir(root, { recursive: true });
  const zip = await new Promise((resolveOpen, reject) => {
    yauzl.open(archive, { lazyEntries: true }, (error, file) =>
      error || !file ? reject(error ?? new Error("无法打开 VSIX")) : resolveOpen(file),
    );
  });

  await new Promise((resolveExtraction, reject) => {
    let active = Promise.resolve();
    const fail = (error) => {
      zip.close();
      reject(error);
    };
    zip.on("error", fail);
    zip.on("end", () => active.then(resolveExtraction, reject));
    zip.on("entry", (entry) => {
      active = active
        .then(async () => {
          const target = resolve(root, entry.fileName);
          if (!inside(root, target)) throw new Error(`VSIX 包含越界路径：${entry.fileName}`);
          if (entry.fileName.endsWith("/")) {
            await mkdir(target, { recursive: true });
          } else {
            await mkdir(dirname(target), { recursive: true });
            const stream = await new Promise((resolveStream, rejectStream) =>
              zip.openReadStream(entry, (error, input) =>
                error || !input
                  ? rejectStream(error ?? new Error(`无法读取 VSIX 条目：${entry.fileName}`))
                  : resolveStream(input),
              ),
            );
            await pipeline(stream, createWriteStream(target, { mode: 0o600 }));
          }
        })
        .then(() => zip.readEntry(), fail);
    });
    zip.readEntry();
  });
}
