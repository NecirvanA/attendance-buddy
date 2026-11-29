import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const srcRoot = path.resolve(process.cwd(), "src");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const targetPath = path.join(srcRoot, specifier.slice(2));
      for (const candidate of [`${targetPath}.ts`, `${targetPath}.tsx`, targetPath]) {
        try {
          return nextResolve(pathToFileURL(candidate).href, context);
        } catch {
          // Try next extension candidate
        }
      }
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !path.extname(specifier) &&
      context.parentURL?.startsWith("file://")
    ) {
      const parentDir = path.dirname(new URL(context.parentURL).pathname);
      for (const ext of [".ts", ".tsx", ".js", ".mjs"]) {
        const candidate = path.resolve(parentDir, `${specifier}${ext}`);
        try {
          return nextResolve(pathToFileURL(candidate).href, context);
        } catch {
          // Try next extension
        }
      }
    }
    return nextResolve(specifier, context);
  },
});
