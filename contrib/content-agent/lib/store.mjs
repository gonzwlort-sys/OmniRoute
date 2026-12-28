import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { emptyData } from "./engine.mjs";

export const memoryStore = (data = emptyData()) => ({ data, save: async () => {} });

/** One JSON file, replaced atomically. An unreadable file stops the start instead of being overwritten. */
export async function fileStore(path) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  let data;
  try {
    data = { ...emptyData(), ...JSON.parse(await readFile(path, "utf8")) };
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error(`No se puede leer ${path}`, { cause: error });
    data = emptyData();
  }
  let queue = Promise.resolve();
  const write = async () => {
    const temporary = `${path}.tmp`;
    await writeFile(temporary, JSON.stringify(data, null, 2), { mode: 0o600 });
    await rename(temporary, path);
  };
  return {
    data,
    save() {
      const result = queue.then(write);
      queue = result.catch(() => {}); // The caller receives the failure; later saves still run.
      return result;
    },
  };
}
