// Windows-only run shim for check:signin-wall's "off" case (not a check change).
// The case links the base tree's node_modules with fs.symlinkSync(target, path) and no type. On Windows, Node then
// makes a directory symlink, which needs Developer Mode or admin (EPERM on this laptop). A junction needs neither and
// resolves the same way for Vite and Node. Load with: NODE_OPTIONS="$NODE_OPTIONS --import file:///<this file>".
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

if (process.platform === "win32") {
  const original = fs.symlinkSync;
  fs.symlinkSync = function symlinkSync(target, path, type) {
    // A missing target keeps Node's own behaviour.
    const isDir = fs.statSync(target, { throwIfNoEntry: false })?.isDirectory() === true;
    return original.call(fs, target, path, isDir && (type === undefined || type === "dir") ? "junction" : type);
  };
  syncBuiltinESMExports();
}
